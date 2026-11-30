/* dj3.top offline support.
 * Network first everywhere: students always get live content when online.
 * Only when the network fails do we fall back to the last saved copy, and the
 * content API marks that copy (x-portal-offline) so the page can say so.
 * Admin pages and admin/Telegram/support APIs are never intercepted or stored. */
const VERSION = "v1";
const PAGES = `dj3-pages-${VERSION}`;
const STATIC = `dj3-static-${VERSION}`;
const CONTENT = `dj3-content-${VERSION}`;
// Lecture files a student chose to keep. Never cleared by version upgrades.
const SAVED = "dj3-saved-lectures";
const SAVED_HOST = /\.public\.blob\.vercel-storage\.com$/;
const PRECACHE = ["/", "/schedule", "/exams", "/this-week", "/subjects", "/announcements", "/assignments", "/more"];
const STATIC_LIMIT = 200;

self.addEventListener("install", event => {
  event.waitUntil(caches.open(PAGES).then(cache => cache.addAll(PRECACHE)).catch(() => {}).then(() => self.skipWaiting()));
});

self.addEventListener("activate", event => {
  event.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(key => key.startsWith("dj3-") && key !== SAVED && !key.endsWith(VERSION)).map(key => caches.delete(key))))
    .then(() => self.clients.claim()));
});

const isPrivate = path => path === "/admin" || path.startsWith("/admin/") || path === "/admin-legacy" || path.startsWith("/admin-legacy/")
  || (path.startsWith("/api/") && path !== "/api/public/content" && path !== "/api/public/calendar");
const isStatic = path => path.startsWith("/_next/static/") || path.startsWith("/_next/image") || path.startsWith("/images/")
  || path.startsWith("/icons/") || /\.(?:woff2?|png|jpe?g|svg|ico|webp)$/.test(path);
const isDocument = path => path.startsWith("/lectures/") && path.endsWith(".pdf") || path.startsWith("/exam-schedules/");

async function trim(cacheName, limit) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  await Promise.all(keys.slice(0, Math.max(0, keys.length - limit)).map(key => cache.delete(key)));
}

async function networkFirst(request, cacheName, fallbackUrl) {
  const cache = await caches.open(cacheName);
  try {
    const response = await fetch(request);
    if (response.ok && response.type === "basic") await cache.put(request, response.clone());
    return response;
  } catch (error) {
    const cached = await cache.match(request) || (fallbackUrl && await cache.match(fallbackUrl));
    if (cached) return cached;
    throw error;
  }
}

async function content(request) {
  const cache = await caches.open(CONTENT);
  try {
    const response = await fetch(request);
    if (response.ok) {
      const headers = new Headers(response.headers);
      headers.set("x-portal-cached-at", new Date().toISOString());
      await cache.put(request, new Response(await response.clone().blob(), {status: response.status, headers}));
    }
    return response;
  } catch (error) {
    const cached = await cache.match(request);
    if (!cached) throw error;
    const headers = new Headers(cached.headers);
    headers.set("x-portal-offline", "1");
    return new Response(await cached.blob(), {status: 200, headers});
  }
}

// Lecture files: always the network when online; the student's saved copy
// (exact URL, ignoring Range headers) only when the network fails.
async function savedLecture(request) {
  try {
    return await fetch(request);
  } catch (error) {
    const cached = await (await caches.open(SAVED)).match(request.url);
    if (cached) return cached;
    throw error;
  }
}

async function staticAsset(request) {
  const cache = await caches.open(STATIC);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) {
    await cache.put(request, response.clone());
    trim(STATIC, STATIC_LIMIT);
  }
  return response;
}

self.addEventListener("fetch", event => {
  const {request} = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) {
    if (SAVED_HOST.test(url.hostname)) event.respondWith(savedLecture(request));
    return;
  }
  if (isPrivate(url.pathname)) return;
  if (url.pathname === "/api/public/content") return event.respondWith(content(request));
  if (request.mode === "navigate") return event.respondWith(networkFirst(request, PAGES, "/"));
  if (isStatic(url.pathname)) return event.respondWith(staticAsset(request));
  if (isDocument(url.pathname)) return event.respondWith(networkFirst(request, STATIC));
});

// Browser notifications (Web Push): show them, and open the page on tap.
self.addEventListener("push", event => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = {body: event.data && event.data.text()}; }
  event.waitUntil(self.registration.showNotification(data.title || "بوابة المرحلة الثالثة", {
    body: data.body || "", tag: data.tag, data: {url: data.url || "/"}, lang: "ar", dir: "rtl",
    icon: "/icons/portal-192.png", badge: "/icons/portal-192.png",
  }));
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  const target = new URL((event.notification.data && event.notification.data.url) || "/", self.location.origin).href;
  event.waitUntil(self.clients.matchAll({type: "window", includeUncontrolled: true}).then(windows => {
    for (const client of windows) if (client.url === target && "focus" in client) return client.focus();
    return self.clients.openWindow(target);
  }));
});
