import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  updateNotes,
  checkNotes,
} from "../../packaging/windows/update-notes.mjs";
import { runtimeLabel } from "../../packaging/windows/version.mjs";

test("release and development headings supply a paragraph to the app", () => {
  for (const suffix of ["", " · development"]) {
    const source =
      "\uFEFF# HappyMeasure 1.2b37" +
      suffix +
      "\r\n\r\nText\r\n  with Ω.\r\n\r\n## Details";
    assert.equal(updateNotes(source, "1.2b37"), "Text with Ω.");
  }
});

test("reject stale versions, section headings and empty or oversized notes", () => {
  for (const body of ["", "  ", "## Changes\n\n- Data", "a".repeat(501)])
    assert.throws(() =>
      updateNotes("# HappyMeasure 1.2b37 · development\n\n" + body, "1.2b37"),
    );
  for (const value of [undefined, 7, "  ", "two\nlines"])
    assert.throws(() => checkNotes(value));
  assert.equal(checkNotes("🧪".repeat(500)).length, 1000);
  assert.throws(() => updateNotes("# HappyMeasure 1.2b370\n\nStale", "1.2b37"));
  assert.equal(updateNotes("", "1.2b37", " Explicit text. "), "Explicit text.");
});

test("current package has a version-matched update summary", () => {
  const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
  const label = runtimeLabel(JSON.parse(read("../package.json")).version);
  assert.ok(
    updateNotes(read("../../docs/RELEASE_NOTES_NEXT.md"), label).length,
  );
});
