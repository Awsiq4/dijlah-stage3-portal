import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";

process.env.DATABASE_URL = "postgres://pgmem:5432/test";
process.env.SESSION_SECRET = "pgmem-secret";
process.env.TELEGRAM_BOT_ENABLED = "false";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const {newDb} = await import("pg-mem");
const {setPoolForTests, q} = await import("./db.ts");
const {baghdadToday, digestBody, runMorningDigest} = await import("./morning-digest.ts");
const {selectRecipients} = await import("./targeting.ts");
const {renderMessage} = await import("./templates.ts");

const slot = (section, day, start, end, subject, extra = {}) => ({section, day, start, end, subject_name: subject, room: "B606", kind: "theory", status: "normal", note: "", ...extra});

test("digest: Baghdad date and weekday", () => {
  assert.deepEqual(baghdadToday(new Date("2026-11-30T04:00:00Z")), {date: "2026-11-30", weekday: 1}); // Mon 07:00
  assert.deepEqual(baghdadToday(new Date("2026-11-30T21:30:00Z")), {date: "2026-12-01", weekday: 2});
});

test("digest: lists the section's lectures in order, exams first, nothing on a free day", () => {
  const slots = [
    slot("A", 2, "11:30", "13:55", "البصريات اللاخطية"),
    slot("A", 2, "09:00", "10:35", "الإلكترونيات البصرية", {status: "cancelled"}),
    slot("B", 2, "09:00", "10:35", "ميكانيك الكم"),
  ];
  const exams = [{title: "ميكانيك الكم", subject_name: "ميكانيك الكم", start_time: "12:30", room: "", sections: ["A", "B", "C", "F"], type: "Midterm"}];
  const body = digestBody("A", 2, slots, exams);
  assert.match(body, /^الثلاثاء · الشعبة A/);
  const lines = body.split("\n").filter(Boolean);
  assert.match(lines[1], /📝 امتحان المد: ميكانيك الكم · 12:30/);
  assert.match(lines[2], /\u206609:00–10:35\u2069 · الإلكترونيات البصرية .* — ❌ ملغاة/);
  assert.match(lines[3], /\u206611:30–13:55\u2069 · البصريات اللاخطية/);
  assert.doesNotMatch(body, /الشعبة B/);
  assert.equal(digestBody("A", 1, slots, []), null);
});

test("digest: only subscribers who opted in receive it", () => {
  const event = {type: "schedule", scope: "section", section: "A", priority: "digest"};
  const subs = [
    {id: 1, chat_id: 1, section: "A", status: "active", prefs: {}},
    {id: 2, chat_id: 2, section: "A", status: "active", prefs: {digest: true}},
    {id: 3, chat_id: 3, section: "B", status: "active", prefs: {digest: true}},
    {id: 4, chat_id: 4, section: "A", status: "active", prefs: {digest: true, schedule: false}},
  ];
  assert.deepEqual(selectRecipients(event, subs).map(s => s.id), [2, 4]);
  // Ordinary schedule changes still reach everyone in the section who did not opt out.
  assert.deepEqual(selectRecipients({...event, priority: "normal"}, subs).map(s => s.id), [1, 2]);
});

