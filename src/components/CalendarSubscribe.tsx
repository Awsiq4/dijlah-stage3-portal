"use client";

import {useState} from "react";
import {CalendarPlus, ChevronDown, Download} from "lucide-react";
import type {Section} from "@/lib/types";

// Subscribe once and the phone's calendar keeps itself up to date: weekly
// lectures plus midterms and finals with reminders. webcal:// opens the subscription on
// iPhone/Mac; Google Calendar takes the same feed through its "add by URL" link.
export default function CalendarSubscribe({section}: {section: Section}) {
  const [open, setOpen] = useState(false);
  const path = `/api/public/calendar?section=${section}`;
  const host = typeof window === "undefined" ? "dj3.top" : window.location.host;
  const webcal = `webcal://${host}${path}`;
  const google = `https://calendar.google.com/calendar/render?cid=${encodeURIComponent(webcal)}`;

  return <div className="calendar-subscribe">
    <button type="button" className="action-button secondary" aria-expanded={open} onClick={() => setOpen(value => !value)}>
      <CalendarPlus size={16} aria-hidden="true"/> أضف للتقويم <ChevronDown size={15} aria-hidden="true"/>
    </button>
    {open && <div className="calendar-subscribe-menu" role="group" aria-label="طرق إضافة الجدول للتقويم">
      <p className="subtle small">محاضرات شعبة {section} الأسبوعية وامتحانات المد والنهائي، وتتحدث تلقائياً إذا تغيّر أي موعد.</p>
      <a className="action-button" href={webcal}><CalendarPlus size={16} aria-hidden="true"/> اشتراك (آيفون وماك)</a>
      <a className="action-button secondary" href={google} target="_blank" rel="noopener noreferrer">اشتراك عبر Google Calendar (أندرويد)</a>
      <a className="action-button secondary" href={path} download={`dj3-${section}.ics`}><Download size={16} aria-hidden="true"/> تنزيل الملف مرة وحدة</a>
    </div>}
  </div>;
}
