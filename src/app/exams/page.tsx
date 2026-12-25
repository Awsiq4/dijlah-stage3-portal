"use client";

import Link from "next/link";
import {useSearchParams} from "next/navigation";
import {Suspense} from "react";
import {ChevronLeft, FileText} from "lucide-react";
import MidtermCountdown from "@/components/MidtermCountdown";
import CalendarSubscribe from "@/components/CalendarSubscribe";
import {Empty, PageHeading, Status} from "@/components/UI";
import {formatDate, getSubject, SECTIONS} from "@/lib/seed";
import {usePortal} from "@/lib/storage";
import {useDetailAnchor} from "@/lib/use-detail-anchor";
import {useBaghdadDay} from "@/lib/use-baghdad-day";
import {
  daysBetween,
  EXAM_SCHEDULES,
  examDayParts,
  formatMidtermDate,
  formatMidtermTime,
  getClosestMidterm,
  getScheduleExams,
  isScheduledExam,
  MIDTERM_ACADEMIC_YEAR,
  midtermSubjectLabel,
  restLabel,
  type UniversitySchedule,
} from "@/lib/midterms";
import type {Exam, PortalData, Section} from "@/lib/types";
import styles from "./exams.module.css";

const DAILY_QUIZ = "كوز يومي";

function ExamCards({exams, data}: {exams: Exam[]; data: PortalData}) {
  return <div className="stack">{exams.map(exam => (
    <article className="panel exam-card" key={exam.id} id={"exam-" + exam.id}>
      <div className="panel-heading">
        <div>
          <strong>{exam.title}</strong>
          <p className="subtle small">{getSubject(data, exam.subjectId)?.name} · {exam.type}</p>
        </div>
        <Status tone={exam.status === "confirmed" ? "success" : exam.status === "cancelled" ? "danger" : "warning"}>
          {exam.status === "confirmed" ? "مؤكد" : exam.status === "cancelled" ? "ملغى" : "غير نهائي"}
        </Status>
      </div>
      <div className="panel-body">
        <div className="kv"><span>التاريخ</span><strong>{formatDate(exam.date)}</strong></div>
        {exam.type !== DAILY_QUIZ && <div className="kv"><span>الوقت</span><strong>{exam.startTime || "غير محدد"}</strong></div>}
        <div className="kv"><span>القاعة</span><strong>{exam.room || "غير محددة"}</strong></div>
        {exam.topics && <p><strong>المواد الداخلة:</strong> {exam.topics}</p>}
        {exam.notes && <p>{exam.notes}</p>}
      </div>
    </article>
  ))}</div>;
}

type TimelineEntry =
  | {kind: "day"; date: string; exams: Exam[]}
  | {kind: "holiday"; date: string; label: string}
  | {kind: "rest"; date: string; days: number};

// Exam days in order, with official holidays in place and the rest days
// between two exam days, so students can see how the term is paced.
function timeline(exams: Exam[], holidays: UniversitySchedule["holidays"]): TimelineEntry[] {
  const days = new Map<string, Exam[]>();
  for (const exam of exams) days.set(exam.date, [...(days.get(exam.date) || []), exam]);
  const dated: TimelineEntry[] = [
    ...[...days].map(([date, list]) => ({kind: "day" as const, date, exams: list})),
    ...holidays.filter(holiday => exams.some(exam => exam.date < holiday.date) && exams.some(exam => exam.date > holiday.date))
      .map(holiday => ({kind: "holiday" as const, ...holiday})),
  ].sort((a, b) => a.date.localeCompare(b.date));
  const entries: TimelineEntry[] = [];
  let previous = "";
  for (const entry of dated) {
    // A holiday counts as a day off of its own, so the rest is counted after it.
    const gap = previous ? daysBetween(previous, entry.date) : 0;
    if (entry.kind === "day" && gap > 0) entries.push({kind: "rest", date: entry.date, days: gap});
    previous = entry.date;
    entries.push(entry);
  }
  return entries;
}

function DateTile({date, tone}: {date: string; tone?: "next" | "past" | "holiday"}) {
  const parts = examDayParts(date);
  return <time className={`${styles.tile} ${tone ? styles[tone] : ""}`} dateTime={date}>
    <span className={styles.tileWeekday}>{parts.weekday}</span>
    <strong className={styles.tileDay}>{parts.day}</strong>
    <span className={styles.tileMonth}>{parts.month}</span>
  </time>;
}

