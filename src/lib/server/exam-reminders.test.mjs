import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";

process.env.DATABASE_URL = "postgres://pgmem:5432/test";
process.env.SESSION_SECRET = "pgmem-secret";
// Queue only: no delivery attempts to Telegram from tests.
process.env.TELEGRAM_BOT_ENABLED = "false";
process.env.TELEGRAM_BOT_TOKEN = "000:test";
process.env.BOT_OWNER_ID = "555";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const {newDb} = await import("pg-mem");
const {setPoolForTests, q} = await import("./db.ts");
const {baghdadTomorrow, reminderEvents, runExamReminders, runAndRecordExamReminders, lastReminderRun, sendReminderPreview} = await import("./exam-reminders.ts");
const {defaultQueryer} = await import("./db.ts");
const {renderMessage} = await import("./templates.ts");

const exam = (id, date, extra = {}) => ({id, subject_id: "quantum", title: "ميكانيك الكم", type: "Midterm", date,
  start_time: "12:30", room: "", sections: ["A", "B", "C", "F"], status: "confirmed", schedule_id: "midterm-2026-2027-semester-1", ...extra});

test("reminders: tomorrow is computed in Baghdad time", () => {
  assert.equal(baghdadTomorrow(new Date("2026-11-30T17:00:00Z")), "2026-12-01"); // Mon 20:00 Baghdad
  assert.equal(baghdadTomorrow(new Date("2026-11-30T21:30:00Z")), "2026-12-02"); // Tue 00:30 Baghdad
});

test("reminders: one general event for all-section exams, one per section otherwise, none for cancelled", () => {
  const events = reminderEvents([
    exam("all", "2026-12-01"),
    exam("ab", "2026-12-01", {type: "كوز يومي", sections: ["A", "B"], room: "قاعة 5"}),
    exam("cancelled", "2026-12-01", {status: "cancelled"}),
    exam("other-day", "2026-12-02"),
  ], "2026-12-01");
  assert.deepEqual(events.map(e => [e.refId, e.scope, e.section]), [
    ["reminder:all", "general", null],
    ["reminder:ab:A", "section", "A"],
    ["reminder:ab:B", "section", "B"],
  ]);
  assert.equal(events[0].url, "/exams?tab=midterms#exam-all");
  assert.equal(events[1].url, "/exams#exam-ab");
  assert.match(events[1].body, /القاعة: قاعة 5/);
  assert.match(events[0].body, /باچر الثلاثاء/);
  assert.equal(events[0].priority, "reminder");
  // A moved exam gets a new version, so it is reminded again.
  assert.notEqual(events[0].version, reminderEvents([exam("all", "2026-12-01", {start_time: "09:00"})], "2026-12-01")[0].version);
});

test("reminders: message reads as an evening-before reminder", () => {
  const [event] = reminderEvents([exam("all", "2026-12-01")], "2026-12-01");
  const {text} = renderMessage({...event, subjectName: "ميكانيك الكم"}, "https://dj3.top");
  assert.match(text, /^⏰ <b>تذكير: عندك امتحان باچر<\/b>/);
  assert.match(text, /href="https:\/\/dj3\.top\/exams\?tab=midterms#exam-all"/);
});

