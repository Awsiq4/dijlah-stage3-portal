import {defaultQueryer, type Queryer} from "./db.ts";
import {createEvent, drainQueue, type CreateEventInput} from "./notify.ts";
import {telegramServiceEnabled} from "./flags.ts";
import {alertOwner} from "./exam-reminders.ts";

// Opt-in morning digest: at 07:00 Baghdad, each section's lectures (and any
// exam) for the day, sent only to subscribers who turned on prefs.digest.
// Days without lectures or exams send nothing. One event per section per day.

const SECTIONS = ["A", "B", "C", "F"] as const;
// Keep times left-to-right inside Arabic lines ("09:00–10:35", not reversed).
const ltr = (value: string) => "\u2066" + value + "\u2069";
const DAY_NAMES = ["الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];

export type DigestSlot = {section: string; day: number; start: string; end: string; subject_name: string | null; room: string; kind: string; status: string; note: string};
export type DigestExam = {title: string; subject_name: string | null; start_time: string; room: string; sections: unknown; type: string};

export function baghdadToday(now: Date): {date: string; weekday: number} {
  const local = new Date(now.getTime() + 3 * 60 * 60 * 1000);
  return {date: local.toISOString().slice(0, 10), weekday: local.getUTCDay()};
}

const sectionsOf = (value: unknown): string[] => {
  const list = Array.isArray(value) ? value : typeof value === "string" ? (() => { try { return JSON.parse(value); } catch { return []; } })() : [];
  return Array.isArray(list) ? list.map(String) : [];
};

export function digestBody(section: string, weekday: number, slots: readonly DigestSlot[], exams: readonly DigestExam[]): string | null {
  const today = slots.filter(slot => slot.section === section && slot.day === weekday).sort((a, b) => a.start.localeCompare(b.start));
  const examsToday = exams.filter(exam => sectionsOf(exam.sections).includes(section)).sort((a, b) => a.start_time.localeCompare(b.start_time));
  if (!today.length && !examsToday.length) return null;
  const lines: string[] = [];
  for (const exam of examsToday) {
    lines.push(`📝 ${exam.type === "Midterm" ? "امتحان المد" : exam.type === "Final" ? "امتحان نهائي" : "امتحان"}: ${exam.subject_name || exam.title}${exam.start_time ? ` · ${exam.start_time}` : ""}${exam.room ? ` · ${exam.room}` : ""}`);
  }
  if (examsToday.length && today.length) lines.push("");
  for (const slot of today) {
    const subject = slot.subject_name || "مادة غير محددة";
    const kind = slot.kind === "practical" ? "عملي" : "نظري";
    const status = slot.status === "cancelled" ? " — ❌ ملغاة" : slot.status === "moved" ? " — ⚠️ موعد منقول" : slot.status === "extra" ? " — ➕ إضافية" : "";
    lines.push(`🕘 ${ltr(`${slot.start}–${slot.end}`)} · ${subject} (${kind})${slot.room ? ` · ${slot.room}` : ""}${status}${slot.note ? `\n   ${slot.note}` : ""}`);
  }
  return `${DAY_NAMES[weekday]} · الشعبة ${section}\n\n${lines.join("\n")}`;
}

export async function runMorningDigest(now = new Date(), db: Queryer = defaultQueryer): Promise<{date: string; sections: number; created: number; recipients: number; weekly?: number; delivery?: Awaited<ReturnType<typeof drainQueue>>}> {
  const {date, weekday} = baghdadToday(now);
  const [slots, exams] = await Promise.all([
    db.q<DigestSlot>(`SELECT s.section, s.day, s.start, s."end" AS "end", p.name AS subject_name, s.room, s.kind, s.status, s.note
      FROM portal_schedule s LEFT JOIN portal_subjects p ON p.id = s.subject_id WHERE s.day = $1`, [weekday]),
    db.q<DigestExam>(`SELECT e.title, p.name AS subject_name, e.start_time, e.room, e.sections, e.type
      FROM portal_exams e LEFT JOIN portal_subjects p ON p.id = e.subject_id
      WHERE e.date = $1 AND e.status <> 'cancelled' AND e.archived_at IS NULL`, [date]),
  ]);
  let sections = 0, created = 0, recipients = 0;
  for (const section of SECTIONS) {
    const body = digestBody(section, weekday, slots, exams);
    if (!body) continue;
    sections++;
    const event: CreateEventInput = {type: "schedule", priority: "digest", scope: "section", section,
      refId: `digest:${section}`, version: date, title: "جدول اليوم", body, url: `/schedule?day=${weekday}`};
    const result = await createEvent(event, db);
    if (result.created) { created++; recipients += result.recipients; }
  }
  // Thursdays: also the opt-in preview of next week (Saturday to Friday).
  const weekly = weekday === 4 ? await queueWeeklyPreview(date, db) : {sections: 0, created: 0, recipients: 0};
  created += weekly.created; recipients += weekly.recipients;
  if (!created || !telegramServiceEnabled()) return {date, sections, created, recipients, weekly: weekly.sections};
  return {date, sections, created, recipients, weekly: weekly.sections, delivery: await drainQueue(500)};
}

export type WeeklyExam = {date: string; start_time: string; title: string; subject_name: string | null; type: string; sections: unknown};
export type WeeklyAssignment = {title: string; due_at: string; subject_name: string | null; sections: unknown};

const addDays = (date: string, days: number) => new Date(Date.parse(date + "T00:00:00Z") + days * 86_400_000).toISOString().slice(0, 10);
const shortDate = new Intl.DateTimeFormat("ar-IQ", {timeZone: "UTC", weekday: "long", day: "numeric", month: "long"});

export function weeklyBody(section: string, from: string, to: string, exams: readonly WeeklyExam[], assignments: readonly WeeklyAssignment[]): string | null {
  const mine = <T extends {sections: unknown}>(rows: readonly T[]) => rows.filter(row => sectionsOf(row.sections).includes(section));
  const e = mine(exams).sort((a, b) => a.date.localeCompare(b.date) || a.start_time.localeCompare(b.start_time));
  const a = mine(assignments).sort((x, y) => x.due_at.localeCompare(y.due_at));
  if (!e.length && !a.length) return null;
  const day = (d: string) => shortDate.format(new Date(d + "T12:00:00Z"));
  const lines = [`الأسبوع ${day(from)} – ${day(to)} · الشعبة ${section}`];
  if (e.length) lines.push("", "📝 الامتحانات:", ...e.map(x => `• ${day(x.date)}${x.start_time ? " · " + x.start_time : ""} — ${x.subject_name || x.title}${x.type === "Midterm" ? " (المد)" : x.type === "Final" ? " (نهائي)" : ""}`));
  if (a.length) lines.push("", "📄 تسليم الواجبات:", ...a.map(x => `• ${day(x.due_at.slice(0, 10))} — ${x.title}${x.subject_name ? " · " + x.subject_name : ""}`));
  return lines.join("\n");
}

async function queueWeeklyPreview(thursday: string, db: Queryer): Promise<{sections: number; created: number; recipients: number}> {
  const from = addDays(thursday, 2), to = addDays(thursday, 8);
  const [exams, assignments] = await Promise.all([
    db.q<WeeklyExam>(`SELECT e.date, e.start_time, e.title, p.name AS subject_name, e.type, e.sections FROM portal_exams e
      LEFT JOIN portal_subjects p ON p.id = e.subject_id
      WHERE e.date >= $1 AND e.date <= $2 AND e.status <> 'cancelled' AND e.archived_at IS NULL`, [from, to]),
    db.q<WeeklyAssignment>(`SELECT a.title, a.due_at, p.name AS subject_name, a.sections FROM portal_assignments a
      LEFT JOIN portal_subjects p ON p.id = a.subject_id
      WHERE substring(a.due_at from 1 for 10) >= $1 AND substring(a.due_at from 1 for 10) <= $2 AND a.status = 'active' AND a.archived_at IS NULL`, [from, to]),
  ]);
  let sections = 0, created = 0, recipients = 0;
  for (const section of SECTIONS) {
    const body = weeklyBody(section, from, to, exams, assignments);
    if (!body) continue;
    sections++;
    const result = await createEvent({type: "schedule", priority: "weekly", scope: "section", section,
      refId: `weekly:${section}`, version: from, title: "الأسبوع الجاي", body, url: "/this-week"}, db);
    if (result.created) { created++; recipients += result.recipients; }
  }
  return {sections, created, recipients};
}

export async function runAndRecordMorningDigest(now = new Date(), db: Queryer = defaultQueryer): Promise<{ok: true; run: Awaited<ReturnType<typeof runMorningDigest>>} | {ok: false; error: string}> {
  try {
    const run = await runMorningDigest(now, db);
    await db.q(`INSERT INTO tg_audit (action, detail) VALUES ($1,$2)`, ["digest.run", run]).catch(() => {});
    return {ok: true, run};
  } catch (err) {
    const error = err instanceof Error ? err.message.slice(0, 300) : "unknown error";
    await db.q(`INSERT INTO tg_audit (action, detail) VALUES ($1,$2)`, ["digest.failed", {date: baghdadToday(now).date, error}]).catch(() => {});
    await alertOwner(`⚠️ <b>فشل إرسال جدول الصباح</b>\n\n<code>${error.replace(/[<>&]/g, "")}</code>`);
    return {ok: false, error};
  }
}
