// Shared keyboards for the student side of the bot, so every screen uses the
// same layout: section choice as a 2×2 grid, preferences with their current
// state, and one navigation row at the bottom.

export const SECTIONS = ["A", "B", "C", "F"] as const;

export const PREF_LABELS: Record<string, string> = {
  lectures: "المحاضرات", exams: "الامتحانات والكوزات", announcements: "التبليغات",
  schedule: "تغييرات الجدول", assignments: "الواجبات",
  digest: "جدول اليوم كل صباح (7:00)", weekly: "ملخص الأسبوع الجاي (الخميس)",
};
// Opt-in preferences are off until the student turns them on; the rest default to on.
export const OPT_IN = new Set(["digest", "weekly"]);
export const prefOn = (prefs: Record<string, boolean>, key: string) => OPT_IN.has(key) ? prefs[key] === true : prefs[key] !== false;

export function sectionKeyboard(extraRows: unknown[][] = []) {
  return {inline_keyboard: [
    SECTIONS.slice(0, 2).map(s => ({text: `شعبة ${s}`, callback_data: `sec:${s}`})),
    SECTIONS.slice(2).map(s => ({text: `شعبة ${s}`, callback_data: `sec:${s}`})),
    ...extraRows,
  ]};
}

// Toggles show their state (✅ on / ⬜ off); the styler colours "on" green.
export function prefsKeyboard(prefs: Record<string, boolean>, withAccountRows = false) {
  return {inline_keyboard: [
    ...Object.entries(PREF_LABELS).map(([k, label]) => [{text: `${prefOn(prefs, k) ? "✅" : "⬜"} ${label}`, callback_data: `pref:${k}`}]),
    ...(withAccountRows ? [
      [{text: "🔄 تغيير الشعبة", callback_data: "stu:sec"}, {text: "🚫 إيقاف الإشعارات", callback_data: "stu:stop"}],
    ] : []),
    [{text: "🏠 الرئيسية", callback_data: "nav:home"}],
  ]};
}
