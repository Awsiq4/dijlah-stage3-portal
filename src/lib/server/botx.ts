// Extended bot UX: role-aware home menus, student browsing, content management
// (إدارة منشوراتي), direct-PDF flow B, draft recovery. All mutations go through
// publish.ts services -> identical server-side authorization as the website.
import {q, qOne} from "./db.ts";
import {sendDocument, sendMessage, sendPhoto} from "./telegram.ts";
import {PORTAL_BASE_URL} from "./flags.ts";
import {assignmentDisplayDay,baghdadToday} from "../assignment-date.ts";
import {formatMidtermDate, midtermCountdown} from "../midterms.ts";
import type {AdminInfo} from "./rbac.ts";
import {isActive, canUseTelegramPublishing, SECTIONS} from "./rbac.ts";
import {
  listOwnContent, updateAnnouncementOwn, updateLectureMetaOwn, replaceLectureFileOwn,
  archiveContent, deleteOwnContent,
} from "./publish.ts";
import type {LinkedAdmin} from "./bot.ts";
import {isBotOwner} from "./registry.ts";
import {getLinkedAdmin, hasActiveFlow, adminMenu, resumeDraft, escapeHtml} from "./bot.ts";
import {prefsKeyboard, sectionKeyboard} from "./bot-keyboards.ts";
import {EXAM_KINDS, listPastQuestions, listOwnQuestions, getOwnPastQuestion, modifyPastQuestion, questionBankReady, validExamKind} from "./bot-question-bank.ts";

