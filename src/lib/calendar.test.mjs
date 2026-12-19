import assert from "node:assert/strict";
import test from "node:test";
import {midtermCalendar} from "./calendar.ts";

const midterm = (id, subjectId, date, extra = {}) => ({id, subjectId, title: id, date, startTime: "12:30", room: "",
  status: "confirmed", type: "Midterm", scheduleId: "midterm-2026-2027-semester-1", sections: ["A", "B", "C", "F"], ...extra});

test("exports a section's midterms as an RFC 5545 calendar in Baghdad time", () => {
  const ics = midtermCalendar({
    subjects: [{id: "numerical-analysis", name: "التحليلات الهندسية والعددية"}, {id: "quantum", name: "ميكانيك الكم"}],
    exams: [
      midterm("m-quantum", "quantum", "2026-12-01", {room: "قاعة 3, الطابق 2"}),
      midterm("m-num", "numerical-analysis", "2026-11-28"),
      midterm("m-cancel", "quantum", "2026-12-03", {status: "cancelled"}),
      midterm("m-b-only", "quantum", "2026-12-04", {sections: ["B"]}),
      {...midterm("quiz", "quantum", "2026-12-02"), type: "كوز يومي"},
    ],
  }, "A", new Date("2026-11-29T18:00:00Z"));
  const lines = ics.split("\r\n");
  assert.equal(lines[0], "BEGIN:VCALENDAR");
  assert.equal(lines.at(-2), "END:VCALENDAR");
  assert.ok(ics.endsWith("\r\n"));
  assert.equal(ics.match(/BEGIN:VEVENT/g).length, 2);
  const unfolded = ics.replace(/\r\n /g, "");
  // 12:30 Baghdad = 09:30 UTC; first event is the earlier date.
  assert.match(unfolded, /UID:m-num-A@dj3\.top[\s\S]*DTSTART:20261128T093000Z\r\nDTEND:20261128T103000Z/);
  assert.match(unfolded, /SUMMARY:امتحان المد: التحليلات العددية/);
  assert.match(unfolded, /LOCATION:قاعة 3\\, الطابق 2/);
  // Evening reminder at 21:00 Baghdad (18:00 UTC) the day before.
  assert.match(unfolded, /TRIGGER;VALUE=DATE-TIME:20261130T180000Z/);
  for (const line of lines) assert.ok(new TextEncoder().encode(line).length <= 75, line);
});

test("subscription calendar adds weekly lectures as recurring events", async () => {
  const {sectionCalendar, weekDateFor} = await import("./calendar.ts");
  const now = new Date("2026-11-30T05:00:00Z"); // Monday 08:00 Baghdad; week starts Sat 28 Nov
  assert.equal(weekDateFor(6, now), "2026-11-28");
  assert.equal(weekDateFor(0, now), "2026-11-29");
  assert.equal(weekDateFor(5, now), "2026-12-04");
  const slot = (id, day, start, end, extra = {}) => ({id, section: "A", day, start, end, subjectId: "quantum", teacher: "د. زهراء", room: "B606", kind: "theory", status: "normal", note: "", ...extra});
  const ics = sectionCalendar({
    subjects: [{id: "quantum", name: "ميكانيك الكم"}],
    exams: [],
    schedule: [slot("s1", 2, "11:30", "13:55"), slot("s2", 3, "09:00", "10:35", {status: "cancelled"}), slot("s3", 2, "09:00", "10:35", {section: "B"})],
  }, "A", now);
  const unfolded = ics.replace(/\r\n /g, "");
  assert.equal(unfolded.match(/BEGIN:VEVENT/g).length, 1);
  assert.match(unfolded, /UID:slot-s1-A@dj3\.top\r\n[\s\S]*DTSTART:20261201T083000Z\r\nDTEND:20261201T105500Z\r\nRRULE:FREQ=WEEKLY\r\nSUMMARY:ميكانيك الكم \(نظري\)/);
  assert.match(unfolded, /X-WR-CALNAME:بوابة المرحلة الثالثة · الشعبة A/);
  assert.match(unfolded, /REFRESH-INTERVAL;VALUE=DURATION:PT6H/);
  for (const line of ics.split("\r\n")) assert.ok(new TextEncoder().encode(line).length <= 75, line);
  const onlyExams = sectionCalendar({subjects: [], exams: [], schedule: [slot("s1", 2, "11:30", "13:55")]}, "A", now, "https://dj3.top", {lectures: false});
  assert.doesNotMatch(onlyExams, /BEGIN:VEVENT/);
});

test("final exams without an announced time become all-day events with an evening reminder", () => {
  const ics = midtermCalendar({
    subjects: [{id: "numerical-analysis", name: "التحليلات الهندسية والعددية"}],
    exams: [midterm("f-num", "numerical-analysis", "2027-01-05", {type: "Final", scheduleId: "final-2026-2027-semester-1", startTime: ""})],
  }, "A", new Date("2026-12-19T10:00:00Z"));
  const unfolded = ics.replace(/\r\n /g, "");
  assert.equal(unfolded.match(/BEGIN:VEVENT/g).length, 1);
  assert.match(unfolded, /DTSTART;VALUE=DATE:20270105\r\nDTEND;VALUE=DATE:20270106/);
  assert.match(unfolded, /SUMMARY:الامتحان النهائي: التحليلات الهندسية والعددية/);
  assert.match(unfolded, /URL:https:\/\/dj3\.top\/exams\?tab=finals#exam-f-num/);
  assert.match(unfolded, /TRIGGER;VALUE=DATE-TIME:20270104T180000Z/);
  assert.doesNotMatch(unfolded, /TRIGGER:-PT1H/);
  for (const line of ics.split("\r\n")) assert.ok(new TextEncoder().encode(line).length <= 75, line);
});
