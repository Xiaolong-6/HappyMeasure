import test from "node:test";
import assert from "node:assert/strict";
import {
  defaults,
  parse,
  sourceLabel,
  readLabel,
  rangeLabel,
  atLimit,
  storageState,
  outputLabel,
} from "../src/model.ts";
import { Samples } from "../src/samples.ts";
import { intervals, gapText } from "../src/intervals.ts";

test("the recent interval window does not erase the longest gap", () => {
  const p = new Samples();
  p.append([[0, 0, 0]]);
  assert.equal(intervals(p), undefined);
  p.append([[1, 0, 5]]);
  assert.deepEqual(intervals(p), { longest: 5, recent: [5], peak: 5 });
  p.append(Array.from({ length: 121 }, (_, i) => [1, 0, i + 6]));
  const before = intervals(p);
  assert.deepEqual(before, { longest: 5, recent: Array(120).fill(1), peak: 1 });
  assert.deepEqual(intervals(p), before);
  p.append([[1, 0, 134]]);
  assert.equal(intervals(p).longest, 8);
  assert.equal(intervals(p).recent.at(-1), 8);
  assert.equal(gapText(undefined), "—");
  assert.equal(gapText(0.003), "3.00 ms");
  assert.equal(gapText(0.000002), "2.00 µs");
  assert.equal(gapText(5), "5.000 s");
});
const step = { ...defaults, debug: false };
const run = { config: step, points: [[0.1, 0.001, 0.5]], state: "completed" };
test("SI entries round-trip through the same decimal, invalid underflow cannot become zero", () => {
  for (const [value, unit, expected] of [
    ["5 µA", "A", 5e-6],
    ["700 mV", "V", 0.7],
    ["-7e2 mV", "V", -0.7],
    ["2.5e-1 nA", "A", 2.5e-10],
    ["0", "A", 0],
  ])
    assert.equal(parse(value, unit), expected);
  for (const wrong of ["1e-325", "1e-320 pA", "1e309", "2V"])
    assert.ok(!Number.isFinite(parse(wrong, "A")));
});
test("measurement-only paths are labeled as settings, including Custom", () => {
  const c = { ...step, sweep_kind: "TIME" };
  assert.equal(sourceLabel(step, run), "Source readback");
  assert.equal(sourceLabel(c, run), "Source readback");
  assert.equal(
    sourceLabel({ ...c, fast_acquisition: true }, run),
    "Source set",
  );
  assert.equal(
    sourceLabel({ ...c, custom_acquisition: true }, run),
    "Source set",
  );
  assert.equal(
    sourceLabel(
      { ...c, custom_acquisition: true, measurement_only_read: false },
      run,
    ),
    "Source readback",
  );
  assert.equal(sourceLabel(defaults, run), "Simulated source");
  assert.equal(readLabel(step, run), "Measured current");
  assert.equal(readLabel({ ...step, mode: "CURR" }, run), "Measured voltage");
  assert.equal(
    sourceLabel(c, { ...run, configIssue: "missing" }),
    "Recorded source",
  );
  assert.equal(outputLabel(true, false, false), "On · command");
  assert.equal(outputLabel(null, true, false), "Unknown");
  assert.equal(outputLabel(false, true, false), "Off · verified");
});
test("an old auto range cannot identify the live scale in Fast", () => {
  const cached = {
    autorange: true,
    actual_range_A: 1e-6,
    telemetry: false,
    provenance: "cached",
  };
  assert.deepEqual(rangeLabel(cached, step), [
    "Range",
    "Auto · value not reported",
  ]);
  assert.deepEqual(
    rangeLabel({ ...cached, autorange: false, provenance: "configured" }, step),
    ["Set range", "1 µA"],
  );
  assert.deepEqual(
    rangeLabel({ ...cached, telemetry: true, provenance: "telemetry" }, step),
    ["Range", "1 µA"],
  );
});
test("threshold observations and storage claims require evidence", () => {
  assert.ok(atLimit(run));
  assert.ok(!atLimit({ ...run, configIssue: "changed" }));
  assert.ok(!atLimit({ ...run, knownSettings: ["mode"] }));
  assert.ok(!atLimit({ ...run, points: [[1, 0.000999, 0]] }));
  for (const [changes, label] of [
    [{}, "In memory"],
    [{ loadedFrom: "CSV" }, "Imported"],
    [{ loadedFrom: "Backup" }, "Restored"],
    [{ backedUp: true }, "Backed up"],
    [{ backedUp: true, exported: true }, "Exported"],
    [{ backupError: "disk" }, "Save needed"],
    [{ recovering: true }, "Incomplete"],
    [{ points: [] }, "No data"],
  ])
    assert.equal(storageState({ ...run, ...changes }), label);
});
