import {defaultQueryer, type Queryer} from "./db.ts";
import {createEvent, drainQueue, type CreateEventInput} from "./notify.ts";
import {telegramServiceEnabled} from "./flags.ts";

// Evening-before Telegram reminders for exams. A daily cron calls
// runExamReminders(); each exam/section/date/time gets one event key, so a
// repeated run never sends twice, while a rescheduled exam is reminded again.

export type ReminderExamRow = {
  id: string;
  subject_id: string;
  title: string;
  type: string;
  date: string;
  start_time: string;
  room: string;
  sections: unknown;
  status: string;
  schedule_id: string | null;
};

const ALL_SECTIONS = ["A", "B", "C", "F"] as const;
const DAY_MS = 86_400_000;
const weekday = new Intl.DateTimeFormat("ar-IQ", {timeZone: "Asia/Baghdad", weekday: "long", day: "numeric", month: "long"});
const clock = new Intl.DateTimeFormat("ar-IQ", {timeZone: "Asia/Baghdad", hour: "numeric", minute: "2-digit", hour12: true, dayPeriod: "long"});

export function baghdadTomorrow(now: Date): string {
  return new Date(now.getTime() + 3 * 60 * 60 * 1000 + DAY_MS).toISOString().slice(0, 10);
}

function sectionsOf(value: unknown): string[] {
  const list = Array.isArray(value) ? value : typeof value === "string" ? (() => { try { return JSON.parse(value); } catch { return []; } })() : [];
  return (Array.isArray(list) ? list : []).filter((s): s is string => ALL_SECTIONS.includes(s as typeof ALL_SECTIONS[number]));
}

export function reminderEvents(exams: readonly ReminderExamRow[], date: string): CreateEventInput[] {
  const events: CreateEventInput[] = [];
  for (const exam of exams) {
    if (exam.date !== date || exam.status === "cancelled") continue;
    const sections = sectionsOf(exam.sections);
    if (!sections.length) continue;
    const noon = new Date(`${exam.date}T12:00:00+03:00`);
    const time = exam.start_time ? clock.format(new Date(`${exam.date}T${exam.start_time}:00+03:00`)) : "الوقت غير محدد";
    const midterm = exam.type === "Midterm";
    const body = [
      `📅 باچر ${weekday.format(noon)} · ${time}`,
      exam.room ? `📍 القاعة: ${exam.room}` : "",
      exam.status === "provisional" ? "⚠️ الموعد غير نهائي، تابع البوابة." : "",
    ].filter(Boolean).join("\n");
    const base = {
      type: "exam" as const,
      title: exam.title,
      body,
      url: `${midterm ? "/exams?tab=midterms" : "/exams"}#exam-${encodeURIComponent(exam.id)}`,
      subject_id: exam.subject_id || null,
      priority: "reminder",
      version: `${exam.date}-${exam.start_time || "na"}`,
    };
    const everyone = ALL_SECTIONS.every(s => sections.includes(s));
    if (everyone) events.push({...base, refId: `reminder:${exam.id}`, scope: "general", section: null});
    else for (const section of sections) events.push({...base, refId: `reminder:${exam.id}:${section}`, scope: "section", section});
  }
  return events;
}

export async function runExamReminders(now = new Date(), db: Queryer = defaultQueryer): Promise<{date: string; events: number; created: number; recipients: number; delivery?: Awaited<ReturnType<typeof drainQueue>>}> {
  const date = baghdadTomorrow(now);
  const exams = await db.q<ReminderExamRow>(
    `SELECT id, subject_id, title, type, date, start_time, room, sections, status, schedule_id
     FROM portal_exams WHERE date = $1 AND status <> 'cancelled' AND archived_at IS NULL`, [date]);
  const events = reminderEvents(exams, date);
  let created = 0, recipients = 0;
  for (const event of events) {
    const result = await createEvent(event, db);
    if (result.created) { created++; recipients += result.recipients; }
  }
  if (!created || !telegramServiceEnabled()) return {date, events: events.length, created, recipients};
  const delivery = await drainQueue(500);
  return {date, events: events.length, created, recipients, delivery};
}

