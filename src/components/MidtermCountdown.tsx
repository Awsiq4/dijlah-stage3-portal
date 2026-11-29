"use client";

import {useEffect, useState} from "react";
import {Status} from "@/components/UI";
import {midtermCountdown} from "@/lib/midterms";
import type {Exam} from "@/lib/types";

// Live "بعد يومين" / "اليوم · بعد 3 ساعات" pill. Renders nothing until mounted,
// so the server HTML never carries a countdown computed at build time.
export default function MidtermCountdown({exam}: {exam: Pick<Exam, "date" | "startTime">}) {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  if (!now) return null;
  const label = midtermCountdown(exam, now);
  if (!label) return null;
  return <Status tone={label === "بدأ الامتحان" ? "muted" : "info"}>{label}</Status>;
}