async function makeDb() {
  const mem = newDb();
  const {Pool} = mem.adapters.createPg();
  const pool = new Pool();
  const norm = (sql) => sql.split(/;\s*(?:\n|$)/)
    .filter(st => !st.includes("portal_admins_role_check"))
    .map(st => st.replace(/\s*CHECK \(sections <@[^)]*\)/, "")).join(";");
  let base = readFileSync(path.join(root, "database/portal-schema.sql"), "utf8");
  base = base.replace("CHECK (role IN ('super_admin','editor','viewer'))",
    "CHECK (role IN ('super_admin','editor','viewer','general_representative','section_representative','teacher'))");
  const rbac = readFileSync(path.join(root, "database/portal-rbac.sql"), "utf8");
  const tg = readFileSync(path.join(root, "database/telegram-notifications.sql"), "utf8");
  for (const stmt of norm(base + ";" + rbac + ";" + tg).split(/;\s*(?:\n|$)/)) {
    const t = stmt.replace(/--[^\n]*/g, "").trim();
    if (t) await pool.query(t);
  }
  setPoolForTests(pool);
  for (const [chat, section, status, prefs] of [
    [1001, "A", "active", {}], [1002, "B", "active", {}], [1003, "C", "active", {exams: false}], [1004, "F", "stopped", {}],
  ]) {
    await pool.query(`INSERT INTO tg_subscribers (chat_id, section, status, prefs) VALUES ($1,$2,$3,$4)`, [chat, section, status, JSON.stringify(prefs)]);
  }
  const insert = (e) => pool.query(
    `INSERT INTO portal_exams (id, subject_id, title, type, date, start_time, room, sections, status, schedule_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [e.id, e.subject_id, e.title, e.type, e.date, e.start_time, e.room, JSON.stringify(e.sections), e.status, e.schedule_id]);
  await insert(exam("m-quantum", "2026-12-01"));
  await insert(exam("quiz-b", "2026-12-01", {type: "كوز يومي", sections: ["B"]}));
  await insert(exam("m-cancel", "2026-12-01", {status: "cancelled"}));
  await insert(exam("m-later", "2026-12-02"));
  return pool;
}

test("reminders: queue tomorrow's exams for eligible subscribers exactly once", async () => {
  const pool = await makeDb();
  const now = new Date("2026-11-30T17:00:00Z");
  const first = await runExamReminders(now);
  assert.deepEqual({date: first.date, events: first.events, created: first.created}, {date: "2026-12-01", events: 2, created: 2});
  const rows = await q(`SELECT e.event_key, s.chat_id FROM tg_deliveries d JOIN tg_events e ON e.id=d.event_id
    JOIN tg_subscribers s ON s.id=d.subscriber_id ORDER BY e.event_key, s.chat_id`);
  // Midterm: A and B (C opted out of exams, F stopped). Quiz: only B.
  assert.deepEqual(rows.map(r => [r.event_key, Number(r.chat_id)]), [
    ["exam:reminder:m-quantum:v2026-12-01-12:30", 1001],
    ["exam:reminder:m-quantum:v2026-12-01-12:30", 1002],
    ["exam:reminder:quiz-b:B:v2026-12-01-12:30", 1002],
  ]);
  // A second cron run the same evening adds nothing. (pg-mem misreports RETURNING on
  // ON CONFLICT DO NOTHING, so check the stored rows, as notify.test.mjs does.)
  await runExamReminders(new Date("2026-11-30T17:40:00Z"));
  assert.equal((await q(`SELECT count(*)::int AS n FROM tg_events`))[0].n, 2);
  assert.equal((await q(`SELECT count(*)::int AS n FROM tg_deliveries`))[0].n, 3);
  await pool.end();
});

function captureTelegram() {
  const sent = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    sent.push({method: String(url).split("/").pop(), body: JSON.parse(options.body)});
    return {ok: true, status: 200, json: async () => ({ok: true, result: {message_id: 1}})};
  };
  return {sent, restore: () => { globalThis.fetch = original; }};
}

test("reminders: each run is recorded for the admin centre", async () => {
  const pool = await makeDb();
  const result = await runAndRecordExamReminders(new Date("2026-11-30T17:00:00Z"));
  assert.equal(result.ok, true);
  const last = await lastReminderRun();
  assert.equal(last.action, "reminders.run");
  assert.equal(last.detail.date, "2026-12-01");
  assert.equal(last.detail.events, 2);
  await pool.end();
});

test("reminders: a failed run is recorded and the owner is alerted on Telegram", async () => {
  const pool = await makeDb();
  const tg = captureTelegram();
  const failing = {...defaultQueryer, q: async (sql, params) => {
    if (/FROM portal_exams/.test(sql)) throw new Error("connection reset");
    return defaultQueryer.q(sql, params);
  }};
  try {
    const result = await runAndRecordExamReminders(new Date("2026-11-30T17:00:00Z"), failing);
    assert.deepEqual(result, {ok: false, error: "connection reset"});
    const last = await lastReminderRun();
    assert.equal(last.action, "reminders.failed");
    assert.equal(tg.sent.length, 1);
    assert.equal(tg.sent[0].body.chat_id, 555);
    assert.match(tg.sent[0].body.text, /فشل تشغيل تذكير الامتحانات/);
  } finally { tg.restore(); await pool.end(); }
});

test("reminders: the admin preview goes only to the given chat and queues nothing", async () => {
  const pool = await makeDb();
  const tg = captureTelegram();
  try {
    const result = await sendReminderPreview(777, new Date("2026-11-30T17:00:00Z"));
    assert.deepEqual(result, {sent: true, exam: "ميكانيك الكم"});
    assert.equal(tg.sent.length, 1);
    assert.equal(tg.sent[0].body.chat_id, 777);
    assert.match(tg.sent[0].body.text, /تجربة من لوحة الإدارة[\s\S]*تذكير: عندك امتحان باچر/);
    assert.equal((await q(`SELECT count(*)::int AS n FROM tg_events`))[0].n, 0);
    assert.equal((await q(`SELECT count(*)::int AS n FROM tg_deliveries`))[0].n, 0);
  } finally { tg.restore(); await pool.end(); }
});
