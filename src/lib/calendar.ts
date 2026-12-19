import {EXAM_SCHEDULES, getScheduleExams, midtermSubjectLabel} from "./midterms.ts";
import type {PortalData, ScheduleSlot, Section} from "./types";

// iCalendar (RFC 5545) export of a section's first-semester midterms and finals, so students
// can add them to the calendar on their phone and get its reminders.

const escapeText = (value: string) => value.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const utcStamp = (ms: number) => new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

// Lines longer than 75 octets must be folded (RFC 5545 §3.1).
function fold(line: string): string {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const parts: string[] = [];
  let current = "";
  let size = 0;
  for (const char of line) {
    const charSize = new TextEncoder().encode(char).length;
    if (size + charSize > (parts.length ? 74 : 75)) {
      parts.push(current);
      current = "";
      size = 0;
    }
    current += char;
    size += charSize;
  }
  parts.push(current);
  return parts.join("\r\n ");
}

const DAY_MS = 86_400_000;
const WEEKDAY_NAMES = ["الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];

// The date (YYYY-MM-DD, Baghdad) of the given weekday in the current teaching
// week, which starts on Saturday like the printed timetable.
export function weekDateFor(weekday: number, now: Date): string {
  const local = new Date(now.getTime() + 3 * 3_600_000);
  const today = local.getUTCDay();
  const saturday = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) - ((today + 1) % 7) * DAY_MS;
  return new Date(saturday + ((weekday + 1) % 7) * DAY_MS).toISOString().slice(0, 10);
}

// Weekly lectures as recurring events. Each slot keeps a stable UID, so a
// subscribed calendar updates the series when the timetable changes.
function lectureEvents(slots: readonly ScheduleSlot[], subjectName: (id: string) => string, section: Section, now: Date, stamp: string, baseUrl: string): string[] {
  const lines: string[] = [];
  for (const slot of slots) {
    if (slot.section !== section || slot.status === "cancelled" || !/^\d\d:\d\d$/.test(slot.start) || !/^\d\d:\d\d$/.test(slot.end)) continue;
    const date = weekDateFor(slot.day, now);
    const start = Date.parse(`${date}T${slot.start}:00+03:00`);
    const end = Date.parse(`${date}T${slot.end}:00+03:00`);
    if (!Number.isFinite(start) || !(end > start)) continue;
    const subject = subjectName(slot.subjectId) || "محاضرة";
    const kind = slot.kind === "practical" ? "عملي" : "نظري";
    lines.push(
      "BEGIN:VEVENT",
      `UID:slot-${slot.id}-${section}@dj3.top`,
      `DTSTAMP:${stamp}`,
      `DTSTART:${utcStamp(start)}`,
      `DTEND:${utcStamp(end)}`,
      "RRULE:FREQ=WEEKLY",
      `SUMMARY:${escapeText(`${subject} (${kind})`)}`,
      `DESCRIPTION:${escapeText([`${WEEKDAY_NAMES[slot.day]} · الشعبة ${section}`, slot.teacher ? `التدريسي: ${slot.teacher}` : "", slot.note].filter(Boolean).join("\n"))}`,
      ...(slot.room ? [`LOCATION:${escapeText(slot.room)}`] : []),
      `URL:${baseUrl}/schedule?day=${slot.day}`,
      "END:VEVENT",
    );
  }
  return lines;
}

// Full section calendar for subscription (webcal): weekly lectures plus
// midterms with reminders. Calendar apps re-fetch it every few hours.
export function sectionCalendar(data: Pick<PortalData, "exams" | "subjects" | "schedule">, section: Section, now = new Date(), baseUrl = "https://dj3.top", include: {lectures: boolean} = {lectures: true}): string {
  const ics = midtermCalendar(data, section, now, baseUrl);
  const stamp = utcStamp(now.getTime());
  const name = (id: string) => data.subjects.find(subject => subject.id === id)?.name || "";
  const extra = [
    "REFRESH-INTERVAL;VALUE=DURATION:PT6H",
    "X-PUBLISHED-TTL:PT6H",
    ...(include.lectures ? lectureEvents(data.schedule, name, section, now, stamp, baseUrl) : []),
  ].map(fold).join("\r\n");
  return ics
    .replace(`X-WR-CALNAME:${escapeText(`امتحانات · الشعبة ${section}`)}`, fold(`X-WR-CALNAME:${escapeText(include.lectures ? `بوابة المرحلة الثالثة · الشعبة ${section}` : `امتحانات · الشعبة ${section}`)}`))
    .replace("END:VCALENDAR\r\n", extra + "\r\nEND:VCALENDAR\r\n");
}

export function midtermCalendar(data: Pick<PortalData, "exams" | "subjects">, section: Section, now = new Date(), baseUrl = "https://dj3.top"): string {
  const stamp = utcStamp(now.getTime());
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//dj3.top//Stage 3 Portal//AR",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeText(`امتحانات · الشعبة ${section}`)}`,
    "X-WR-TIMEZONE:Asia/Baghdad",
  ];
  for (const schedule of EXAM_SCHEDULES) for (const exam of getScheduleExams(data.exams, section, schedule)) {
    if (exam.status === "cancelled" || !/^\d{4}-\d{2}-\d{2}$/.test(exam.date)) continue;
    const timed = /^\d\d:\d\d$/.test(exam.startTime);
    const start = timed ? Date.parse(`${exam.date}T${exam.startTime}:00+03:00`) : Number.NaN;
    if (timed && !Number.isFinite(start)) continue;
    const subject = midtermSubjectLabel(exam, data.subjects.find(item => item.id === exam.subjectId)?.name);
    const details = [
      `${schedule.single} · الشعبة ${section}`,
      exam.room ? `القاعة: ${exam.room}` : "",
      exam.status === "provisional" ? "الموعد غير نهائي — تابع البوابة." : "",
      timed ? "الوقت المسجّل هو وقت بدء الامتحان." : "وقت البدء يُعلن لاحقاً — تابع البوابة.",
    ].filter(Boolean).join("\n");
    // Without a start time the exam is an all-day event on its date.
    const day = exam.date.replace(/-/g, "");
    const nextDay = new Date(Date.parse(exam.date + "T00:00:00Z") + DAY_MS).toISOString().slice(0, 10).replace(/-/g, "");
    lines.push(
      "BEGIN:VEVENT",
      `UID:${exam.id}-${section}@dj3.top`,
      `DTSTAMP:${stamp}`,
      ...(timed ? [`DTSTART:${utcStamp(start)}`, `DTEND:${utcStamp(start + 60 * 60 * 1000)}`] : [`DTSTART;VALUE=DATE:${day}`, `DTEND;VALUE=DATE:${nextDay}`]),
      `SUMMARY:${escapeText(`${schedule.single}: ${subject}`)}`,
      `DESCRIPTION:${escapeText(details)}`,
      ...(exam.room ? [`LOCATION:${escapeText(exam.room)}`] : []),
      `URL:${baseUrl}${schedule.path}#exam-${encodeURIComponent(exam.id)}`,
      // 21:00 Baghdad the evening before, and one hour before the start.
      "BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${escapeText(`باچر امتحان ${subject}`)}`,
      `TRIGGER;VALUE=DATE-TIME:${utcStamp(Date.parse(`${exam.date}T00:00:00+03:00`) - 3 * 60 * 60 * 1000)}`, "END:VALARM",
      ...(timed ? ["BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${escapeText(`امتحان ${subject} بعد ساعة`)}`, "TRIGGER:-PT1H", "END:VALARM"] : []),
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}