const backHome = {inline_keyboard: [[{text: "🏠 الرئيسية", callback_data: "nav:home"}]]};
// One navigation row for every screen: back (when there is a parent) and home.
const navRow = (back?: {label: string; data: string}) => back ? [{text: "🔙 " + back.label, callback_data: back.data}, {text: "🏠 الرئيسية", callback_data: "nav:home"}] : [{text: "🏠 الرئيسية", callback_data: "nav:home"}];
const portalButton = (path: string, label = "🌐 فتح في البوابة") => [{text: label, url: PORTAL_BASE_URL + path}];
const WEEKDAYS = ["الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
const baghdadWeekday = (offsetDays = 0) => new Date(Date.now() + 3 * 3_600_000 + offsetDays * 86_400_000).getUTCDay();

// Telegram file ids of documents already sent, so the same lecture is
// forwarded instantly next time instead of being fetched from storage again.
const sentFileIds = new Map<string, string>();

// Sends a stored lecture, summary or past-exam file as a Telegram document;
// if Telegram cannot fetch it (e.g. too large), offers the link instead.
async function sendStoredFile(chatId: number, file: {title: string; url: string; subject?: string | null; portalPath: string}): Promise<void> {
  const absolute = new URL(file.url, PORTAL_BASE_URL).toString();
  const caption = `📄 <b>${escapeHtml(file.title)}</b>${file.subject ? "\n📘 " + escapeHtml(file.subject) : ""}`;
  const markup = {inline_keyboard: [portalButton(file.portalPath), ...backHome.inline_keyboard]};
  const cached = sentFileIds.get(absolute);
  let result = await sendDocument(chatId, cached || absolute, {caption, parseMode: "HTML", replyMarkup: markup});
  if (!result.ok && cached) { sentFileIds.delete(absolute); result = await sendDocument(chatId, absolute, {caption, parseMode: "HTML", replyMarkup: markup}); }
  if (result.ok) {
    const id = result.result?.document?.file_id;
    if (id) sentFileIds.set(absolute, id);
    return;
  }
  await sendMessage(chatId, `${caption}\n\nالملف كبير على الإرسال المباشر، تگدر تفتحه من الرابط:`, {parseMode: "HTML", replyMarkup: {inline_keyboard: [[{text: "📎 فتح الملف", url: absolute}], ...markup.inline_keyboard]}});
}

// Times inside Arabic text are isolated left-to-right, so "09:00–10:35" is
// never shown reversed as "10:35–09:00".
const ltr = (value: string) => "\u2066" + value + "\u2069";

// One line per lecture slot: time, subject, kind, room and any change.
function slotLine(r: Record<string, unknown>): string {
  const status = r.status === "cancelled" ? " — ❌ ملغاة" : r.status === "moved" ? " — ⚠️ موعد منقول" : r.status === "extra" ? " — ➕ إضافية" : "";
  return `🕘 ${ltr(`${r.start}–${r.end}`)} · ${r.subject_id} (${r.kind === "practical" ? "عملي" : "نظري"})${r.room ? " · " + r.room : ""}${status}`;
}

// Welcome shown on the home menu: section, today's lectures and the next exam.
export async function studentGreeting(sec: string): Promise<string> {
  const today = baghdadToday();
  const [slots, exam] = await Promise.all([
    q<{n: number}>(`SELECT count(*)::int AS n FROM portal_schedule WHERE section=$1 AND day=$2 AND status <> 'cancelled'`, [sec, baghdadWeekday()]),
    qOne<{title: string; date: string; start_time: string; subject_name: string | null}>(`SELECT e.title, e.date, e.start_time, p.name AS subject_name
      FROM portal_exams e LEFT JOIN portal_subjects p ON p.id=e.subject_id
      WHERE e.archived_at IS NULL AND e.status <> 'cancelled' AND e.sections @> $1::jsonb AND e.date >= $2::text
      ORDER BY e.date, e.start_time LIMIT 1`, [JSON.stringify([sec]), today]),
  ]);
  const count = Number(slots[0]?.n || 0);
  const lines = [`🎓 <b>بوابة المرحلة الثالثة</b> · الشعبة ${escapeHtml(sec)}`, ""];
  lines.push(count ? `📅 اليوم (${WEEKDAYS[baghdadWeekday()]}): ${count === 1 ? "محاضرة وحدة" : count === 2 ? "محاضرتين" : count + " محاضرات"}` : `📅 اليوم (${WEEKDAYS[baghdadWeekday()]}): ماكو محاضرات`);
  if (exam) {
    const when = midtermCountdown({date: exam.date, startTime: exam.start_time}, new Date()) || formatMidtermDate(exam.date);
    lines.push(`📝 أقرب امتحان: ${escapeHtml(exam.subject_name || exam.title)} — ${escapeHtml(when)}`);
  }
  lines.push("", "اختر من القائمة، أو اكتب أي كلمة للبحث 🔍");
  return lines.join("\n");
}

// /start for everyone: the portal card with the right menu underneath.
// New students pick a section; stopped subscribers and publishers with an
// unfinished draft get the usual text screens (their choices come first).
export async function sendStartCard(chatId: number, userId: number): Promise<void> {
  const admin = await getLinkedAdmin(userId);
  const subscriber = await qOne<{section: string; status: string}>(`SELECT section, status FROM tg_subscribers WHERE chat_id=$1`, [chatId]);
  if (!admin && !isBotOwner(userId) && !subscriber?.section) { await sendWelcome(chatId); return; }
  if ((!admin && subscriber?.status !== "active") || (admin && await hasActiveFlow(chatId))) { await handleNavCallback(chatId, userId, "nav:home"); return; }
  const caption = subscriber?.section && !admin
    ? await studentGreeting(subscriber.section)
    : `🎓 <b>بوابة المرحلة الثالثة</b>${admin ? " · لوحة النشر" : ""}${subscriber?.section ? " · الشعبة " + escapeHtml(subscriber.section) : ""}\n\nاختر من القائمة:`;
  const menu = homeMenuFor(admin, true, userId);
  const photo = await sendPhoto(chatId, PORTAL_BASE_URL + "/images/og-image.jpg", caption, {parseMode: "HTML", replyMarkup: menu});
  if (!photo.ok) await sendMessage(chatId, caption, {parseMode: "HTML", replyMarkup: menu});
}

// First /start for a student without a section: the portal card plus the
// section buttons. Falls back to plain text if the photo cannot be sent.
export async function sendWelcome(chatId: number): Promise<void> {
  const caption = "👋 أهلًا بك في بوت <b>بوابة طلبة المرحلة الثالثة</b>\nهندسة الليزر والإلكترونيات البصرية · جامعة دجلة\n\n" +
    "📚 المحاضرات والملازم · 🗓 جدول شعبتك · 📝 الامتحانات\n🔔 تذكير قبل كل امتحان وإشعار بكل جديد\n\nاختر شعبتك حتى نبدي:";
  const keyboard = sectionKeyboard();
  const photo = await sendPhoto(chatId, PORTAL_BASE_URL + "/images/og-image.jpg", caption, {parseMode: "HTML", replyMarkup: keyboard});
  if (!photo.ok) await sendMessage(chatId, caption, {parseMode: "HTML", replyMarkup: keyboard});
}
const PER_PAGE = 5;

// ---------- home menus ----------
export function homeMenuFor(admin: AdminInfo | null, isSubscriber: boolean, telegramUserId?: number) {
  const ownerBtn = telegramUserId && isBotOwner(telegramUserId) ? [[{text: "👑 لوحة المالك", callback_data: "own:home"}]] : [];
  if (admin && canUseTelegramPublishing(admin)) {
    return {inline_keyboard: [
      [{text: "📢 نشر تبليغ", callback_data: "adm:quick"}, {text: "➕ إضافة محتوى", callback_data: "adm:new"}],
      [{text: admin.role === "super_admin" ? "🗂 إدارة المحتوى" : "🗂 منشوراتي", callback_data: "adm:my"}, {text: "👀 عرض الطالب", callback_data: "stu:home"}],
      admin.role === "super_admin"
        ? [{text: "📊 ملخص الإدارة", callback_data: "nav:owner"}, {text: "👤 حسابي", callback_data: "adm:me"}]
        : [{text: "👤 حسابي", callback_data: "adm:me"}],
      ...(admin.role === "super_admin" ? [[{text: "⚙️ لوحة الإدارة على الموقع", url: PORTAL_BASE_URL + "/admin"}]] : []),
      ...ownerBtn,
    ]};
  }
  return {inline_keyboard: [
    [{text: "🗓 جدولي", callback_data: "stu:sched"}, {text: "📝 امتحاناتي", callback_data: "stu:exams"}],
    [{text: "📚 المحاضرات", callback_data: "stu:lec"}, {text: "📂 ملخصات وأسئلة", callback_data: "stu:resources"}],
    [{text: "📢 التبليغات", callback_data: "stu:ann"}, {text: "🔍 بحث", callback_data: "stu:search"}],
    [{text: "⚙️ الإعدادات", callback_data: "stu:prefs"}, {text: "❓ مساعدة", callback_data: "stu:help"}],
    [{text: "📱 فتح البوابة كاملة", web_app: {url: PORTAL_BASE_URL}}],
    ...ownerBtn,
  ]};
}

async function subscriberSection(chatId: number): Promise<string> {
  const row = await qOne<{section: string}>(`SELECT section FROM tg_subscribers WHERE chat_id=$1`, [chatId]);
  return row?.section || "";
}

// ---------- student browsing ----------
export async function handleStudentCallback(chatId: number, userId: number, data: string): Promise<void> {
  const sec = await subscriberSection(chatId);
  if (!sec && !["stu:home", "stu:help", "stu:sec"].includes(data)) { await sendMessage(chatId, "اختر شعبتك أولًا:", {replyMarkup: sectionKeyboard()}); return; }
  if (data === "stu:home") {
    const admin = await getLinkedAdmin(userId);
    await sendMessage(chatId, sec ? await studentGreeting(sec) : "مرحبًا بك في بوابة المرحلة الثالثة 🌟\nاختر من القائمة:", {parseMode: "HTML", replyMarkup: homeMenuFor(null, true, userId)});
    return;
  }
  if (data === "stu:ann") {
    const rows = await q<Record<string, unknown>>(`SELECT id, title, section, published_at FROM portal_announcements WHERE archived_at IS NULL AND (scope='general' OR section='all' OR section=$1) ORDER BY published_at DESC LIMIT 8`, [sec]);
    const text = rows.length ? rows.map(r => `📢 ${r.title} — ${r.section === "all" ? "جميع الشعب" : "شعبة " + r.section}`).join("\n") : "لا توجد تبليغات حاليًا.";
    await sendMessage(chatId, `📢 التبليغات (شعبتك: ${sec}):\n\n${text}`, {replyMarkup: {inline_keyboard: [...rows.map(r => [{text: String(r.title).slice(0, 45), callback_data: "stu:read:" + r.id}]), portalButton("/announcements"), ...backHome.inline_keyboard]}});
    return;
  }
  if (data.startsWith("stu:read:")) {
    const row = await qOne<{title: string; body: string}>(`SELECT title, body FROM portal_announcements WHERE id=$1 AND archived_at IS NULL AND (scope='general' OR section='all' OR section=$2)`, [data.slice(9), sec]);
    await sendMessage(chatId, row ? `${escapeHtml(row.title)}\n\n${row.body}`.slice(0, 3900) : "التبليغ غير متاح لشعبتك.", {replyMarkup: backHome}); return;
  }
  if (data === "stu:lec") {
    const subs = await q<{id: string; name: string}>(`SELECT id, name FROM portal_subjects ORDER BY name`);
    await sendMessage(chatId, "📚 اختر المادة لعرض المحاضرات والملازم:", {replyMarkup: {inline_keyboard: [...subs.map(s => [{text: s.name, callback_data: "stu:lec:" + s.id}]), [{text: "🏠 القائمة الرئيسية", callback_data: "nav:home"}]]}});
    return;
  }
  if (data.startsWith("stu:lec:")) {
    const subj = data.slice(8);
    const all = await q<Record<string, unknown>>(`SELECT id, number, title, file_url, sections FROM portal_lectures WHERE archived_at IS NULL AND status='published' AND subject_id=$1 AND material_kind='lecture' ORDER BY number`, [subj]);
    const vis = all.filter(r => !Array.isArray(r.sections) || r.sections.includes(sec));
    const subject = await qOne<{name: string}>(`SELECT name FROM portal_subjects WHERE id=$1`, [subj]);
    const text = vis.length ? `اضغط على المحاضرة وراح توصلك كملف هنا 👇` : "لا توجد محاضرات منشورة لهذه المادة بعد.";
    await sendMessage(chatId, `📚 <b>${escapeHtml(subject?.name || "المادة")}</b> — ${vis.length} محاضرة\n\n${text}`, {parseMode: "HTML", replyMarkup: {inline_keyboard: [
      ...vis.slice(0, 20).map(r => [{text: `📄 ${r.number}. ${String(r.title).slice(0, 40)}`, callback_data: "stu:file:" + r.id}]),
      portalButton("/subjects/" + encodeURIComponent(subj)),
      navRow({label: "المواد", data: "stu:lec"})]}});
    return;
  }
  if (data === "stu:search") {
    await sendMessage(chatId, "🔍 اكتب اللي تدور عليه برسالة: اسم مادة، «محاضرة 3»، «امتحان المد»…\n\nوتگدر تبحث من أي محادثة بكتابة @" + (process.env.TELEGRAM_BOT_USERNAME || "البوت") + " وبعدها الكلمة.", {replyMarkup: backHome});
    return;
  }
  if (data.startsWith("stu:file:")) {
    const row = await qOne<{id: string; title: string; file_url: string; sections: unknown; subject_name: string | null}>(`SELECT l.id, l.title, l.file_url, l.sections, p.name AS subject_name
      FROM portal_lectures l LEFT JOIN portal_subjects p ON p.id=l.subject_id
      WHERE l.id=$1 AND l.archived_at IS NULL AND l.status='published'`, [data.slice("stu:file:".length)]);
    const sections = Array.isArray(row?.sections) ? row.sections as string[] : null;
    if (!row || !row.file_url || (sections && !sections.includes(sec))) { await sendMessage(chatId, "الملف غير متاح لشعبتك.", {replyMarkup: backHome}); return; }
    await sendStoredFile(chatId, {title: row.title, url: row.file_url, subject: row.subject_name, portalPath: "/lectures/" + encodeURIComponent(row.id)});
    return;
  }
  if (data.startsWith("stu:qf:")) {
    const row = await qOne<{id: string; title: string; file_url: string; subject_name: string | null}>(`SELECT q.id, q.title, q.file_url, p.name AS subject_name
      FROM portal_past_questions q LEFT JOIN portal_subjects p ON p.id=q.subject_id
      WHERE q.id=$1 AND q.archived_at IS NULL AND q.sections @> $2::jsonb`, [data.slice("stu:qf:".length), JSON.stringify([sec])]);
    if (!row?.file_url) { await sendMessage(chatId, "الملف غير متاح لشعبتك.", {replyMarkup: backHome}); return; }
    await sendStoredFile(chatId, {title: row.title, url: row.file_url, subject: row.subject_name, portalPath: "/questions/" + encodeURIComponent(row.id)});
    return;
  }
  if (data === "stu:resources") {
    await sendMessage(chatId, "📂 المصادر الدراسية — اختر القسم:", {replyMarkup: {inline_keyboard: [
      [{text: "📝 الملخصات والملفات المساعدة", callback_data: "stu:summaries"}],
      [{text: "📑 بنك أسئلة الامتحانات السابقة", callback_data: "stu:bank"}],
      ...backHome.inline_keyboard,
    ]}});
    return;
  }
  if (data === "stu:summaries" || data === "stu:bank") {
    const subs = await q<{id: string; name: string}>(`SELECT id, name FROM portal_subjects ORDER BY name`);
    await sendMessage(chatId, data === "stu:bank" ? "📑 اختر المادة لعرض الأسئلة السابقة:" : "📝 اختر المادة لعرض الملخصات:", {replyMarkup: {inline_keyboard: [
      ...subs.map(s => [{text: s.name, callback_data: (data === "stu:bank" ? "stu:bank:" : "stu:summaries:") + s.id}]), ...backHome.inline_keyboard,
    ]}});
    return;
  }
  if (data.startsWith("stu:summaries:")) {
    const subjectId = data.slice("stu:summaries:".length);
    const rows = await q<{id:string;title:string;file_url:string;sections:string[]}>(`SELECT id,title,file_url,sections FROM portal_lectures
      WHERE subject_id=$1 AND material_kind='summary' AND status='published' AND archived_at IS NULL ORDER BY created_at DESC LIMIT 50`, [subjectId]);
    const visible = rows.filter(row => Array.isArray(row.sections) && row.sections.includes(sec)).slice(0, 20);
    await sendMessage(chatId, visible.length ? "📝 ملخصات المادة — اختر الملف:" : "لا توجد ملخصات منشورة لشعبتك حالياً.", {replyMarkup: {inline_keyboard: [
      ...visible.map(row => [{text: "📄 " + row.title.slice(0, 38), callback_data: "stu:file:" + row.id}]), ...backHome.inline_keyboard,
    ]}});
    return;
  }
  if (data.startsWith("stu:bank:")) {
    const rest = data.slice("stu:bank:".length);
    const [subjectId, kind] = rest.split(":");
    const exists = await qOne<{id:string}>(`SELECT id FROM portal_subjects WHERE id=$1`, [subjectId]);
    if (!exists) { await sendMessage(chatId, "المادة غير موجودة.", {replyMarkup: backHome}); return; }
    if (!kind) {
      await sendMessage(chatId, "📑 بنك الأسئلة — حدد نوع الامتحان:", {replyMarkup: {inline_keyboard: [
        ...Object.entries(EXAM_KINDS).map(([k,label])=>[{text: label, callback_data: "stu:bank:" + subjectId + ":" + k}]),
        ...backHome.inline_keyboard,
      ]}});
      return;
    }
    if (!validExamKind(kind)) return;
    const rows = await listPastQuestions(subjectId, sec, kind);
    await sendMessage(chatId, rows.length ? `📑 أسئلة ${EXAM_KINDS[kind]} السابقة — اختر الملف:` : await questionBankReady()
      ? "لا توجد أسئلة منشورة من هذا النوع لشعبتك حالياً."
      : "⏳ بنك الأسئلة قيد الإعداد.", {replyMarkup: {inline_keyboard: [
      ...rows.map(item=>[{text: "📄 " + item.title.slice(0, 40), callback_data: "stu:qf:" + item.id}]),
      navRow({label: "أنواع الامتحانات", data: "stu:bank:" + subjectId}),
    ]}});
    return;
  }
  if (data === "stu:sched") {
    await sendMessage(chatId, "أي جدول تريد؟", {replyMarkup: {inline_keyboard: [[{text: "اليوم", callback_data: "stu:sched:today"}, {text: "غدًا", callback_data: "stu:sched:tomorrow"}], [{text: "الأسبوع كاملًا", callback_data: "stu:sched:week"}], ...backHome.inline_keyboard]}}); return;
  }
  if (data.startsWith("stu:sched:")) {
    const rows = await q<Record<string, unknown>>(`SELECT s.day, s.start, s."end", COALESCE(p.name,s.subject_id) AS subject_id, s.room, s.kind, s.status FROM portal_schedule s LEFT JOIN portal_subjects p ON p.id=s.subject_id WHERE s.section=$1 ORDER BY s.day, s.start`, [sec]);
    const DAYS: Record<string, string> = {"6": "السبت", "0": "الأحد", "1": "الاثنين", "2": "الثلاثاء", "3": "الأربعاء", "4": "الخميس", "5": "الجمعة"};
    const weekday = new Intl.DateTimeFormat("en-US", {timeZone:"Asia/Baghdad", weekday:"short"}).format(new Date());
    const today = ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"].indexOf(weekday);
    const visible = data.endsWith(":week") ? rows : rows.filter(r => Number(r.day) === (today + (data.endsWith(":tomorrow") ? 1 : 0)) % 7);
    // Week view: Saturday first, like the printed timetable; one block per day.
    const order = [6, 0, 1, 2, 3, 4, 5];
    const days = data.endsWith(":week") ? order.filter(d => visible.some(r => Number(r.day) === d)) : [...new Set(visible.map(r => Number(r.day)))];
    const label = data.endsWith(":week") ? "الأسبوع كاملًا" : data.endsWith(":tomorrow") ? "باچر" : "اليوم";
    const blocks = days.map(d => `<b>${DAYS[String(d)]}</b>\n${visible.filter(r => Number(r.day) === d).map(r => escapeHtml(slotLine(r))).join("\n")}`);
    const text = blocks.length ? blocks.join("\n\n") : (data.endsWith(":week") ? "لم يُنشر الجدول بعد." : "ماكو محاضرات 🎉");
    await sendMessage(chatId, `🗓 جدول شعبة ${escapeHtml(sec)} — ${label}\n\n${text}`, {parseMode: "HTML", replyMarkup: {inline_keyboard: [
      (["today", "tomorrow", "week"] as const).map(tab => ({text: (data.endsWith(":" + tab) ? "● " : "") + {today: "اليوم", tomorrow: "باچر", week: "الأسبوع"}[tab], callback_data: "stu:sched:" + tab})),
      portalButton("/schedule", "🌐 الجدول في البوابة"), ...backHome.inline_keyboard]}});
    return;
  }
  if (data === "stu:exams") {
    // Exam dates are YYYY-MM-DD TEXT, not PostgreSQL DATE. Compare with a
    // Baghdad calendar-day TEXT parameter to avoid text >= date SQL errors.
    const exams = await q<Record<string, unknown>>(`SELECT e.title, e.date, e.type, e.room, e.start_time, p.name AS subject_name FROM portal_exams e LEFT JOIN portal_subjects p ON p.id=e.subject_id
      WHERE e.archived_at IS NULL AND e.status <> 'cancelled'
      AND e.sections @> $1::jsonb AND e.date >= $2::text
      ORDER BY e.date, e.start_time LIMIT 8`, [JSON.stringify([sec]),baghdadToday()]);
    const asg = await q<Record<string, unknown>>(`SELECT title, due_at FROM portal_assignments
      WHERE archived_at IS NULL AND status = 'active'
      AND sections @> $1::jsonb AND LEFT(due_at,10) >= $2::text
      ORDER BY due_at LIMIT 8`, [JSON.stringify([sec]),baghdadToday()]);
    const text = [
      exams.length ? "📝 <b>الامتحانات</b>\n" + exams.map(e => {
        const countdown = midtermCountdown({date: String(e.date), startTime: String(e.start_time || "")}, new Date());
        const kind = e.type === "Midterm" ? "امتحان المد" : e.type === "Final" ? "امتحان نهائي" : String(e.type || "امتحان");
        return `• <b>${escapeHtml(String(e.subject_name || e.title))}</b> — ${escapeHtml(kind)}\n   ${escapeHtml(formatMidtermDate(String(e.date)))}${e.start_time ? " · " + e.start_time : ""}${e.room ? " · " + escapeHtml(String(e.room)) : ""}${countdown ? ` · <i>${escapeHtml(countdown)}</i>` : ""}`;
      }).join("\n") : "",
      asg.length ? "📄 <b>الواجبات</b>\n" + asg.map(a => `• ${escapeHtml(String(a.title))} — حتى ${assignmentDisplayDay(a.due_at)}`).join("\n") : "",
    ].filter(Boolean).join("\n\n") || "لا توجد امتحانات أو واجبات معلنة لشعبتك حاليًا.";
    await sendMessage(chatId, text, {parseMode: "HTML", replyMarkup: {inline_keyboard: [
      ...(exams.length ? [[{text: "📅 أضف الامتحانات للتقويم", url: `${PORTAL_BASE_URL}/api/public/calendar?section=${encodeURIComponent(sec)}`}]] : []),
      portalButton("/exams"), ...backHome.inline_keyboard]}});
    return;
  }
  if (data === "stu:prefs") {
    const row = await qOne<{prefs: Record<string, boolean>}>(`SELECT prefs FROM tg_subscribers WHERE chat_id=$1`, [chatId]);
    await sendMessage(chatId, `⚙️ <b>الإعدادات</b> · الشعبة ${escapeHtml(sec)}
اضغط على أي إشعار حتى تفعّله أو توقفه:`, {parseMode: "HTML", replyMarkup: prefsKeyboard(row?.prefs || {}, true)});
    return;
  }
  if (data === "stu:sec") { await sendMessage(chatId, "اختر شعبتك الدراسية:", {replyMarkup: sectionKeyboard([navRow()])}); return; }
  if (data === "stu:stop") { await q(`UPDATE tg_subscribers SET status='stopped', updated_at=now() WHERE chat_id=$1`, [chatId]); await sendMessage(chatId, "🚫 تم إيقاف الإشعارات. يمكنك العودة في أي وقت عبر /start.", {replyMarkup: homeMenuFor(await getLinkedAdmin(userId), false, userId)}); return; }
  if (data === "stu:help") {
    await sendMessage(chatId, "❓ كيف تستخدم البوت؟\n\n• تصفح المحتوى من القائمة الرئيسية.\n• اكتب أي كلمة (اسم مادة، «محاضرة 3»…) وراح أدورلك عليها.\n• /exams امتحاناتك الجاية، و«📱 فتح البوابة» يفتح الموقع داخل تليجرام.\n• تغيير الشعبة أو تفضيلات الإشعارات من «إعدادات الإشعارات».\n• لإيقاف الإشعارات: /stop أو من الإعدادات.\n\nللمسؤولين: استخدم «نشر جديد» من قائمة الناشر.", {replyMarkup: backHome});
    return;
  }
}

// ---------- manage own content ----------
export async function handleManageCallback(chatId: number, userId: number, data: string): Promise<void> {
  const admin = await getLinkedAdmin(userId);
  if (!admin || !isActive(admin)) { await sendMessage(chatId, "⚠️ حسابك غير مربوط أو معلّق.", {replyMarkup: backHome}); return; }
  if (data.startsWith("cw:")) {
    const {handleCourseworkCallback}=await import("./bot-coursework-manage.ts");
    await handleCourseworkCallback(chatId,userId,data);return;
  }

  if (data === "adm:my") {
    await sendMessage(chatId, "🗂 إدارة منشوراتي — اختر النوع:", {replyMarkup: {inline_keyboard: [
      [{text: "📢 تبليغاتي", callback_data: "page:my:announcements:0"}],
      [{text: "📚 محاضراتي وملخصاتي", callback_data: "page:my:lectures:0"}],
      [{text: "📋 الواجبات", callback_data: "cw:p:a:0"}],
      [{text: "📝 الكوزات اليومية", callback_data: "cw:p:q:0"}],
      [{text: "📑 أسئلة الامتحانات السابقة", callback_data: "page:my:questions:0"}],
      [{text: "🏠 القائمة الرئيسية", callback_data: "nav:home"}],
    ]}});
    return;
  }
  if (data.startsWith("page:my:questions:")) {
    const page = Math.max(0, Number(data.split(":")[3]) || 0);
    const rows = await listOwnQuestions(admin, page);
    await sendMessage(chatId, rows.length ? `📑 بنك الأسئلة — صفحة ${page + 1}:` : "لا توجد أسئلة سابقة أضفتها.", {replyMarkup: {inline_keyboard: [
      ...rows.map(item => [{text: EXAM_KINDS[item.exam_kind] + " · " + item.title.slice(0, 28), callback_data: "it:q:" + item.id}]),
      ...(rows.length === 12 ? [[{text:"➡️ التالي",callback_data:"page:my:questions:"+(page+1)}]] : []),
      ...(page ? [[{text:"⬅️ السابق",callback_data:"page:my:questions:"+(page-1)}]] : []),
      ...backHome.inline_keyboard,
    ]}});
    return;
  }
  if (data.startsWith("page:my:")) {
    const [, , type, pageStr] = data.split(":");
    const page = Number(pageStr) || 0;
    const {rows, total} = await listOwnContent(admin, type as "announcements" | "lectures", page, PER_PAGE);
    const kb: {text: string; callback_data: string}[][] = rows.map(r => [{text: `${type === "announcements" ? "📢" : "📚"} ${String(r.title).slice(0, 30)}${r.archived_at ? " (مؤرشف)" : ""}`, callback_data: `it:${type}:${r.id}`}]);
    const nav: {text: string; callback_data: string}[] = [];
    if (page > 0) nav.push({text: "⬅️ السابق", callback_data: `page:my:${type}:${page - 1}`});
    if ((page + 1) * PER_PAGE < total) nav.push({text: "➡️ التالي", callback_data: `page:my:${type}:${page + 1}`});
    nav.push({text: "🏠 القائمة الرئيسية", callback_data: "nav:home"});
    kb.push(nav);
    await sendMessage(chatId, rows.length ? `صفحة ${page + 1} — الإجمالي ${total}. اختر عنصرًا:` : "لا توجد منشورات بعد.", {replyMarkup: {inline_keyboard: kb}});
    return;
  }
  if (data.startsWith("it:q:")) {
    const id = data.slice("it:q:".length);
    const item = await getOwnPastQuestion(admin, id);
    if (!item) { await sendMessage(chatId, "العنصر غير متاح في هذه الصفحة.", {replyMarkup: backHome}); return; }
    await sendMessage(chatId, `📑 ${item.title}\n${EXAM_KINDS[item.exam_kind]} · ${item.subject_id}\n${item.archived_at ? "مؤرشف" : "منشور"}`, {replyMarkup: {inline_keyboard: [
      [{text: "📎 عرض الملف", url: item.file_url}],
      [{text: item.archived_at ? "♻️ استعادة" : "🗄 أرشفة", callback_data: "qmanage:" + (item.archived_at ? "restore" : "archive") + ":" + id}],
      [{text: "🗑 حذف نهائي", callback_data: "qmanage:confirm:" + id}],
      ...backHome.inline_keyboard,
    ]}});
    return;
  }
  if (data.startsWith("qmanage:")) {
    const [, action, id] = data.split(":");
    if (action === "confirm") {
      await sendMessage(chatId, "⚠️ الحذف نهائي ولا يمكن التراجع عنه. هل أنت متأكد؟", {replyMarkup: {inline_keyboard: [
        [{text: "🗑 نعم، حذف نهائي", callback_data: "qmanage:delete:" + id}],
        [{text: "❌ إلغاء", callback_data: "it:q:" + id}],
      ]}});
      return;
    }
    if (action !== "archive" && action !== "restore" && action !== "delete") return;
    const result = await modifyPastQuestion(admin, id, action);
    await sendMessage(chatId, result ? "✅ تم تحديث أسئلة الامتحان." : "⛔ تعذّر التنفيذ أو لا تملك الصلاحية.", {replyMarkup: backHome});
    return;
  }
  if (data.startsWith("it:arch:")) {
    const [, , type, id] = data.split(":");
    const row = (await listOwnContent(admin, type as "announcements" | "lectures", 0, 100)).rows.find(r => r.id === id);
    const r = await archiveContent(admin, type as "announcements" | "lectures", id, !row?.archived_at);
    await sendMessage(chatId, r.ok ? (row?.archived_at ? "♻️ تمت الاستعادة." : "🗄 تمت الأرشفة — اختفى من الموقع مؤقتًا." ) : `⛔ ${r.error}`, {replyMarkup: backHome});
    return;
  }
  if (data.startsWith("it:del:")) {
    const [, , type, id] = data.split(":");
    const row = (await listOwnContent(admin, type as "announcements" | "lectures", 0, 100)).rows.find(r => r.id === id);
    if (!row) { await sendMessage(chatId, "⚠️ العنصر غير موجود.", {replyMarkup: backHome}); return; }
    const aud = type === "lectures" ? "الجمهور: " + (Array.isArray(row.sections) && row.sections.length === 4 ? "جميع الشعب" : (row.sections as string[]).join(",")) : "الجمهور: شعبة " + row.section;
    await sendMessage(chatId, `🗑 حذف نهائي؟\n\n<b>${escapeHtml(row.title)}</b>\n${aud}\n\n⚠️ لا يمكن التراجع عن الحذف النهائي.`, {parseMode: "HTML", replyMarkup: {inline_keyboard: [
      [{text: "✅ نعم، احذف نهائيًا", callback_data: `it:delok:${type}:${id}`}],
      [{text: "🗄 أرشفة بدلًا من الحذف", callback_data: `it:arch:${type}:${id}`}],
      [{text: "❌ إلغاء", callback_data: `it:${type}:${id}`}],
    ]}});
    return;
  }
  if (data.startsWith("it:delok:")) {
    const [, , type, id] = data.split(":");
    const r = await deleteOwnContent(admin, type as "announcements" | "lectures", id);
    await sendMessage(chatId, r.ok ? "🗑 تم الحذف نهائيًا." : `⛔ ${r.error}`, {replyMarkup: {inline_keyboard: [[{text: "🗂 منشوراتي", callback_data: "adm:my"}], [{text: "🏠 القائمة الرئيسية", callback_data: "nav:home"}]]}});
    return;
  }
  if (data.startsWith("it:rep:")) {
    const [, , id] = data.split(":");
    await sendMessage(chatId, "📎 أرسل ملف PDF أو PPTX الجديد الآن — سيستبدل الملف الحالي مع بقاء نفس رابط المحاضرة.", {replyMarkup: backHome});
    // store pending replace in bot state
    const {setFlowState} = await import("./bot.ts");
    await setFlowState(chatId, "repfile", {id});
    return;
  }
  if (data.startsWith("it:edit:")) {
    const [, , type, id] = data.split(":");
    const {setFlowState} = await import("./bot.ts");
    await setFlowState(chatId, type === "announcements" ? "editann" : "editmeta", {id, step: "title"});
    await sendMessage(chatId, "✏️ العنوان الجديد (أرسل «تخطَّ» للإبقاء على الحالي):", {replyMarkup: backHome});
    return;
  }
  if (data.startsWith("it:")) {
    const [, type, id] = data.split(":");
    const {rows} = await listOwnContent(admin, type as "announcements" | "lectures", 0, 100);
    const row = rows.find(r => r.id === id);
    if (!row) { await sendMessage(chatId, "⚠️ هذا العنصر غير موجود أو ليس ملكك.", {replyMarkup: backHome}); return; }
    const aud = type === "lectures" ? (Array.isArray(row.sections) && row.sections.length === 4 ? "🌐 جميع الشعب" : "شعبة " + (row.sections as string[]).join(",")) : (row.section === "all" ? "🌐 جميع الشعب" : "شعبة " + row.section);
    const text = `${type === "announcements" ? "📢" : "📚"} <b>${escapeHtml(row.title)}</b>\nالجمهور: ${aud}${row.archived_at ? "\n🗄 الحالة: مؤرشف" : ""}${type === "lectures" ? `\n🔗 ${PORTAL_BASE_URL}/subjects/${row.subject_id}` : ""}`;
    const kb = {inline_keyboard: [
      [{text: "✏️ تعديل", callback_data: `it:edit:${type}:${id}`}],
      [{text: row.archived_at ? "♻️ استعادة" : "🗄 أرشفة", callback_data: `it:arch:${type}:${id}`}],
      ...(type === "lectures" ? [[{text: "📎 استبدال الملف", callback_data: `it:rep:${id}`}]] : []),
      [{text: "🗑 حذف نهائي", callback_data: `it:del:${type}:${id}`}],
      [{text: "🔙 رجوع", callback_data: `page:my:${type}:0`}],
    ]};
    await sendMessage(chatId, text, {parseMode: "HTML", replyMarkup: kb});
    return;
  }

}

// ---------- navigation + draft recovery + Flow B ----------
export async function handleNavCallback(chatId: number, userId: number, data: string, document?: {file_id: string; file_name?: string; mime_type?: string; file_size?: number}): Promise<void> {
  const admin = await getLinkedAdmin(userId);
  if (data === "nav:owner") {
    if (admin?.role !== "super_admin") return;
    const counts = await qOne<{admins: number; lectures: number; announcements: number; subscribers: number}>(`SELECT (SELECT count(*) FROM portal_admins) AS admins, (SELECT count(*) FROM portal_lectures) AS lectures, (SELECT count(*) FROM portal_announcements) AS announcements, (SELECT count(*) FROM tg_subscribers WHERE status='active') AS subscribers`);
    await sendMessage(chatId, `ملخص الإدارة\nالحسابات: ${counts?.admins}\nالملازم: ${counts?.lectures}\nالتبليغات: ${counts?.announcements}\nالمشتركون النشطون: ${counts?.subscribers}`, {replyMarkup: homeMenuFor(admin, true, userId)}); return;
  }
  if (data === "nav:home") {
    const subscriber = await qOne<{section: string; status: string}>(`SELECT section, status FROM tg_subscribers WHERE chat_id=$1`, [chatId]);
    if (!admin && !isBotOwner(userId) && (!subscriber || !subscriber.section)) { await sendMessage(chatId, "أهلًا بك! اختر شعبتك لتفعيل الإشعارات وعرض محتواها:", {replyMarkup: sectionKeyboard()}); return; }
    if (!admin && subscriber?.status !== "active") { await sendMessage(chatId, "إشعاراتك متوقفة. تقدر تتصفح أو تعيد تفعيلها:", {replyMarkup: {inline_keyboard: [[{text: "🔔 إعادة تفعيل الإشعارات", callback_data: "sec:" + subscriber?.section}], ...homeMenuFor(null, false).inline_keyboard]}}); return; }

    if (admin && (await hasActiveFlow(chatId))) {
      // draft recovery: resume or discard
      await sendMessage(chatId, "📝 لديك مسودة غير منتهية. ماذا تريد؟", {replyMarkup: {inline_keyboard: [
        [{text: "▶️ استئناف المسودة", callback_data: "flow:resume"}],
        [{text: "🗑 تجاهل المسودة", callback_data: "flow:discard"}],
      ]}});
      return;
    }
    const greeting = subscriber?.section && !admin ? await studentGreeting(subscriber.section) : `🏠 القائمة الرئيسية${subscriber ? " — شعبة " + subscriber.section : ""}:`;
    await sendMessage(chatId, greeting, {parseMode: "HTML", replyMarkup: homeMenuFor(admin, true, userId)});
    return;
  }
  if (data === "flow:discard") {
    const {setFlowState} = await import("./bot.ts");
    await setFlowState(chatId, "", {});
    await sendMessage(chatId, "🗑 تم تجاهل المسودة.", {replyMarkup: homeMenuFor(admin, true, userId)});
    return;
  }
  if (data === "flow:resume") {
    await resumeDraft(chatId, userId);
    return;
  }
  if (data === "adm:new") {
    await sendMessage(chatId, "➕ شنو تريد تنشر؟", {replyMarkup: {inline_keyboard: [
      [{text: "📚 محاضرة أو ملخص", callback_data: "adm:materials"}],
      [{text: "📋 واجب / واجب", callback_data: "adm:asg"}],
      [{text: "📝 كوز يومي", callback_data: "adm:exam"}],
      [{text: "📑 أسئلة امتحانات سابقة", callback_data: "adm:questions"}],
      [{text: "🏠 الرئيسية", callback_data: "nav:home"}],
    ]}});
    return;
  }
  if (data === "adm:materials") {
    await sendMessage(chatId,"📚 اختر نوع الملف:",{replyMarkup:{inline_keyboard:[
      [{text:"📘 محاضرة / ملزمة",callback_data:"adm:lec"}],
      [{text:"📄 ملخص / ملف مساعد",callback_data:"adm:summary"}],
      [{text:"🔙 رجوع",callback_data:"adm:new"}],
    ]}});
    return;
  }
  // Flow B: a PDF/PPTX sent directly (no active flow) -> offer to start a material draft
  if (document && admin && !(await hasActiveFlow(chatId))) {
    await sendMessage(chatId, `📎 استلمت ملفًا${document.file_name ? `: ${document.file_name}` : ""}.\nهل تريد إنشاء «محاضرة/ملزمة» جديدة بهذا الملف؟`, {replyMarkup: {inline_keyboard: [
      [{text: "✅ نعم، إنشاء مادة بهذا الملف", callback_data: "pdf:new"}],
      [{text: "❌ لا", callback_data: "flow:discard"}],
    ]}});
    const {setFlowState} = await import("./bot.ts");
    await setFlowState(chatId, "pendingpdf", {file_id: document.file_id, file_name: document.file_name, mime_type: document.mime_type, file_size: document.file_size});
    return;
  }
  if (data === "pdf:new") {
    const {setFlowState, getFlowState} = await import("./bot.ts");
    const st = await getFlowState(chatId);
    const doc = (st?.data || {}) as {file_id?: string; file_name?: string};
    if (!doc.file_id) { await sendMessage(chatId, "⚠️ انتهت صلاحية الملف — أرسله من جديد."); return; }
    // start lec flow with the file pre-attached
    await setFlowState(chatId, "lec", {step: "subject", draftId: `lec-tg-${chatId}-${Date.now()}`, pendingDoc: doc});
    const all = await q<{id: string; name: string}>(`SELECT id, name FROM portal_subjects ORDER BY name`);
    const subjects = admin?.role === "teacher" ? all.filter(x => admin.assigned_subjects?.includes(x.id)) : all;
    await sendMessage(chatId, "📚 اختر المادة:", {replyMarkup: {inline_keyboard: (subjects || []).map(x => [{text: x.name, callback_data: "lec:subj:" + x.id}])}});
    return;
  }
}
