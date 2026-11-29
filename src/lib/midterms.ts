import {baghdadToday} from "./assignment-date.ts";
import type {Exam, Section} from "./types";

export const MIDTERM_SCHEDULE_ID = "midterm-2026-2027-semester-1";
export const MIDTERM_TITLE = "جدول امتحانات المد – الفصل الأول";
export const MIDTERM_ACADEMIC_YEAR = "السنة الدراسية ٢٠٢٦–٢٠٢٧";
export const MIDTERM_PATH = "/exams?tab=midterms";

const baghdad = "Asia/Baghdad";
const examDay = new Intl.DateTimeFormat("ar-IQ", {timeZone: baghdad, weekday: "long"});
const examDate = new Intl.DateTimeFormat("ar-IQ", {timeZone: baghdad, day: "numeric", month: "long"});
const examTime = new Intl.DateTimeFormat("ar-IQ", {
  timeZone: baghdad, hour: "numeric", minute: "2-digit", hour12: true, dayPeriod: "long",
});

export function isFirstSemesterMidterm(exam: Exam): boolean {
  return exam.type === "Midterm" && exam.scheduleId === MIDTERM_SCHEDULE_ID;
}

export function getFirstSemesterMidterms(exams: readonly Exam[], section: Section): Exam[] {
  return exams.filter(exam => isFirstSemesterMidterm(exam) && exam.sections.includes(section))
    .sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime));
}

export function getClosestMidterm(schedule: readonly Exam[], today = baghdadToday()): Exam | undefined {
  return schedule.find(exam => exam.date >= today && exam.status !== "cancelled");
}

export function formatMidtermDate(date: string): string {
  const localNoon = new Date(`${date}T12:00:00+03:00`);
  return `${examDay.format(localNoon)} ${examDate.format(localNoon)}`;
}

export function formatMidtermTime(time: string): string {
  return time ? examTime.format(new Date(`2026-01-01T${time}:00+03:00`)) : "غير محدد";
}

export function midtermSubjectLabel(exam: Exam, subjectName?: string): string {
  if (exam.subjectId === "numerical-analysis" && subjectName === "التحليلات الهندسية والعددية") {
    return "التحليلات العددية";
  }
  return subjectName || exam.title || "مادة غير محددة";
}

const DAY_MS = 86_400_000;
const hoursLabel = (hours: number) => hours <= 1 ? "بعد ساعة" : hours === 2 ? "بعد ساعتين" : hours <= 10 ? `بعد ${hours} ساعات` : `بعد ${hours} ساعة`;
const daysLabel = (days: number) => days === 1 ? "باچر" : days === 2 ? "بعد يومين" : days <= 10 ? `بعد ${days} أيام` : `بعد ${days} يوم`;

// Short countdown for the home card, in Baghdad time: "بعد 3 ساعات", "باچر", "بعد يومين"…
export function midtermCountdown(exam: Pick<Exam, "date" | "startTime">, now: Date): string {
  const today = baghdadToday(now);
  const begins = exam.startTime ? Date.parse(`${exam.date}T${exam.startTime}:00+03:00`) : Number.NaN;
  if (exam.date === today) {
    if (!Number.isFinite(begins)) return "اليوم";
    const left = begins - now.getTime();
    if (left <= 0) return "بدأ الامتحان";
    if (left < 3_600_000) return "بعد أقل من ساعة";
    return "اليوم · " + hoursLabel(Math.round(left / 3_600_000));
  }
  const days = Math.round((Date.parse(exam.date + "T00:00:00Z") - Date.parse(today + "T00:00:00Z")) / DAY_MS);
  return days > 0 ? daysLabel(days) : "";
}
