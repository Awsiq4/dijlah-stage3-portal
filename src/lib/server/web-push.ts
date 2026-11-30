import webpush from "web-push";
import {defaultQueryer, type Queryer} from "./db.ts";
import {selectRecipients, type TgEvent} from "./targeting.ts";

// Browser (Web Push) notifications, sent alongside Telegram for the same
// events. Off unless VAPID keys are configured. Subscriptions are stored per
// device with the student's section; the same targeting rules as Telegram apply.

const SECTIONS = ["A", "B", "C", "F"];
// Only real push services: the server POSTs to the endpoint, so arbitrary
// URLs would let anyone make it call any host.
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /^web\.push\.apple\.com$/, /(^|\.)push\.apple\.com$/, /\.notify\.windows\.com$/, /^android\.googleapis\.com$/];

export function webPushConfig(): {publicKey: string; privateKey: string; subject: string} | null {
  const publicKey = process.env.VAPID_PUBLIC_KEY || "";
  const privateKey = process.env.VAPID_PRIVATE_KEY || "";
  if (!publicKey || !privateKey) return null;
  return {publicKey, privateKey, subject: process.env.VAPID_SUBJECT || "https://dj3.top"};
}

export type PushSubscriptionInput = {endpoint: string; keys: {p256dh: string; auth: string}};

export function validSubscription(value: unknown): PushSubscriptionInput | null {
  if (!value || typeof value !== "object") return null;
  const v = value as {endpoint?: unknown; keys?: {p256dh?: unknown; auth?: unknown}};
  if (typeof v.endpoint !== "string" || v.endpoint.length > 1000) return null;
  let url: URL;
  try { url = new URL(v.endpoint); } catch { return null; }
  if (url.protocol !== "https:" || !PUSH_HOSTS.some(host => host.test(url.hostname))) return null;
  const p256dh = v.keys?.p256dh, auth = v.keys?.auth;
  if (typeof p256dh !== "string" || typeof auth !== "string" || !/^[A-Za-z0-9_-]{20,200}$/.test(p256dh) || !/^[A-Za-z0-9_-]{10,100}$/.test(auth)) return null;
  return {endpoint: v.endpoint, keys: {p256dh, auth}};
}

let tableReady = false;
export async function ensurePushTables(db: Queryer = defaultQueryer): Promise<void> {
  if (tableReady) return;
  await db.q(`CREATE TABLE IF NOT EXISTS web_push_subscriptions (
    endpoint TEXT PRIMARY KEY, p256dh TEXT NOT NULL, auth TEXT NOT NULL,
    section TEXT NOT NULL CHECK (section IN ('A','B','C','F')),
    prefs JSONB NOT NULL DEFAULT '{}', created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_sent_at TIMESTAMPTZ)`);
  await db.q(`CREATE TABLE IF NOT EXISTS web_push_events (event_id BIGINT PRIMARY KEY, sent_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  tableReady = true;
}

export async function saveSubscription(sub: PushSubscriptionInput, section: string, db: Queryer = defaultQueryer): Promise<void> {
  if (!SECTIONS.includes(section)) throw new Error("invalid section");
  await ensurePushTables(db);
  await db.q(`INSERT INTO web_push_subscriptions (endpoint, p256dh, auth, section) VALUES ($1,$2,$3,$4)
    ON CONFLICT (endpoint) DO UPDATE SET p256dh=EXCLUDED.p256dh, auth=EXCLUDED.auth, section=EXCLUDED.section`,
    [sub.endpoint, sub.keys.p256dh, sub.keys.auth, section]);
}

export async function removeSubscription(endpoint: string, db: Queryer = defaultQueryer): Promise<void> {
  await ensurePushTables(db);
  await db.q(`DELETE FROM web_push_subscriptions WHERE endpoint=$1`, [endpoint]);
}

const TITLES: Record<string, string> = {lecture: "📚 محاضرة جديدة", exam: "📝 موعد امتحان", announcement: "📢 تبليغ جديد", assignment: "📄 واجب جديد", schedule: "🗓 تغيير في الجدول"};

export function pushPayload(event: TgEvent & {title: string; body?: string | null; url?: string | null; subject_name?: string | null}): {title: string; body: string; url: string; tag: string} {
  const title = event.priority === "reminder" ? "⏰ عندك امتحان باچر" : event.priority === "digest" ? "☀️ جدول اليوم" : event.priority === "weekly" ? "🗓 الأسبوع الجاي" : TITLES[event.type] || "🔔 بوابة المرحلة الثالثة";
  const body = [event.subject_name, event.title].filter(Boolean).join(" — ").slice(0, 180);
  return {title, body, url: event.url || "/", tag: `${event.type}-${event.title}`.slice(0, 60)};
}

type Sender = (sub: {endpoint: string; keys: {p256dh: string; auth: string}}, payload: string) => Promise<{statusCode: number}>;

// Sends browser notifications for recent events not pushed yet. Each event is
// claimed once (web_push_events), so concurrent drains never push twice.
export async function pushPendingEvents(db: Queryer = defaultQueryer, send?: Sender): Promise<{events: number; sent: number; removed: number}> {
  const config = webPushConfig();
  if (!config && !send) return {events: 0, sent: 0, removed: 0};
  await ensurePushTables(db);
  if (!send) webpush.setVapidDetails(config!.subject.startsWith("mailto:") || config!.subject.startsWith("https://") ? config!.subject : "https://dj3.top", config!.publicKey, config!.privateKey);
  const deliver: Sender = send || ((sub, payload) => webpush.sendNotification(sub, payload, {TTL: 6 * 3600}));
  const events = await db.q<TgEvent & {id: number; title: string; body: string | null; url: string | null; subject_name: string | null}>(
    `SELECT e.id, e.type, e.title, e.body, e.url, e.scope, e.section, e.subject_id, e.priority, p.name AS subject_name
     FROM tg_events e LEFT JOIN portal_subjects p ON p.id = e.subject_id
       LEFT JOIN web_push_events w ON w.event_id = e.id
     WHERE e.created_at > now() - interval '1 day' AND e.type <> 'test' AND w.event_id IS NULL
     ORDER BY e.id LIMIT 20`);
  let sent = 0, removed = 0, claimed = 0;
  for (const event of events) {
    const claim = await db.q(`INSERT INTO web_push_events (event_id) VALUES ($1) ON CONFLICT (event_id) DO NOTHING RETURNING event_id`, [event.id]);
    if (!claim.length) continue;
    claimed++;
    const subs = await db.q<{endpoint: string; p256dh: string; auth: string; section: string; prefs: Record<string, boolean>}>(`SELECT endpoint, p256dh, auth, section, prefs FROM web_push_subscriptions`);
    const recipients = selectRecipients(event, subs.map((s, i) => ({id: i, chat_id: 0, section: s.section, status: "active", prefs: s.prefs || {}})));
    const payload = JSON.stringify(pushPayload(event));
    for (const r of recipients) {
      const sub = subs[r.id];
      try {
        await deliver({endpoint: sub.endpoint, keys: {p256dh: sub.p256dh, auth: sub.auth}}, payload);
        sent++;
        await db.q(`UPDATE web_push_subscriptions SET last_sent_at=now() WHERE endpoint=$1`, [sub.endpoint]);
      } catch (err) {
        const status = (err as {statusCode?: number}).statusCode;
        if (status === 404 || status === 410) { await db.q(`DELETE FROM web_push_subscriptions WHERE endpoint=$1`, [sub.endpoint]); removed++; }
      }
    }
  }
  return {events: claimed, sent, removed};
}
