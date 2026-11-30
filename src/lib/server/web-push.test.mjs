import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";

process.env.DATABASE_URL = "postgres://pgmem:5432/test";
process.env.SESSION_SECRET = "pgmem-secret";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const {newDb} = await import("pg-mem");
const {setPoolForTests, q} = await import("./db.ts");
const {validSubscription, saveSubscription, pushPendingEvents, pushPayload} = await import("./web-push.ts");

const key = "B" + "x".repeat(86), auth = "a".repeat(22);
const sub = host => ({endpoint: `https://${host}/push/abc123`, keys: {p256dh: key, auth}});

test("web push: only real push services and well-formed keys are accepted", () => {
  for (const host of ["fcm.googleapis.com", "updates.push.services.mozilla.com", "web.push.apple.com", "wns2-par02p.notify.windows.com"]) assert.ok(validSubscription(sub(host)), host);
  for (const host of ["evil.example.com", "fcm.googleapis.com.evil.com", "localhost"]) assert.equal(validSubscription(sub(host)), null, host);
  assert.equal(validSubscription({...sub("fcm.googleapis.com"), endpoint: "http://fcm.googleapis.com/x"}), null);
  assert.equal(validSubscription({endpoint: sub("fcm.googleapis.com").endpoint, keys: {p256dh: "<script>", auth}}), null);
  assert.equal(validSubscription(null), null);
});

test("web push: payload titles follow the event kind", () => {
  assert.deepEqual(pushPayload({type: "lecture", scope: "section", title: "محاضرة 3", subject_name: "ميكانيك الكم", url: "/lectures/x"}),
    {title: "📚 محاضرة جديدة", body: "ميكانيك الكم — محاضرة 3", url: "/lectures/x", tag: "lecture-محاضرة 3"});
  assert.equal(pushPayload({type: "exam", scope: "general", priority: "reminder", title: "ميكانيك الكم"}).title, "⏰ عندك امتحان باچر");
});

async function makeDb() {
  const pool = new (newDb().adapters.createPg().Pool)();
  let base = readFileSync(path.join(root, "database/portal-schema.sql"), "utf8").replace("CHECK (role IN ('super_admin','editor','viewer'))",
    "CHECK (role IN ('super_admin','editor','viewer','general_representative','section_representative','teacher'))");
  const rbac = readFileSync(path.join(root, "database/portal-rbac.sql"), "utf8").split(/;\s*(?:\n|$)/)
    .map(st => st.replace(/\s*CHECK \(sections <@[^)]*\)/, "")).filter(st => !st.includes("portal_admins_role_check"));
  for (const sql of [base, rbac.join(";"), readFileSync(path.join(root, "database/telegram-notifications.sql"), "utf8")])
    for (const stmt of sql.split(/;\s*(?:\n|$)/)) { const t = stmt.replace(/--[^\n]*/g, "").trim(); if (t) await pool.query(t); }
  setPoolForTests(pool);
  await saveSubscription(sub("fcm.googleapis.com"), "A");
  await saveSubscription({...sub("web.push.apple.com"), endpoint: "https://web.push.apple.com/push/b"}, "B");
  await saveSubscription({...sub("fcm.googleapis.com"), endpoint: "https://fcm.googleapis.com/push/gone"}, "A");
  const event = (key, type, scope, section, priority = "normal") => pool.query(
    `INSERT INTO tg_events (event_key, type, title, url, scope, section, priority) VALUES ($1,$2,$3,'/x',$4,$5,$6)`, [key, type, key, scope, section, priority]);
  await event("lecA", "lecture", "section", "A");
  await event("all", "announcement", "general", null);
  await event("test", "test", "general", null);
  await event("digestA", "schedule", "section", "A", "digest");
  return pool;
}

test("web push: events reach matching subscriptions once; gone subscriptions are removed", async () => {
  const pool = await makeDb();
  const sent = [];
  const send = async (s, payload) => {
    if (s.endpoint.endsWith("/gone")) { const e = new Error("gone"); e.statusCode = 410; throw e; }
    sent.push([new URL(s.endpoint).hostname, JSON.parse(payload).body]); return {statusCode: 201};
  };
  const first = await pushPendingEvents(undefined, send);
  assert.equal(first.events, 3, "test events are skipped");
  assert.deepEqual(sent.sort(), [["fcm.googleapis.com", "all"], ["fcm.googleapis.com", "lecA"], ["web.push.apple.com", "all"]].sort());
  assert.equal(first.removed, 1);
  assert.equal((await q(`SELECT count(*)::int AS n FROM web_push_subscriptions`))[0].n, 2);
  sent.length = 0;
  await pushPendingEvents(undefined, send);
  assert.deepEqual(sent, [], "nothing is pushed twice");
  await pool.end();
});
