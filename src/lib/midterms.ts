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

export const FINAL_SCHEDULE_ID = "final-2026-2027-semester-1";
export const FINAL_PATH = "/exams?tab=finals";

// University-wide exam timetables published by the owner. Each one gets its own
// tab on /exams, a home card, calendar events and its original PDF.
export type UniversitySchedule = {
  id: string;
  type: "Midterm" | "Final";
  tab: "midterms" | "finals";
  path: string;
  title: string;
  short: string;       // "امتحانات المد"
  single: string;      // "امتحان المد"
  originalPath: string;
  holidays: readonly {date: string; label: string}[];
  duration?: string;
  rules: readonly string[];
};

export const EXAM_SCHEDULES: readonly UniversitySchedule[] = [
  {
    id: MIDTERM_SCHEDULE_ID, type: "Midterm", tab: "midterms", path: MIDTERM_PATH,
    title: MIDTERM_TITLE, short: "امتحانات المد", single: "امتحان المد",
    originalPath: "/exams/midterm/original", holidays: [], rules: [],
  },
  {
    id: FINAL_SCHEDULE_ID, type: "Final", tab: "finals", path: FINAL_PATH,
    title: "جدول الامتحانات النهائية – الفصل الأول (الدور الأول)", short: "الامتحانات النهائية", single: "الامتحان النهائي",
    originalPath: "/exams/final/original", holidays: [], duration: "مدة الامتحان ٣ ساعات",
    // Instructions printed under the department's official timetable.
    rules: [
      "يبدأ الامتحان الساعة ١٠:٣٠ صباحاً ومدته ثلاث ساعات.",
      "اطّلع على قوائم توزيع الطلبة على القاعات قبل بدء الامتحان.",
      "لا يُسمح بأداء الامتحان بدون الهوية الجامعية.",
      "يُعدّ الطالب راسباً لهذا العام في حال ثبوت الغش أو محاولة الغش.",
      "الاستفسارات أثناء الامتحان توجَّه إلى رئيس القاعة حصراً.",
      "يُمنع إدخال أي ملفات خاصة بالمادة، والموبايل والأجهزة الإلكترونية إلى القاعة.",
      "إذا صادف يوم امتحان عطلة رسمية يتأجل الامتحان إلى موعد يُبلَّغ لاحقاً.",
      "يؤدي الطالب امتحان التحميل مع المرحلة المحمّل منها وحسب توقيتات الجدول.",
    ],
  },
];

export function scheduleOf(exam: Pick<Exam, "type" | "scheduleId">): UniversitySchedule | undefined {
  return EXAM_SCHEDULES.find(schedule => exam.type === schedule.type && exam.scheduleId === schedule.id);
}

export function isScheduledExam(exam: Exam): boolean {
  return Boolean(scheduleOf(exam));
}

export function getScheduleExams(exams: readonly Exam[], section: Section, schedule: UniversitySchedule): Exam[] {
  return exams.filter(exam => scheduleOf(exam) === schedule && exam.sections.includes(section))
    .sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime));
}

// The nearest upcoming exam across every published timetable, with its schedule.
export function getClosestScheduledExam(exams: readonly Exam[], section: Section, today = baghdadToday()): {exam: Exam; schedule: UniversitySchedule} | undefined {
  let best: {exam: Exam; schedule: UniversitySchedule} | undefined;
  for (const schedule of EXAM_SCHEDULES) {
    const exam = getClosestMidterm(getScheduleExams(exams, section, schedule), today);
    if (exam && (!best || exam.date.localeCompare(best.exam.date) < 0)) best = {exam, schedule};
  }
  return best;
}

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

const dayNumber = new Intl.DateTimeFormat("ar-IQ", {timeZone: baghdad, day: "numeric"});
const monthName = new Intl.DateTimeFormat("ar-IQ", {timeZone: baghdad, month: "long"});

// Pieces of a date for the timetable's date tile: "الثلاثاء", "٥", "كانون الثاني".
export function examDayParts(date: string): {weekday: string; day: string; month: string} {
  const localNoon = new Date(`${date}T12:00:00+03:00`);
  return {weekday: examDay.format(localNoon), day: dayNumber.format(localNoon), month: monthName.format(localNoon)};
}

// Whole calendar days strictly between two exam dates.
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to + "T00:00:00Z") - Date.parse(from + "T00:00:00Z")) / 86_400_000) - 1;
}

export function restLabel(days: number): string {
  return days === 1 ? "استراحة يوم" : days === 2 ? "استراحة يومين" : days <= 10 ? `استراحة ${days} أيام` : `استراحة ${days} يوم`;
}

export function formatMidtermTime(time: string): string {
  return time ? examTime.format(new Date(`2026-01-01T${time}:00+03:00`)) : "غير محدد";
}

export function midtermSubjectLabel(exam: Exam, subjectName?: string): string {
  if (exam.type === "Midterm" && exam.subjectId === "numerical-analysis" && subjectName === "التحليلات الهندسية والعددية") {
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
