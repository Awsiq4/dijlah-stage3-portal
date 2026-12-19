import assert from "node:assert/strict";
import test from "node:test";
import {baghdadToday} from "./assignment-date.ts";
import {
  formatMidtermDate, formatMidtermTime, getClosestMidterm, getFirstSemesterMidterms, MIDTERM_SCHEDULE_ID,
} from "./midterms.ts";

function midterm(id, date, startTime = "12:30", status = "confirmed") {
  return {id, date, startTime, status, type: "Midterm", scheduleId: MIDTERM_SCHEDULE_ID, sections: ["A", "B", "C", "F"]};
}

test("selects this term's midterms for every section in local date and time order", () => {
  const first = midterm("first", "2026-11-28");
  const later = midterm("later", "2026-12-08");
  const earlierSameDay = midterm("earlier", "2026-11-28", "10:30");
  const exams = [later, first, {...first, type: "كوز يومي"}, earlierSameDay, {...first, scheduleId: undefined}];
  for (const section of ["A", "B", "C", "F"]) {
    assert.deepEqual(getFirstSemesterMidterms(exams, section), [earlierSameDay, first, later]);
  }
});

test("keeps today's exam through Baghdad midnight and skips canceled exams", () => {
  const first = midterm("first", "2026-11-28");
  const canceled = midterm("canceled", "2026-11-29", "12:30", "cancelled");
  const last = midterm("last", "2026-12-08");
  const exams = [first, canceled, last];
  const closestAt = utc => getClosestMidterm(exams, baghdadToday(new Date(utc)))?.id;
  assert.equal(closestAt("2026-11-27T20:59:59Z"), "first");
  assert.equal(closestAt("2026-11-28T20:59:59Z"), "first");
  assert.equal(closestAt("2026-11-28T21:00:00Z"), "last");
  assert.equal(closestAt("2026-12-08T20:59:59Z"), "last");
  assert.equal(closestAt("2026-12-08T21:00:00Z"), undefined);
});

test("displays the Baghdad exam date and time in Iraqi Arabic", () => {
  assert.equal(formatMidtermDate("2026-11-28"), "السبت ٢٨ تشرين الثاني");
  assert.equal(formatMidtermTime("12:30"), "١٢:٣٠ ظهرًا");
});

test("counts down to the next midterm in Baghdad time", async () => {
  const {midtermCountdown} = await import("./midterms.ts");
  const exam = {date: "2026-12-01", startTime: "12:30"};
  const at = utc => midtermCountdown(exam, new Date(utc));
  assert.equal(at("2026-11-29T18:00:00Z"), "بعد يومين");      // Sun 21:00 Baghdad
  assert.equal(at("2026-11-29T21:30:00Z"), "باچر");           // Mon 00:30 Baghdad
  assert.equal(at("2026-11-26T09:00:00Z"), "بعد 5 أيام");
  assert.equal(at("2026-12-01T04:30:00Z"), "اليوم · بعد 5 ساعات"); // 07:30 Baghdad
  assert.equal(at("2026-12-01T07:30:00Z"), "اليوم · بعد ساعتين");
  assert.equal(at("2026-12-01T09:00:00Z"), "بعد أقل من ساعة");
  assert.equal(at("2026-12-01T09:30:00Z"), "بدأ الامتحان");
  assert.equal(midtermCountdown({date: "2026-12-20", startTime: "12:30"}, new Date("2026-11-29T18:00:00Z")), "بعد 21 يوم");
});

test("final exams get their own tab and share the closest-exam logic with midterms", async () => {
  const {EXAM_SCHEDULES, FINAL_SCHEDULE_ID, getClosestScheduledExam, getScheduleExams, isScheduledExam, midtermSubjectLabel, scheduleOf} = await import("./midterms.ts");
  const finals = EXAM_SCHEDULES.find(schedule => schedule.tab === "finals");
  const final = (id, date) => ({id, date, startTime: "", status: "confirmed", type: "Final", scheduleId: FINAL_SCHEDULE_ID, sections: ["A", "B", "C", "F"], subjectId: "numerical-analysis"});
  const exams = [midterm("m1", "2026-12-08"), final("f2", "2027-01-10"), final("f1", "2027-01-05"), {...final("x", "2027-01-06"), scheduleId: undefined}];
  assert.equal(scheduleOf(exams[1]), finals);
  assert.equal(isScheduledExam(exams[3]), false);
  assert.deepEqual(getScheduleExams(exams, "B", finals).map(exam => exam.id), ["f1", "f2"]);
  assert.equal(getClosestScheduledExam(exams, "A", "2026-12-01")?.exam.id, "m1");
  assert.equal(getClosestScheduledExam(exams, "A", "2026-12-19")?.schedule, finals);
  assert.equal(getClosestScheduledExam(exams, "A", "2026-12-19")?.exam.id, "f1");
  assert.equal(getClosestScheduledExam(exams, "A", "2027-01-11"), undefined);
  // Finals keep the full subject name; only the midterm timetable used the short one.
  assert.equal(midtermSubjectLabel(exams[1], "التحليلات الهندسية والعددية"), "التحليلات الهندسية والعددية");
  assert.equal(midtermSubjectLabel({...midterm("m", "2026-11-28"), subjectId: "numerical-analysis"}, "التحليلات الهندسية والعددية"), "التحليلات العددية");
});
