import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";

process.env.DATABASE_URL = "postgres://pgmem:5432/test";
process.env.TELEGRAM_BOT_TOKEN = "test-only";
process.env.SESSION_SECRET = "pgmem-test-secret";
process.env.PORTAL_BASE_URL = "https://dj3.top";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const {newDb, DataType} = await import("pg-mem");
const {setPoolForTests} = await import("./db.ts");

async function makeDb() {
  const mem = newDb();
  // PostgreSQL has LEFT(text, int); pg-mem does not (used by the assignments query).
  mem.public.registerFunction({name: "left", args: [DataType.text, DataType.integer], returns: DataType.text, implementation: (t, n) => t == null ? null : String(t).slice(0, n)});
  const pool = new (mem.adapters.createPg().Pool)();
  let base = readFileSync(path.join(root, "database/portal-schema.sql"), "utf8").replace("CHECK (role IN ('super_admin','editor','viewer'))",
    "CHECK (role IN ('super_admin','editor','viewer','general_representative','section_representative','teacher'))");
  const rbac = readFileSync(path.join(root, "database/portal-rbac.sql"), "utf8").split(/;\s*(?:\n|$)/)
    .map(st => st.replace(/\s*CHECK \(sections <@[^)]*\)/, "")).filter(st => !st.includes("portal_admins_role_check"));
  for (const sql of [base, rbac.join(";"), readFileSync(path.join(root, "database/telegram-notifications.sql"), "utf8")])
    for (const stmt of sql.split(/;\s*(?:\n|$)/)) { const t = stmt.replace(/--[^\n]*/g, "").trim(); if (t) await pool.query(t); }
  setPoolForTests(pool);
  await pool.query(`INSERT INTO portal_subjects (id, name) VALUES ('quantum-mechanics','ميكانيك الكم'), ('digital','الأنظمة الرقمية')`);
  await pool.query(`INSERT INTO tg_subscribers (chat_id, section, status) VALUES (90,'A','active')`);
  for (let day = 0; day < 7; day++)
    await pool.query(`INSERT INTO portal_schedule (id, section, day, start, "end", subject_id, room, kind) VALUES ($1,'A',$2,'09:00','10:35','digital','B606','theory')`, ["s" + day, day]);
  await pool.query(`INSERT INTO portal_exams (id, subject_id, title, type, date, start_time, room, sections, status) VALUES
    ('m1','quantum-mechanics','ميكانيك الكم','Midterm','2099-01-05','12:30','',$1,'confirmed')`, [JSON.stringify(["A","B","C","F"])]);
  await pool.query(`INSERT INTO portal_lectures (id, subject_id, number, title, file_url, status, sections) VALUES
    ('l1','quantum-mechanics',1,'محاضرة 1','https://store.example/l1.pdf','published',$1),
    ('l2','quantum-mechanics',2,'محاضرة 2 لشعبة B','https://store.example/l2.pdf','published',$2)`, [JSON.stringify(["A","B","C","F"]), JSON.stringify(["B"])]);
  await pool.query(`INSERT INTO portal_announcements (id, title, body, scope, section) VALUES ('a1','تبليغ','نص','general','all')`).catch(() => {});
  return pool;
}

const calls = [];
let failPhoto = false;
let failDocument = false;
globalThis.fetch = async (url, opts) => {
  const method = String(url).split("/").pop();
  calls.push({method, body: JSON.parse(opts.body)});
  if (method === "sendPhoto" && failPhoto) return {ok: false, json: async () => ({ok: false, description: "wrong file"})};
  if (method === "sendDocument" && failDocument) return {ok: false, json: async () => ({ok: false, description: "file is too big"})};
  if (method === "sendDocument") return {ok: true, json: async () => ({ok: true, result: {message_id: 2, document: {file_id: "FILE-" + calls.length}}})};
  return {ok: true, json: async () => ({ok: true, result: {message_id: 1}})};
};
const {homeMenuFor, handleNavCallback, handleStudentCallback, sendWelcome, sendStartCard} = await import("./botx.ts");
const last = () => calls.at(-1).body;
const buttons = body => body.reply_markup.inline_keyboard.flat();

test("design: student home menu is a two-column grid with search and the Mini App", () => {
  const rows = homeMenuFor(null, true).inline_keyboard;
  assert.ok(rows.slice(0, 4).every(row => row.length === 2));
  const flat = rows.flat();
  assert.ok(flat.some(b => b.callback_data === "stu:search"));
  assert.deepEqual(flat.find(b => b.web_app)?.web_app, {url: "https://dj3.top"});
});

