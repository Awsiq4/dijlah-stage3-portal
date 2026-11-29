import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync} from "node:fs";
import {normalizeArabic, searchPortal} from "./search.ts";
import {mapAuthoritativeContent} from "./public-map.ts";

const data = mapAuthoritativeContent(JSON.parse(readFileSync(new URL("../../tests/fixtures/public-content-A.json", import.meta.url), "utf8")).content);

test("search: Arabic spelling variants and digits are folded", () => {
  assert.equal(normalizeArabic("الإلكترونيات البصريّة"), normalizeArabic("الالكترونيات البصريه"));
  assert.equal(normalizeArabic("محاضرة ٣"), "محاضره 3");
  assert.equal(normalizeArabic("مستوى"), "مستوي");
});

test("search: finds subjects, lectures and midterms in the live content", () => {
  const quantum = searchPortal(data, "A", "ميكانيك الكم");
  assert.equal(quantum[0].kind, "subject");
  assert.ok(quantum.some(result => result.kind === "exam" && result.href.startsWith("/exams?tab=midterms#exam-")));
  assert.ok(searchPortal(data, "A", "الالكترونيات").some(result => result.kind === "subject"));
  assert.ok(searchPortal(data, "A", "محاضرة").some(result => result.kind === "lecture" && result.href.startsWith("/lectures/")));
  assert.ok(searchPortal(data, "A", "مد").some(result => result.kind === "exam"));
});

test("search: every word must match, and short or empty queries return nothing", () => {
  assert.deepEqual(searchPortal(data, "A", "ميكانيك zzzz"), []);
  assert.deepEqual(searchPortal(data, "A", "   "), []);
  assert.deepEqual(searchPortal(data, "A", "م"), []);
});
