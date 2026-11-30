"use client";

import {useEffect, useState} from "react";

// "New since your last visit" without accounts: the previous visit time is
// kept on this device. It is fixed for the whole browsing session, so badges do
// not vanish on reload; the next visit starts from this one.
const LAST_VISIT = "dijlah-stage3-last-visit";
const SESSION_SINCE = "dijlah-stage3-visit-since";
const MAX_AGE_MS = 21 * 86_400_000; // after a long break, only the last 3 weeks count as new

export function newSince(previousVisit: number | null, now: number): number | null {
  if (!previousVisit || !Number.isFinite(previousVisit) || previousVisit > now) return null; // first visit: nothing is "new"
  return Math.max(previousVisit, now - MAX_AGE_MS);
}

export function isNewSince(since: number | null, date: string | undefined): boolean {
  if (!since || !date) return false;
  const at = Date.parse(date);
  return Number.isFinite(at) && at > since;
}

export function useNewSince(): (date: string | undefined) => boolean {
  const [since, setSince] = useState<number | null>(null);
  useEffect(() => {
    try {
      const session = sessionStorage.getItem(SESSION_SINCE);
      if (session !== null) { setSince(session ? Number(session) : null); return; }
      const now = Date.now();
      const value = newSince(Number(localStorage.getItem(LAST_VISIT)) || null, now);
      sessionStorage.setItem(SESSION_SINCE, value ? String(value) : "");
      localStorage.setItem(LAST_VISIT, String(now));
      setSince(value);
    } catch { /* storage unavailable: no badges */ }
  }, []);
  return date => isNewSince(since, date);
}
