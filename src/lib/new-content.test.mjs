import assert from "node:assert/strict";
import test from "node:test";
import {isNewSince, newSince} from "./new-content.ts";

const at = iso => Date.parse(iso);

test("new content: nothing is new on a first visit", () => {
  assert.equal(newSince(null, at("2026-11-29T18:00:00Z")), null);
  assert.equal(isNewSince(null, "2026-11-29T10:00:00Z"), false);
});

test("new content: items after the previous visit are new, older ones are not", () => {
  const since = newSince(at("2026-11-14T00:00:00Z"), at("2026-11-29T18:00:00Z"));
  assert.equal(isNewSince(since, "2026-11-16T09:00:00Z"), true);
  assert.equal(isNewSince(since, "2026-11-11T09:00:00Z"), false);
  assert.equal(isNewSince(since, ""), false);
  assert.equal(isNewSince(since, "not a date"), false);
});

test("new content: after a long break only the last three weeks count", () => {
  const since = newSince(at("2026-09-01T00:00:00Z"), at("2026-11-29T00:00:00Z"));
  assert.equal(isNewSince(since, "2026-11-01T00:00:00Z"), false);
  assert.equal(isNewSince(since, "2026-11-20T00:00:00Z"), true);
  assert.equal(newSince(at("2027-01-01T00:00:00Z"), at("2026-11-29T00:00:00Z")), null, "a clock in the future is ignored");
});
