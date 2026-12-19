import {formatMidtermDate, scheduleOf} from "./midterms.ts";

const examLabel = (type: string) => type === "Midterm" ? "امتحان المد" : type === "Final" ? "امتحان نهائي" : type;
import type {PortalData, Section} from "./types";

// Client-side search over the section's loaded content. Arabic text is
// normalised so spelling variants match: hamza forms of alef, ة/ه, ى/ي,
// diacritics and tatweel are folded, and Arabic-Indic digits become 0-9.

export type SearchKind = "subject" | "lecture" | "question" | "announcement" | "assignment" | "exam";
export type SearchResult = {kind: SearchKind; id: string; title: string; detail: string; href: string; score: number};

export const KIND_LABELS: Record<SearchKind, string> = {
  subject: "المواد", lecture: "المحاضرات والملخصات", question: "أسئلة السنوات السابقة",
  announcement: "التبليغات", assignment: "الواجبات", exam: "الامتحانات",
};

export function normalizeArabic(value: string): string {
  return value
    .normalize("NFKC")
    .replace(/[ً-ٰٟـ]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .replace(/[٠-٩]/g, digit => String(digit.charCodeAt(0) - 0x0660))
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function score(terms: string[], title: string, rest: string): number {
  const t = normalizeArabic(title);
  const r = normalizeArabic(rest);
  let total = 0;
  for (const term of terms) {
    if (t.startsWith(term)) total += 6;
    else if (t.includes(term)) total += 4;
    else if (r.includes(term)) total += 1;
    else return 0; // every word must match somewhere
  }
  return total;
}

export function searchPortal(data: PortalData, section: Section, query: string, limit = 40): SearchResult[] {
  const terms = normalizeArabic(query).split(" ").filter(term => term.length >= 2 || /\d/.test(term));
  if (!terms.length) return [];
  const subjectName = (id: string) => data.subjects.find(subject => subject.id === id)?.name || "";
  const results: SearchResult[] = [];
  const add = (kind: SearchKind, id: string, title: string, detail: string, rest: string, href: string) => {
    const value = score(terms, title, `${detail} ${rest}`);
    if (value) results.push({kind, id, title, detail, href, score: value});
  };

  for (const subject of data.subjects)
    add("subject", subject.id, subject.name, subject.teacher ? `التدريسي: ${subject.teacher}` : subject.englishName,
      `${subject.englishName} ${subject.description}`, `/subjects/${encodeURIComponent(subject.id)}`);
  for (const lecture of [...data.lectures, ...(data.summaries || [])])
    if (lecture.status === "published")
      add("lecture", lecture.id, lecture.title, subjectName(lecture.subjectId), `${lecture.description} ${lecture.fileName}`, `/lectures/${encodeURIComponent(lecture.id)}`);
  for (const question of data.questions || [])
    if (question.sections.includes(section))
      add("question", question.id, question.title, subjectName(question.subjectId), question.fileName, `/questions/${encodeURIComponent(question.id)}`);
  for (const announcement of data.announcements)
    if (announcement.scope === "general" || announcement.section === "all" || announcement.section === section)
      add("announcement", announcement.id, announcement.title, subjectName(announcement.subjectId), announcement.body, "/announcements");
  for (const assignment of data.assignments)
    if (assignment.sections.includes(section))
      add("assignment", assignment.id, assignment.title, subjectName(assignment.subjectId), assignment.instructions, `/assignments#assignment-${encodeURIComponent(assignment.id)}`);
  for (const exam of data.exams)
    if (exam.sections.includes(section))
      add("exam", exam.id, exam.title, `${examLabel(exam.type)} · ${formatMidtermDate(exam.date)}`, `${exam.type} ${exam.type === "Midterm" ? "مد ميد" : exam.type === "Final" ? "فاينل نهائي نهائية" : ""}`,
        `${scheduleOf(exam)?.path || (exam.type === "Midterm" ? "/exams?tab=midterms" : exam.type === "Final" ? "/exams?tab=finals" : "/exams")}#exam-${encodeURIComponent(exam.id)}`);

  return results.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title, "ar")).slice(0, limit);
}
