import {defaultQueryer, type Queryer} from "./db.ts";
import {createEvent, drainQueue, type CreateEventInput} from "./notify.ts";
import {BOT_OWNER_ID, telegramServiceEnabled} from "./flags.ts";
import {sendMessage} from "./telegram.ts";
import {renderMessage} from "./templates.ts";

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
    const tab = exam.type === "Midterm" ? "?tab=midterms" : exam.type === "Final" ? "?tab=finals" : "";
    const body = [
      `📅 باچر ${weekday.format(noon)} · ${time}`,
      exam.room ? `📍 القاعة: ${exam.room}` : "",
      exam.status === "provisional" ? "⚠️ الموعد غير نهائي، تابع البوابة." : "",
    ].filter(Boolean).join("\n");
    const base = {
      type: "exam" as const,
      title: exam.title,
      body,
      url: `/exams${tab}#exam-${encodeURIComponent(exam.id)}`,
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


export type ReminderRun = Awaited<ReturnType<typeof runExamReminders>>;

// Cron entry point: runs the reminders, records the outcome in tg_audit so the
// admin Telegram centre can show the last run, and alerts the owner on failure.
export async function runAndRecordExamReminders(now = new Date(), db: Queryer = defaultQueryer): Promise<{ok: true; run: ReminderRun} | {ok: false; error: string}> {
  try {
    const run = await runExamReminders(now, db);
    await db.q(`INSERT INTO tg_audit (action, detail) VALUES ($1,$2)`, ["reminders.run", run]).catch(() => {});
    return {ok: true, run};
  } catch (err) {
    const error = err instanceof Error ? err.message.slice(0, 300) : "unknown error";
    await db.q(`INSERT INTO tg_audit (action, detail) VALUES ($1,$2)`, ["reminders.failed", {date: baghdadTomorrow(now), error}]).catch(() => {});
    await alertOwner(`⚠️ <b>فشل تشغيل تذكير الامتحانات</b>\nامتحانات يوم ${baghdadTomorrow(now)} ما انرسل تذكيرها.\n\n<code>${error.replace(/[<>&]/g, "")}</code>`);
    return {ok: false, error};
  }
}

export async function alertOwner(text: string): Promise<void> {
  if (!/^[1-9][0-9]{0,16}$/.test(BOT_OWNER_ID)) return;
  await sendMessage(Number(BOT_OWNER_ID), text, {parseMode: "HTML"}).catch(() => {});
}

// Messages queued in the last 7 days, by kind and delivery status, plus
// subscribers who blocked the bot in that period.
export type DeliveryStat = {kind: string; sent: number; failed: number; pending: number};
export async function deliveryStats(db: Queryer = defaultQueryer): Promise<{rows: DeliveryStat[]; blocked: number}> {
  const rows = await db.q<{type: string; priority: string; status: string; n: number}>(
    `SELECT e.type, e.priority, d.status, count(*)::int AS n FROM tg_deliveries d JOIN tg_events e ON e.id = d.event_id
     WHERE d.created_at > now() - interval '7 days' GROUP BY e.type, e.priority, d.status`);
  const kinds = new Map<string, DeliveryStat>();
  for (const row of rows) {
    const kind = row.priority === "reminder" || row.priority === "digest" || row.priority === "weekly" ? row.priority : row.type;
    const stat = kinds.get(kind) || {kind, sent: 0, failed: 0, pending: 0};
    if (row.status === "sent" || row.status === "failed" || row.status === "pending") stat[row.status] += Number(row.n);
    kinds.set(kind, stat);
  }
  const blocked = await db.q<{n: number}>(`SELECT count(*)::int AS n FROM tg_audit WHERE action='subscriber.stopped' AND created_at > now() - interval '7 days'`);
  return {rows: [...kinds.values()].sort((a, b) => (b.sent + b.failed + b.pending) - (a.sent + a.failed + a.pending)), blocked: Number(blocked[0]?.n || 0)};
}

export async function lastReminderRun(db: Queryer = defaultQueryer): Promise<{action: string; detail: unknown; created_at: string} | null> {
  const rows = await db.q<{action: string; detail: unknown; created_at: string}>(
    `SELECT action, detail, created_at FROM tg_audit WHERE action IN ('reminders.run','reminders.failed') ORDER BY id DESC LIMIT 1`);
  return rows[0] ?? null;
}

// Admin preview: the reminder for the next upcoming exam, rendered exactly as
// students would get it, sent only to the given chat. Nothing is queued.
export async function sendReminderPreview(chatId: number, now = new Date(), db: Queryer = defaultQueryer, baseUrl = "https://dj3.top"): Promise<{sent: boolean; exam?: string; reason?: string}> {
  const today = new Date(now.getTime() + 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const rows = await db.q<ReminderExamRow & {subject_name: string | null}>(
    `SELECT e.id, e.subject_id, e.title, e.type, e.date, e.start_time, e.room, e.sections, e.status, e.schedule_id, s.name AS subject_name
     FROM portal_exams e LEFT JOIN portal_subjects s ON s.id = e.subject_id
     WHERE e.date >= $1 AND e.status <> 'cancelled' AND e.archived_at IS NULL ORDER BY e.date, e.start_time LIMIT 1`, [today]);
  const exam = rows[0];
  if (!exam) return {sent: false, reason: "no upcoming exam"};
  const [event] = reminderEvents([exam], exam.date);
  if (!event) return {sent: false, reason: "exam has no sections"};
  const message = renderMessage({...event, subjectName: exam.subject_name}, baseUrl);
  const res = await sendMessage(chatId, `🧪 <i>تجربة من لوحة الإدارة — هكذا يوصل التذكير للطلبة مساء اليوم السابق.</i>\n\n${message.text}`, {parseMode: "HTML"});
  return res.ok ? {sent: true, exam: exam.title} : {sent: false, reason: res.error?.description || "telegram error"};
}
