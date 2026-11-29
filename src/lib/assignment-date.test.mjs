import {test} from "node:test";
import assert from "node:assert/strict";
import {validAssignmentDay,baghdadToday,assignmentDayAllowed,assignmentDisplayDay} from "./assignment-date.ts";

test("assignment deadline accepts calendar day only, never a clock time",()=>{
  for(const valid of ["2026-11-12","2028-02-29","2099-12-31"])
    assert.equal(validAssignmentDay(valid),true);
  for(const invalid of ["2026-11-12 18:00","2026-11-12T18:00:00+03:00",
      "12-11-2026","2026-02-30","2026-13-03","2026-2-3",""])
    assert.equal(validAssignmentDay(invalid),false);
});

test("today is valid in Baghdad and yesterday is rejected, regardless of hour",()=>{
  // Baghdad on Nov 12 while UTC is Nov 11.
  const utc=new Date("2026-11-11T22:30:00Z");
  assert.equal(baghdadToday(utc),"2026-11-12");
  assert.equal(assignmentDayAllowed("2026-11-12",utc),true);
  assert.equal(assignmentDayAllowed("2026-11-11",utc),false);
  assert.equal(assignmentDayAllowed("2026-11-13",utc),true);
});

test("legacy timestamps are shown only as dates without leaking old hours",()=>{
  assert.equal(assignmentDisplayDay("2026-11-20T18:00:00+03:00"),"2026-11-20");
  assert.equal(assignmentDisplayDay("2026-11-20"),"2026-11-20");
  assert.equal(assignmentDisplayDay(""),"غير محدد");
});

test("student week follows the Saturday boundary in Baghdad and the selected section", async () => {
  const {studentWeek} = await import("./student-week.ts");
  const now = new Date("2026-11-13T21:30:00Z");
  const result = studentWeek({
    assignments: [
      {id:"all", title:"واجب عام", dueAt:"2026-11-14T00:00:00+03:00", sections:["A","B","C","F"]},
      {id:"other", title:"واجب ب", dueAt:"2026-11-15", sections:["B"]},
      {id:"past-week", dueAt:"2026-11-13", sections:["A"]},
    ],
    exams: [
      {id:"quiz", type:"كوز يومي", date:"2026-11-15", startTime:"10:00", sections:["A"], status:"cancelled"},
      {id:"midterm", type:"Midterm", scheduleId:"midterm-2026-2027-semester-1", title:"ميكانيك الكم", date:"2026-11-16", startTime:"09:00", sections:["A","B","C","F"]},
      {id:"midterm-b", type:"Midterm", scheduleId:"midterm-2026-2027-semester-1", date:"2026-11-16", sections:["B"]},
    ],
    schedule: [{id:"moved", section:"A", day:0, status:"moved", start:"09:00"}],
  }, "A", now);
  assert.equal(result.today, "2026-11-14");
  assert.deepEqual([result.dates[0], result.dates.at(-1)], ["2026-11-14", "2026-11-20"]);
  assert.deepEqual(result.items.map(item => item.id), ["all", "moved", "quiz", "midterm"]);
  assert.equal(result.items[0].time, undefined);
  assert.equal(result.items[2].status, "cancelled");
  assert.equal(result.items[3].kind, "midterm");
  assert.equal(result.items[3].href, "/exams?tab=midterms#exam-midterm");
});

test("student week lists this week's upcoming midterms and drops ones already started", async () => {
  const {studentWeek} = await import("./student-week.ts");
  const midterm = (id, date, startTime) => ({id, type:"Midterm", scheduleId:"midterm-2026-2027-semester-1",
    title:id, date, startTime, sections:["A","B","C","F"], status:"confirmed"});
  // Sunday 29 Nov 2026, 12:00 Baghdad: the week runs Sat 28 Nov – Fri 4 Dec.
  const now = new Date("2026-11-29T09:00:00Z");
  const result = studentWeek({assignments: [], schedule: [], exams: [
    midterm("numerical", "2026-11-28", "09:00"),
    midterm("laser-safety-done", "2026-11-29", "09:00"),
    midterm("laser-safety-later", "2026-11-29", "13:00"),
    midterm("quantum", "2026-12-01", "09:00"),
    midterm("nonlinear", "2026-12-02", "09:00"),
    midterm("digital", "2026-12-05", "09:00"),
    {id:"other-exam", type:"Final", title:"نهائي", date:"2026-12-03", sections:["A"], status:"provisional"},
  ]}, "C", now);
  assert.deepEqual(result.items.map(item => item.id), ["laser-safety-later", "quantum", "nonlinear"]);
  assert.ok(result.items.every(item => item.kind === "midterm"));
});
