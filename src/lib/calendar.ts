import {getFirstSemesterMidterms, midtermSubjectLabel} from "./midterms.ts";
import type {PortalData, Section} from "./types";

// iCalendar (RFC 5545) export of a section's first-semester midterms, so students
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

export function midtermCalendar(data: Pick<PortalData, "exams" | "subjects">, section: Section, now = new Date(), baseUrl = "https://dj3.top"): string {
  const stamp = utcStamp(now.getTime());
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//dj3.top//Stage 3 Portal//AR",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeText(`امتحانات المد · الشعبة ${section}`)}`,
    "X-WR-TIMEZONE:Asia/Baghdad",
  ];
  for (const exam of getFirstSemesterMidterms(data.exams, section)) {
    if (exam.status === "cancelled" || !exam.startTime) continue;
    const start = Date.parse(`${exam.date}T${exam.startTime}:00+03:00`);
    if (!Number.isFinite(start)) continue;
    const subject = midtermSubjectLabel(exam, data.subjects.find(item => item.id === exam.subjectId)?.name);
    const details = [
      `امتحان المد · الشعبة ${section}`,
      exam.room ? `القاعة: ${exam.room}` : "",
      exam.status === "provisional" ? "الموعد غير نهائي — تابع البوابة." : "",
      "الوقت المسجّل هو وقت بدء الامتحان.",
    ].filter(Boolean).join("\n");
    lines.push(
      "BEGIN:VEVENT",
      `UID:${exam.id}-${section}@dj3.top`,
      `DTSTAMP:${stamp}`,
      `DTSTART:${utcStamp(start)}`,
      `DTEND:${utcStamp(start + 60 * 60 * 1000)}`,
      `SUMMARY:${escapeText(`امتحان المد: ${subject}`)}`,
      `DESCRIPTION:${escapeText(details)}`,
      ...(exam.room ? [`LOCATION:${escapeText(exam.room)}`] : []),
      `URL:${baseUrl}/exams?tab=midterms#exam-${encodeURIComponent(exam.id)}`,
      // 21:00 Baghdad the evening before, and one hour before the start.
      "BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${escapeText(`باچر امتحان ${subject}`)}`,
      `TRIGGER;VALUE=DATE-TIME:${utcStamp(Date.parse(`${exam.date}T00:00:00+03:00`) - 3 * 60 * 60 * 1000)}`, "END:VALARM",
      "BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${escapeText(`امتحان ${subject} بعد ساعة`)}`, "TRIGGER:-PT1H", "END:VALARM",
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}
