import assert from "node:assert/strict";
import test from "node:test";
import { legendLines } from "../src/plotLegend.ts";

const width = (s) => Array.from(s).length;
test("PNG captions keep identifiers at readable size and wrap long device names", () => {
  assert.deepEqual(legendLines("04   D2", 14, width), ["04   D2"]);
  const name = "04   片号12-🔬-0123456789-abcdefghijk";
  const rows = legendLines(name, 14, width);
  assert.equal(rows.join(""), name);
  assert.ok(rows.every((s) => width(s) <= 14));
  const huge = legendLines("12   " + "d".repeat(100000), 18, width);
  assert.equal(huge.length, 3);
  assert.match(huge[2], /…$/);
  assert.ok(huge.every((s) => width(s) <= 18));
});
