import {getPublicContent} from "./public.ts";
import {mapAuthoritativeContent, type PublicContentPayload} from "../public-map.ts";
import {KIND_LABELS, searchPortal, type SearchResult} from "../search.ts";
import {PORTAL_BASE_URL} from "./flags.ts";
import type {Section} from "../types.ts";

// Bot search: the same ranking and Arabic normalisation as the portal's
// /search page, over the same published content for the student's section.

const ICONS: Record<SearchResult["kind"], string> = {subject: "📘", lecture: "📄", question: "📑", announcement: "📢", assignment: "📝", exam: "🗓"};
const SECTIONS = ["A", "B", "C", "F"];

export async function botSearch(section: string, query: string, limit = 8): Promise<SearchResult[]> {
  if (!SECTIONS.includes(section)) return [];
  const {fromDatabase, content} = await getPublicContent("all", section as Section);
  if (!fromDatabase) return [];
  return searchPortal(mapAuthoritativeContent(content as PublicContentPayload), section as Section, query, limit);
}

// Callback that opens a result inside the bot (files are sent as documents).
export function resultCallback(result: SearchResult): string {
  switch (result.kind) {
    case "lecture": return "stu:file:" + result.id;
    case "question": return "stu:qf:" + result.id;
    case "subject": return "stu:lec:" + result.id;
    case "announcement": return "stu:read:" + result.id;
    default: return "stu:exams";
  }
}

export function searchReply(query: string, results: SearchResult[]): {text: string; keyboard: unknown[][]} {
  const shown = query.trim().slice(0, 60);
  if (!results.length) return {
    text: `🔍 ما لگيت شي عن «${shown}».\nجرّب اسم المادة، أو «محاضرة 3»، أو «امتحان».`,
    keyboard: [[{text: "🌐 البحث في البوابة", url: `${PORTAL_BASE_URL}/search?q=${encodeURIComponent(shown)}`}], [{text: "🏠 القائمة الرئيسية", callback_data: "nav:home"}]],
  };
  return {
    text: `🔍 نتائج «${shown}» (${results.length}):`,
    keyboard: [
      ...results.map(r => {
        const label = `${ICONS[r.kind]} ${r.title}${r.detail ? " · " + r.detail : ""}`;
        const callback = resultCallback(r);
        return [{text: label.slice(0, 60), callback_data: Buffer.byteLength(callback) <= 64 ? callback : "stu:exams"}];
      }),
      [{text: "🌐 كل النتائج في البوابة", url: `${PORTAL_BASE_URL}/search?q=${encodeURIComponent(shown)}`}],
      [{text: "🏠 القائمة الرئيسية", callback_data: "nav:home"}],
    ],
  };
}

const escapeHtml = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// Inline mode (@bot query in any chat): each result is a shareable card that
// links to the portal page.
export function inlineResults(results: SearchResult[]): unknown[] {
  return results.slice(0, 20).map((r, index) => {
    const url = new URL(r.href, PORTAL_BASE_URL).toString();
    return {
      type: "article",
      id: `${r.kind}:${r.id}`.slice(0, 60) || String(index),
      title: `${ICONS[r.kind]} ${r.title}`,
      description: [KIND_LABELS[r.kind], r.detail].filter(Boolean).join(" · "),
      input_message_content: {
        message_text: `${ICONS[r.kind]} <b>${escapeHtml(r.title)}</b>${r.detail ? "\n" + escapeHtml(r.detail) : ""}\n\n<i>بوابة طلبة المرحلة الثالثة</i>`,
        parse_mode: "HTML",
      },
      reply_markup: {inline_keyboard: [[{text: "🌐 فتح في البوابة", url}]]},
    };
  });
}