test("design: home greets with the section, today's lectures and the next exam", async () => {
  const pool = await makeDb(); calls.length = 0;
  await handleNavCallback(90, 90, "nav:home");
  const body = last();
  assert.equal(body.parse_mode, "HTML");
  assert.match(body.text, /الشعبة A/);
  assert.match(body.text, /اليوم \(.+\): محاضرة وحدة/);
  assert.match(body.text, /أقرب امتحان: ميكانيك الكم — بعد \d+ يوم/);
  await pool.end();
});

test("design: schedule is grouped by day with names, kinds and rooms, and links are buttons", async () => {
  const pool = await makeDb(); calls.length = 0;
  await handleStudentCallback(90, 90, "stu:sched:week");
  const body = last();
  assert.match(body.text, /^🗓 جدول شعبة A — الأسبوع كاملًا/);
  assert.match(body.text, /<b>السبت<\/b>\n🕘 \u206609:00–10:35\u2069 · الأنظمة الرقمية \(نظري\) · B606/);
  assert.ok(body.text.indexOf("السبت") < body.text.indexOf("الأحد"), "Saturday first");
  assert.doesNotMatch(body.text, /https?:\/\//);
  assert.ok(buttons(body).some(b => b.url === "https://dj3.top/schedule"));
  assert.ok(buttons(body).some(b => b.callback_data === "stu:sched:tomorrow"));
  await pool.end();
});

test("design: exams show the subject, an Arabic date, the countdown and a calendar button", async () => {
  const pool = await makeDb(); calls.length = 0;
  await handleStudentCallback(90, 90, "stu:exams");
  const body = last();
  assert.match(body.text, /<b>ميكانيك الكم<\/b> — امتحان المد\n {3}.+كانون الثاني · 12:30 · <i>بعد \d+ يوم<\/i>/);
  assert.doesNotMatch(body.text, /2099-01-05|https?:\/\//);
  assert.ok(buttons(body).some(b => b.url === "https://dj3.top/api/public/calendar?section=A"));
  await pool.end();
});

test("design: welcome is a photo card with section buttons, with a text fallback", async () => {
  calls.length = 0; failPhoto = false;
  await sendWelcome(55);
  assert.equal(calls[0].method, "sendPhoto");
  assert.equal(calls[0].body.photo, "https://dj3.top/images/og-image.jpg");
  assert.deepEqual(calls[0].body.reply_markup.inline_keyboard.map(r => r.map(b => b.callback_data)), [["sec:A", "sec:B"], ["sec:C", "sec:F"]]);
  calls.length = 0; failPhoto = true;
  await sendWelcome(55);
  assert.deepEqual(calls.map(c => c.method), ["sendPhoto", "sendMessage"]);
  failPhoto = false;
});

test("files: lectures are buttons that send the PDF into the chat, reusing Telegram's file id", async () => {
  const pool = await makeDb(); calls.length = 0;
  await handleStudentCallback(90, 90, "stu:lec:quantum-mechanics");
  const list = buttons(last());
  assert.ok(list.some(b => b.callback_data === "stu:file:l1"));
  assert.ok(!list.some(b => b.callback_data === "stu:file:l2"), "B-only lecture hidden from A");
  assert.ok(!list.some(b => b.url?.endsWith(".pdf")));
  calls.length = 0;
  await handleStudentCallback(90, 90, "stu:file:l1");
  await handleStudentCallback(90, 90, "stu:file:l1");
  assert.deepEqual(calls.map(c => [c.method, c.body.document]), [["sendDocument", "https://store.example/l1.pdf"], ["sendDocument", "FILE-1"]]);
  assert.match(calls[0].body.caption, /محاضرة 1[\s\S]*ميكانيك الكم/);
  await pool.end();
});

test("files: other sections' files are refused, and a file Telegram cannot fetch falls back to a link", async () => {
  const pool = await makeDb(); calls.length = 0;
  await handleStudentCallback(90, 90, "stu:file:l2");
  assert.deepEqual(calls.map(c => c.method), ["sendMessage"]);
  assert.match(last().text, /غير متاح لشعبتك/);
  calls.length = 0; failDocument = true;
  await pool.query(`UPDATE portal_lectures SET file_url='https://store.example/big.pdf' WHERE id='l1'`);
  await handleStudentCallback(90, 90, "stu:file:l1");
  failDocument = false;
  assert.deepEqual(calls.map(c => c.method), ["sendDocument", "sendMessage"]);
  assert.ok(buttons(last()).some(b => b.url === "https://store.example/big.pdf"));
  await pool.end();
});

const {botSearch, searchReply, inlineResults} = await import("./bot-search.ts");
const {privateTelegramUpdate} = await import("./telegram-update.ts");

test("search: typed text finds the section's lectures, subjects and exams with bot buttons", async () => {
  const pool = await makeDb();
  const results = await botSearch("A", "ميكانيك");
  const kinds = results.map(r => r.kind);
  assert.ok(kinds.includes("subject") && kinds.includes("exam") && kinds.includes("lecture"), JSON.stringify(kinds));
  assert.ok(!results.some(r => r.id === "l2"), "B-only lecture not offered to A");
  const reply = searchReply("ميكانيك", results);
  const flat = reply.keyboard.flat();
  assert.ok(flat.some(b => b.callback_data === "stu:file:l1"));
  assert.ok(flat.some(b => b.callback_data === "stu:lec:quantum-mechanics"));
  assert.ok(flat.every(b => !b.callback_data || Buffer.byteLength(b.callback_data) <= 64));
  assert.match(searchReply("zzz", []).text, /ما لگيت شي/);
  await pool.end();
});

test("inline mode: results are shareable cards linking to the portal", async () => {
  const pool = await makeDb();
  const cards = inlineResults(await botSearch("A", "ميكانيك"));
  assert.ok(cards.length >= 3);
  for (const card of cards) {
    assert.equal(card.type, "article");
    assert.equal(card.input_message_content.parse_mode, "HTML");
    assert.match(card.reply_markup.inline_keyboard[0][0].url, /^https:\/\/dj3\.top\//);
    assert.ok(card.id.length <= 64);
  }
  await pool.end();
});

test("inline mode: the webhook validator accepts inline queries and rejects malformed ones", () => {
  const from = {id: 5, first_name: "x"};
  assert.ok(privateTelegramUpdate({update_id: 1, inline_query: {id: "q1", from, query: "ميكانيك", offset: ""}}));
  assert.equal(privateTelegramUpdate({update_id: 1, inline_query: {id: "q1", from, query: "x".repeat(300)}}), null);
  assert.equal(privateTelegramUpdate({update_id: 1, inline_query: {id: "", from, query: "a"}}), null);
  assert.equal(privateTelegramUpdate({update_id: 1, inline_query: {id: "q1", from, query: "a"}, message: {}}), null);
});

test("start card: everyone gets the photo; the menu depends on who they are", async () => {
  const pool = await makeDb(); calls.length = 0;
  await sendStartCard(90, 90);                       // student with a section
  assert.equal(calls.at(-1).method, "sendPhoto");
  assert.match(calls.at(-1).body.caption, /الشعبة A/);
  assert.ok(calls.at(-1).body.reply_markup.inline_keyboard.flat().some(b => b.callback_data === "stu:sched"));
  calls.length = 0;
  await sendStartCard(91, 91);                       // brand-new student
  assert.equal(calls.at(-1).method, "sendPhoto");
  assert.deepEqual(calls.at(-1).body.reply_markup.inline_keyboard.flat().map(b => b.callback_data), ["sec:A", "sec:B", "sec:C", "sec:F"]);
  calls.length = 0;
  await pool.query(`INSERT INTO tg_subscribers (chat_id, section, status) VALUES (92,'B','stopped')`);
  await sendStartCard(92, 92);                       // stopped: reactivation screen first
  assert.equal(calls.at(-1).method, "sendMessage");
  assert.equal(calls.at(-1).body.reply_markup.inline_keyboard[0][0].callback_data, "sec:B");
  await pool.end();
});

test("layout: settings show each notification's state with account actions, and tabs mark the active one", async () => {
  const pool = await makeDb(); calls.length = 0;
  await pool.query(`UPDATE tg_subscribers SET prefs='{"lectures":false,"digest":true}' WHERE chat_id=90`);
  await handleStudentCallback(90, 90, "stu:prefs");
  const flat = buttons(last());
  assert.equal(flat.find(b => b.callback_data === "pref:lectures").text, "⬜ المحاضرات");
  assert.equal(flat.find(b => b.callback_data === "pref:exams").text, "✅ الامتحانات والكوزات");
  assert.match(flat.find(b => b.callback_data === "pref:digest").text, /^✅/);
  assert.ok(flat.some(b => b.callback_data === "stu:stop") && flat.some(b => b.callback_data === "stu:sec"));
  await handleStudentCallback(90, 90, "stu:sched:tomorrow");
  assert.deepEqual(last().reply_markup.inline_keyboard[0].map(b => b.text), ["اليوم", "● باچر", "الأسبوع"]);
  await pool.end();
});
