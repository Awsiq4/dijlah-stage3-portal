// Browser smoke tests against a production build (`npm run build` first).
// Starts `next start`, serves the public content API from a fixed fixture,
// freezes the clock at Sunday 29 Nov 2026 21:50 Baghdad and checks the pages
// students use most. Run: npm run test:browser
import {test, before, after} from "node:test";
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {readFileSync} from "node:fs";
import {chromium} from "playwright";
import {createRequire} from "node:module";
const axePath = createRequire(import.meta.url).resolve("axe-core/axe.min.js");

const PORT = 3300;
const BASE = `http://127.0.0.1:${PORT}`;
const NOW = new Date("2026-11-29T18:50:00Z");
const fixture = JSON.parse(readFileSync(new URL("../tests/fixtures/public-content-A.json", import.meta.url), "utf8"));

let server, browser;

before(async () => {
  // Own process group, so the whole tree (npx → next-server) is stopped afterwards.
  // Test-only VAPID keys so the browser-notification card is enabled.
  const {default: webpush} = await import("web-push");
  const vapid = webpush.generateVAPIDKeys();
  server = spawn("npx", ["next", "start", "-p", String(PORT)], {stdio: "ignore", detached: true,
    env: {...process.env, NODE_ENV: "production", VAPID_PUBLIC_KEY: vapid.publicKey, VAPID_PRIVATE_KEY: vapid.privateKey}});
  for (let i = 0; i < 120; i++) {
    try { if ((await fetch(BASE + "/robots.txt")).ok) break; } catch { /* not up yet */ }
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  browser = await chromium.launch(process.env.PW_CHROMIUM_PATH ? {executablePath: process.env.PW_CHROMIUM_PATH} : {});
});

after(async () => {
  await browser?.close();
  if (server?.pid) { try { process.kill(-server.pid, "SIGTERM"); } catch { /* already stopped */ } }
});

async function openPage({dark = false, lastVisit = null, now = NOW} = {}) {
  // Service workers would bypass request routing, so they are blocked here.
  const context = await browser.newContext({viewport: {width: 390, height: 844}, serviceWorkers: "block"});
  await context.addInitScript(({dark, lastVisit}) => {
    if (lastVisit && !sessionStorage.getItem("dijlah-stage3-visit-since")) localStorage.setItem("dijlah-stage3-last-visit", String(lastVisit));
    localStorage.setItem("dijlah-stage3-section", "A");
    localStorage.setItem("dijlah-stage3-onboarded", "1");
    if (dark) localStorage.setItem("dijlah-stage3-theme", "dark");
  }, {dark, lastVisit});
  await context.route("**/api/public/content*", route => {
    const section = new URL(route.request().url()).searchParams.get("section") || "A";
    route.fulfill({json: {...fixture, section}});
  });
  await context.route("**/api/session", route => route.fulfill({json: {authenticated: false}}));
  const page = await context.newPage();
  await page.clock.setFixedTime(now);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
  return {page, context, errors};
}

async function visit(page, path) {
  await page.goto(BASE + path);
  await page.waitForFunction(() => !document.querySelector(".portal-content-loading"), null, {timeout: 15000});
}

const noOverflow = page => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const mainText = async page => (await page.locator("main").innerText()).replace(/\s+/g, " ");

test("home: one h1, midterm card with countdown, no errors or overflow", async () => {
  const {page, context, errors} = await openPage();
  await visit(page, "/");
  assert.equal(await page.locator("h1").count(), 1);
  const card = (await page.locator(".midterm-home").innerText()).replace(/\s+/g, " ");
  assert.match(card, /الوقاية من الليزر/);
  assert.match(card, /بدأ الامتحان/);
  assert.ok(await noOverflow(page), "no horizontal scroll at 390px");
  assert.deepEqual(errors, []);
  await context.close();
});

test("this week: all of the week's midterms, past ones marked finished", async () => {
  const {page, context, errors} = await openPage();
  await visit(page, "/this-week");
  const text = await mainText(page);
  for (const subject of ["التحليلات العددية", "الوقاية من الليزر", "ميكانيك الكم", "بصريات لاخطية"]) assert.match(text, new RegExp(subject));
  assert.equal(await page.getByText("منتهٍ").count(), 2);
  assert.doesNotMatch(text, /التحليلات الهندسية والعددية/);
  assert.deepEqual(errors, []);
  await context.close();
});

test("exams: midterm tab lists the schedule and offers the calendar file", async () => {
  const {page, context, errors} = await openPage();
  await visit(page, "/exams?tab=midterms");
  assert.equal(await page.locator("ol a[id^=exam-]").count(), 7);
  await page.getByRole("button", {name: /أضف للتقويم/}).click();
  assert.match(await page.getByRole("link", {name: /اشتراك \(آيفون وماك\)/}).getAttribute("href"), /^webcal:\/\/.+\/api\/public\/calendar\?section=A$/);
  assert.equal(await page.getByRole("link", {name: /تنزيل الملف/}).getAttribute("href"), "/api/public/calendar?section=A");
  assert.ok(await noOverflow(page));
  assert.deepEqual(errors, []);
  await context.close();
});

test("exams: finals tab lists the final timetable, its instructions and the original PDF", async () => {
  const {page, context, errors} = await openPage({now: new Date("2026-12-19T09:00:00Z")});
  await visit(page, "/exams?tab=finals");
  assert.equal(await page.locator("ol a[id^=exam-]").count(), 7);
  const text = await mainText(page);
  assert.match(text, /جدول الامتحانات النهائية/);
  assert.match(text, /التحليلات الهندسية والعددية/);
  assert.match(text, /١٠:٣٠/);
  assert.match(text, /مدة الامتحان ٣ ساعات/);
  assert.match(text, /تعليمات الامتحان/);
  assert.match(text, /باقي ٧ من ٧ امتحانات/);
  assert.equal(await page.locator("ol [class*=nearest] a[id^=exam-]").count(), 1, "only the 7 January exam is the nearest");
  assert.match(text, /استراحة يومين/);
  assert.match(text, /تطبيقات الليزر الصناعية/);
  assert.equal(await page.getByRole("link", {name: /عرض الجدول الأصلي/}).getAttribute("href"), "/exams/final/original");
  await visit(page, "/");
  const card = (await page.locator(".midterm-home").innerText()).replace(/\s+/g, " ");
  assert.match(card, /أقرب امتحان نهائي/);
  assert.match(card, /الأنظمة التسلسلية الرقمية/);
  assert.match(card, /بعد 19 يوم/);
  assert.ok(await noOverflow(page));
  assert.deepEqual(errors, []);
  await context.close();
});

test("subjects, search and saved-lectures pages render", async () => {
  const {page, context, errors} = await openPage();
  await visit(page, "/subjects");
  assert.equal(await page.locator(".subject-card").count(), 7);
  await page.getByRole("link", {name: "بحث في البوابة"}).click();
  await page.getByRole("searchbox").fill("ميكانيك الكم");
  await page.getByText("نتيجة").first().waitFor();
  assert.match(await mainText(page), /المواد .*ميكانيك الكم/);
  await page.waitForFunction(() => location.search.includes("q="));
  await visit(page, "/saved");
  assert.match(await mainText(page), /ماكو محاضرات محفوظة/);
  assert.deepEqual(errors, []);
  await context.close();
});

test("text fields are at least 16px on phones, so iOS does not zoom in", async () => {
  const {page, context} = await openPage();
  for (const path of ["/search", "/support", "/"]) {
    await visit(page, path);
    const small = await page.evaluate(() => [...document.querySelectorAll("input, select, textarea")]
      .filter(el => el.offsetParent !== null && !["checkbox", "radio", "range", "file", "hidden"].includes(el.type))
      .map(el => ({name: el.getAttribute("aria-label") || el.name || el.tagName, size: parseFloat(getComputedStyle(el).fontSize)}))
      .filter(field => field.size < 16));
    assert.deepEqual(small, [], `fields under 16px on ${path}`);
  }
  await context.close();
});

test("lectures added since the last visit are marked new, and stay marked on reload", async () => {
  const {page, context} = await openPage({lastVisit: Date.parse("2026-11-13T00:00:00Z")});
  await visit(page, "/subjects");
  const badges = await page.locator(".subject-new").allInnerTexts();
  assert.ok(badges.length > 0 && badges.every(text => /جديد/.test(text)), JSON.stringify(badges));
  await page.reload();
  await page.waitForFunction(() => !document.querySelector(".portal-content-loading"));
  assert.ok(await page.locator(".subject-new").count() > 0, "badges survive a reload in the same visit");
  await context.close();
  const first = await openPage();
  await visit(first.page, "/subjects");
  assert.equal(await first.page.locator(".subject-new").count(), 0, "first visit: nothing is new");
  await first.context.close();
});

// WCAG 2 A/AA plus axe best practices, in light and dark mode, with new
// badges showing. Any violation fails CI.
for (const dark of [false, true]) test(`accessibility: key pages have no axe violations (${dark ? "dark" : "light"})`, async () => {
  const {page, context} = await openPage({dark, lastVisit: Date.parse("2026-11-13T00:00:00Z")});
  const problems = [];
  for (const path of ["/", "/subjects", "/subjects/quantum-mechanics", "/schedule", "/exams?tab=midterms", "/exams?tab=finals", "/this-week", "/search?q=%D9%85%D9%8A%D9%83", "/more", "/announcements", "/support", "/saved", "/no-such-page"]) {
    await page.goto(BASE + path);
    await page.waitForFunction(() => !document.querySelector(".portal-content-loading"), null, {timeout: 15000});
    await page.waitForTimeout(400); // let the theme transition finish before measuring contrast
    await page.addScriptTag({path: axePath});
    const result = await page.evaluate(() => window.axe.run(document, {runOnly: ["wcag2a", "wcag2aa", "best-practice"]}));
    for (const v of result.violations) problems.push(`${path} ${v.id}: ${v.nodes.slice(0, 3).map(n => n.target.join(" ")).join(", ")}`);
  }
  assert.deepEqual(problems, []);
  await context.close();
});

test("browser notifications: the card offers to turn them on; the API refuses other sites and bad subscriptions", async () => {
  const {page, context} = await openPage();
  await context.grantPermissions(["notifications"], {origin: BASE}); // headless Chromium denies by default
  await visit(page, "/notifications");
  await page.getByText("إشعارات المتصفح").waitFor();
  await page.waitForFunction(() => document.querySelector(".web-push-card")?.getAttribute("data-state") !== "loading");
  // Headless Chromium reports notifications as denied even when granted, so
  // accept either the enable button or the "blocked" guidance.
  const state = await page.locator(".web-push-card").getAttribute("data-state");
  assert.ok(["off", "denied"].includes(state), state);
  if (state === "off") assert.equal(await page.getByRole("button", {name: "تفعيل", exact: true}).count(), 1);
  else assert.match(await page.locator(".web-push-card").innerText(), /محظورة/);
  const config = await (await fetch(BASE + "/api/push")).json();
  assert.equal(config.enabled, true);
  const post = (body, origin) => fetch(BASE + "/api/push/subscribe", {method: "POST", headers: {"content-type": "application/json", ...(origin ? {origin} : {})}, body: JSON.stringify(body)});
  const good = {endpoint: "https://fcm.googleapis.com/push/x", keys: {p256dh: "B" + "x".repeat(86), auth: "a".repeat(22)}};
  assert.equal((await post({subscription: good, section: "A"}, "https://evil.example")).status, 403);
  assert.equal((await post({subscription: {...good, endpoint: "https://evil.example/x"}, section: "A"}, BASE)).status, 400);
  await context.close();
});

test("header fits on a 360px phone", async () => {
  const {page, context} = await openPage();
  await page.setViewportSize({width: 360, height: 740});
  await visit(page, "/");
  assert.ok(await noOverflow(page), "no horizontal scroll at 360px");
  const box = await page.getByRole("link", {name: "بحث في البوابة"}).boundingBox();
  assert.ok(box && box.x >= 0 && box.x + box.width <= 360, "search button visible");
  await context.close();
});

test("unknown pages show the Arabic 404 and old paths redirect", async () => {
  const {page, context} = await openPage();
  const response = await page.goto(BASE + "/no-such-page");
  assert.equal(response.status(), 404);
  assert.match(await mainText(page), /الصفحة غير موجودة/);
  await page.goto(BASE + "/lectures");
  assert.equal(new URL(page.url()).pathname, "/subjects");
  await context.close();
});

test("student pages can open inside Telegram; admin pages cannot be framed", async () => {
  const home = await fetch(BASE + "/");
  assert.match(home.headers.get("content-security-policy") || "", /frame-ancestors 'self' https:\/\/web\.telegram\.org/);
  assert.equal(home.headers.get("x-frame-options"), null);
  const admin = await fetch(BASE + "/admin/login");
  assert.equal(admin.headers.get("x-frame-options"), "DENY");
  assert.match(admin.headers.get("content-security-policy") || "", /frame-ancestors 'none'/);
});

test("dark mode uses a black background", async () => {
  const {page, context} = await openPage({dark: true});
  await visit(page, "/");
  // The background colour has a short CSS transition; wait for it to settle.
  await page.waitForFunction(() => getComputedStyle(document.body).backgroundColor === "rgb(0, 0, 0)", null, {timeout: 5000});
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), "dark");
  await context.close();
});
