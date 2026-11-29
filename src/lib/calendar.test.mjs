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
