"use client";

// Lecture files a student explicitly saved for reading without internet.
// The file itself lives in the Cache Storage bucket below (the service worker
// serves it from there only when the network fails); a small index in
// localStorage lists what was saved, for the "saved lectures" page.

export const SAVED_LECTURES_CACHE = "dj3-saved-lectures";
const INDEX_KEY = "dijlah-stage3-saved-lectures";

export type SavedLecture = {id: string; title: string; subjectId: string; url: string; bytes: number; savedAt: string};

export const offlineSavingSupported = () => typeof window !== "undefined" && "caches" in window && "serviceWorker" in navigator;

export function listSavedLectures(): SavedLecture[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(INDEX_KEY) || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch { return []; }
}

function writeIndex(items: SavedLecture[]) {
  try { localStorage.setItem(INDEX_KEY, JSON.stringify(items)); } catch { /* storage unavailable */ }
  window.dispatchEvent(new Event("dj3-saved-lectures"));
}

export async function isLectureSaved(url: string): Promise<boolean> {
  if (!offlineSavingSupported()) return false;
  const cache = await caches.open(SAVED_LECTURES_CACHE);
  return Boolean(await cache.match(url));
}

export async function saveLecture(lecture: Omit<SavedLecture, "bytes" | "savedAt">): Promise<SavedLecture> {
  const response = await fetch(lecture.url, {mode: "cors", cache: "no-store"});
  if (!response.ok) throw new Error("download-failed-" + response.status);
  const blob = await response.blob();
  const cache = await caches.open(SAVED_LECTURES_CACHE);
  await cache.put(lecture.url, new Response(blob, {headers: {"Content-Type": response.headers.get("Content-Type") || "application/pdf"}}));
  const saved: SavedLecture = {...lecture, bytes: blob.size, savedAt: new Date().toISOString()};
  writeIndex([saved, ...listSavedLectures().filter(item => item.id !== lecture.id)]);
  return saved;
}

export async function removeSavedLecture(id: string): Promise<void> {
  const items = listSavedLectures();
  const item = items.find(entry => entry.id === id);
  if (item && offlineSavingSupported()) await (await caches.open(SAVED_LECTURES_CACHE)).delete(item.url);
  writeIndex(items.filter(entry => entry.id !== id));
}

export const formatBytes = (bytes: number) => bytes >= 1_048_576 ? `${(bytes / 1_048_576).toFixed(1)} ميگابايت` : `${Math.max(1, Math.round(bytes / 1024))} كيلوبايت`;