test("digest: message mentions how to turn it off", () => {
  const {text} = renderMessage({type: "schedule", scope: "section", section: "A", priority: "digest", title: "جدول اليوم", body: "الثلاثاء · الشعبة A", url: "/schedule?day=2"}, "https://dj3.top");
  assert.match(text, /^☀️ <b>صباح الخير — جدول اليوم<\/b>/);
  assert.match(text, /\/settings/);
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
  for (const [chat, section, prefs] of [[2001, "A", {}], [2002, "A", {digest: true}], [2003, "B", {digest: true}], [2004, "C", {digest: true}]]) {
    await pool.query(`INSERT INTO tg_subscribers (chat_id, section, status, prefs) VALUES ($1,$2,'active',$3)`, [chat, section, JSON.stringify(prefs)]);
  }
  await pool.query(`INSERT INTO portal_subjects (id, name) VALUES ('quantum','ميكانيك الكم'), ('nonlinear','البصريات اللاخطية')`);
  for (const [id, section, day, start, end, subject] of [
    ["a-tue", "A", 2, "11:30", "13:55", "nonlinear"], ["b-tue", "B", 2, "09:00", "10:35", "quantum"], ["a-sun", "A", 0, "09:00", "10:35", "quantum"],
  ]) {
    await pool.query(`INSERT INTO portal_schedule (id, section, day, start, "end", subject_id) VALUES ($1,$2,$3,$4,$5,$6)`, [id, section, day, start, end, subject]);
  }
  return pool;
}

test("digest: queues one event per section with lectures today, for opted-in subscribers, once", async () => {
  const pool = await makeDb();
  const tuesday = new Date("2026-12-01T04:00:00Z");
  const run = await runMorningDigest(tuesday);
  assert.deepEqual({date: run.date, sections: run.sections}, {date: "2026-12-01", sections: 2});
  const rows = await q(`SELECT e.event_key, s.chat_id FROM tg_deliveries d JOIN tg_events e ON e.id=d.event_id
    JOIN tg_subscribers s ON s.id=d.subscriber_id ORDER BY s.chat_id`);
  assert.deepEqual(rows.map(r => [r.event_key, Number(r.chat_id)]), [
    ["schedule:digest:A:v2026-12-01", 2002],
    ["schedule:digest:B:v2026-12-01", 2003],
  ]);
  await runMorningDigest(new Date("2026-12-01T04:30:00Z"));
  assert.equal((await q(`SELECT count(*)::int AS n FROM tg_deliveries`))[0].n, 2);
  // Monday: no lectures for anyone, so nothing is queued.
  const monday = await runMorningDigest(new Date("2026-11-30T04:00:00Z"));
  assert.equal(monday.sections, 0);
  await pool.end();
});

const {weeklyBody} = await import("./morning-digest.ts");
const {deliveryStats} = await import("./exam-reminders.ts");

test("weekly: lists next week's exams then assignments for the section, or nothing", () => {
  const exams = [
    {date: "2026-12-08", start_time: "12:30", title: "الإلكترونيات البصرية", subject_name: "الإلكترونيات البصرية", type: "Midterm", sections: ["A", "B", "C", "F"]},
    {date: "2026-12-06", start_time: "12:30", title: "تطبيقات الليزر", subject_name: "تطبيقات الليزر الصناعية", type: "Midterm", sections: ["A", "B", "C", "F"]},
    {date: "2026-12-07", start_time: "", title: "كوز", subject_name: "ميكانيك الكم", type: "كوز يومي", sections: ["B"]},
  ];
  const assignments = [{title: "تقرير المختبر", due_at: "2026-12-09T23:59:00+03:00", subject_name: "الأنظمة الرقمية", sections: ["A"]}];
  const body = weeklyBody("A", "2026-12-05", "2026-12-11", exams, assignments);
  const lines = body.split("\n").filter(Boolean);
  assert.match(lines[0], /^الأسبوع .+ – .+ · الشعبة A$/);
  assert.match(lines[2], /الأحد.*12:30 — تطبيقات الليزر الصناعية \(المد\)/);
  assert.match(lines[3], /الثلاثاء.*الإلكترونيات البصرية/);
  assert.match(body, /📄 تسليم الواجبات:\n• .+ — تقرير المختبر · الأنظمة الرقمية/);
  assert.doesNotMatch(body, /كوز/);
  assert.equal(weeklyBody("C", "2026-12-05", "2026-12-11", [], assignments), null);
});

test("weekly: queued on Thursdays only, for subscribers who opted in", async () => {
  const pool = await makeDb();
  await pool.query(`INSERT INTO tg_subscribers (chat_id, section, status, prefs) VALUES (2005,'A','active','{"weekly":true}')`);
  await pool.query(`INSERT INTO portal_exams (id, subject_id, title, type, date, start_time, sections, status) VALUES ('wk','quantum','ميكانيك الكم','Midterm','2026-12-06','12:30',$1,'confirmed')`, [JSON.stringify(["A", "B", "C", "F"])]);
  const thursday = await runMorningDigest(new Date("2026-12-03T04:00:00Z"));
  assert.equal(thursday.weekly, 4);
  const weekly = await q(`SELECT e.event_key, s.chat_id FROM tg_deliveries d JOIN tg_events e ON e.id=d.event_id JOIN tg_subscribers s ON s.id=d.subscriber_id WHERE e.priority='weekly'`);
  assert.deepEqual(weekly.map(r => [r.event_key, Number(r.chat_id)]), [["schedule:weekly:A:v2026-12-05", 2005]]);
  const friday = await runMorningDigest(new Date("2026-12-04T04:00:00Z"));
  assert.equal(friday.weekly, 0);
  await pool.end();
});

test("delivery stats: counts the last week's deliveries by kind and status", async () => {
  const pool = await makeDb();
  await runMorningDigest(new Date("2026-12-01T04:00:00Z"));
  await pool.query(`UPDATE tg_deliveries SET status='sent' WHERE id = (SELECT min(id) FROM tg_deliveries)`);
  const stats = await deliveryStats();
  assert.deepEqual(stats.rows, [{kind: "digest", sent: 1, failed: 0, pending: 1}]);
  assert.equal(stats.blocked, 0);
  await pool.end();
});