function ScheduleTable({schedule, exams, data, section}: {schedule: UniversitySchedule; exams: Exam[]; data: PortalData; section: Section}) {
  const today = useBaghdadDay();
  const closest = getClosestMidterm(exams, today);
  const firstTime = exams[0]?.startTime;
  const commonTime = firstTime && exams.every(exam => exam.startTime === firstTime) ? firstTime : "";
  const noTimes = exams.every(exam => !exam.startTime);
  const allSections = exams.length > 0 && exams.every(exam => SECTIONS.every(section => exam.sections.includes(section)));
  const first = exams[0]?.date, last = exams.at(-1)?.date;
  const span = first && last ? (first === last ? formatMidtermDate(first) : `${examDayParts(first).day} ${examDayParts(first).month} – ${examDayParts(last).day} ${examDayParts(last).month}`) : "";
  const remaining = exams.filter(exam => exam.date >= today && exam.status !== "cancelled").length;
  const titleId = `${schedule.tab}-schedule-title`;

  return <section className="panel" aria-labelledby={titleId} dir="rtl">
    <div className={styles.header}>
      <h2 id={titleId}>{schedule.title}</h2>
      <p className="subtle small">{MIDTERM_ACADEMIC_YEAR}</p>
      {exams.length > 0 && <ul className={styles.facts} aria-label="ملخص الجدول">
        <li><strong>{exams.length.toLocaleString("ar-IQ")}</strong> امتحانات</li>
        {span && <li>{span}</li>}
        <li>{commonTime ? formatMidtermTime(commonTime) : noTimes ? "الوقت يُعلن لاحقاً" : "أوقات مختلفة"}</li>
        {schedule.duration && <li>{schedule.duration}</li>}
        {allSections && <li>جميع الشعب</li>}
      </ul>}
      {exams.length > 0 && <p className={styles.progress}>{remaining ? `باقي ${remaining.toLocaleString("ar-IQ")} من ${exams.length.toLocaleString("ar-IQ")} امتحانات` : "خلصت امتحانات هذا الجدول 🎉"}</p>}
    </div>
    {exams.length ? <ol className={styles.timeline} aria-labelledby={titleId}>
      {timeline(exams, schedule.holidays).map(entry => {
        if (entry.kind === "rest") return <li className={styles.rest} key={"rest-" + entry.date} aria-hidden="true"><span>{restLabel(entry.days)}</span></li>;
        if (entry.kind === "holiday") return <li className={`${styles.day} ${styles.holidayDay}`} key={"holiday-" + entry.date}>
          <DateTile date={entry.date} tone="holiday"/>
          <div className={styles.holidayText}><strong>{entry.label}</strong><span className="small subtle">لا توجد امتحانات</span></div>
        </li>;
        const nearest = closest?.date === entry.date;
        const past = entry.date < today;
        return <li className={`${styles.day} ${nearest ? styles.nearest : ""} ${past ? styles.pastDay : ""}`} key={entry.date}>
          <DateTile date={entry.date} tone={nearest ? "next" : past ? "past" : undefined}/>
          <div className={styles.exams}>
            {nearest && <p className={styles.nextLabel}>أقرب امتحان <MidtermCountdown exam={entry.exams[0]}/></p>}
            {entry.exams.map(exam => {
              const subjectLabel = midtermSubjectLabel(exam, getSubject(data, exam.subjectId)?.name);
              return <Link className={styles.exam} href={`/subjects/${encodeURIComponent(exam.subjectId)}?tab=exams`} id={"exam-" + exam.id} key={exam.id}>
                <span className={styles.examMain}>
                  <strong>{subjectLabel}</strong>
                  <span className={styles.examMeta}>
                    {!commonTime && exam.startTime && <span>{formatMidtermTime(exam.startTime)}</span>}
                    {exam.room && <span>القاعة {exam.room}</span>}
                    {!allSections && <span>الشعب <bdi>{exam.sections.join(" · ")}</bdi></span>}
                  </span>
                </span>
                <span className={styles.examStatus}>
                  {past && exam.status !== "cancelled" && <Status tone="muted">منتهٍ</Status>}
                  {exam.status === "cancelled" && <Status tone="danger">ملغى</Status>}
                  {exam.status === "provisional" && <Status tone="warning">غير نهائي</Status>}
                  {exam.scheduleUpdatedAt && <Status>تم تحديث الموعد</Status>}
                  <ChevronLeft size={18} aria-hidden="true"/>
                </span>
              </Link>;
            })}
          </div>
        </li>;
      })}
    </ol> : <Empty title={`ماكو ${schedule.short} منشورة حالياً`} description={`راح تظهر مواعيد ${schedule.short} عند نشرها لشعبتك.`}/>}
    {exams.length > 0 && schedule.rules.length > 0 && <details className={styles.rules}>
      <summary>تعليمات الامتحان</summary>
      <ol>{schedule.rules.map(rule => <li key={rule}>{rule}</li>)}</ol>
    </details>}
    <div className={styles.footer}>
      <Link className="action-button secondary" href={schedule.originalPath}>
        <FileText size={16} aria-hidden="true"/> عرض الجدول الأصلي
      </Link>
      {exams.some(exam => exam.status !== "cancelled") && <CalendarSubscribe section={section}/>}
    </div>
  </section>;
}

function ExamsContent() {
  const {data, section} = usePortal();
  const tab = useSearchParams().get("tab");
  const active = EXAM_SCHEDULES.find(schedule => schedule.tab === tab);
  useDetailAnchor(data.exams, undefined, active?.tab || "quizzes");
  const otherExams = data.exams
    .filter(exam => exam.sections.includes(section) && !isScheduledExam(exam))
    .sort((a, b) => a.date.localeCompare(b.date));

  return <>
    <PageHeading title="الامتحانات والكويزات" description={`مواعيد وتفاصيل امتحانات الشعبة ${section}`}/>
    <nav className={`tabs ${styles.navigation}`} aria-label="أقسام الامتحانات">
      <Link className={`tab-link ${styles.tab}`} href="/exams" scroll={false} aria-current={!active ? "page" : undefined}>
        الكويزات
      </Link>
      {EXAM_SCHEDULES.map(schedule => <Link className={`tab-link ${styles.tab}`} href={schedule.path} key={schedule.id} scroll={false} aria-current={active === schedule ? "page" : undefined}>
        {schedule.short}
      </Link>)}
    </nav>
    {active
      ? <ScheduleTable data={data} exams={getScheduleExams(data.exams, section, active)} schedule={active} section={section}/>
      : otherExams.length
        ? <ExamCards exams={otherExams} data={data}/>
        : <Empty title="ماكو كوزات أو امتحانات منشورة حالياً" description="راح تظهر مواعيد الكوزات وجداول الامتحانات لشعبتك عند إعلانها."/>
    }
  </>;
}

export default function Exams() {
  return <Suspense fallback={<PageHeading title="الامتحانات والكويزات"/>}>
    <ExamsContent/>
  </Suspense>;
}
