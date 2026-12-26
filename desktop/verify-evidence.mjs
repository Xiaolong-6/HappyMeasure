// The package job consumes only the two simulator jobs from this workflow.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { runtimeLabel } from "../packaging/windows/version.mjs";

const root = new URL("test-results/screenshots/", import.meta.url);
const files = readdirSync(root);
const read = (file) => readFileSync(new URL(file, root), "utf8");
const { version, runs } = JSON.parse(read("timing.json"));
assert.equal(
  version,
  runtimeLabel(JSON.parse(read("../../package.json")).version),
);
assert.deepEqual(
  runs.map(({ kind, seconds }) => [kind, seconds]),
  [
    ["visible", 90],
    ["hidden", 90],
    ["stall", 10],
  ],
);
for (const { acquired, react, csv } of runs) {
  assert.ok(acquired > 0 && acquired === react && react === csv);
}
assert.ok(!files.includes("Failure.png"));
assert.ok(
  files.filter((file) => file.endsWith(".png")).length >= 24,
  "Missing screenshots from a simulator suite",
);
for (const file of [
  "First-Launch.png",
  "First-connection.png",
  "Front-Panel.png",
  "Time-Fast.png",
  "Instrument-Setup.png",
])
  assert.ok(files.includes(file), `Missing ${file}`);
console.log("Verified simulator evidence", version, files.length, "files");

if (process.argv.includes("--readme")) {
  const { copyFileSync, mkdirSync } = await import("node:fs");
  const dest = new URL("../readme/", root);
  mkdirSync(dest, { recursive: true });
  for (const [scene, image] of [
    ["Instrument-Setup", "hardware"],
    ["Cursor", "sweep-result"],
    ["Front-Panel", "front-panel-popup"],
  ]) {
    copyFileSync(
      new URL(scene + ".png", root),
      new URL("happymeasure-" + image + ".png", dest),
    );
  }
}
