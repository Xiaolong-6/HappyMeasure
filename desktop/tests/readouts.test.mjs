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
  stepEndpoint,
  programEnd,
} from "../src/model.ts";
import { exactQuantity } from "../src/comparison.ts";
import { Samples } from "../src/samples.ts";
import {
  intervals,
  gapText,
  recentSignal,
  recordedPauseEnds,
} from "../src/intervals.ts";

import { stepSpans } from "../src/programSteps.ts";

test("source steps never infer transitions from reduced programs", () => {
  assert.deepEqual(stepSpans([0, 2, 4, 3, 2], 5), [
    { start: 0, end: 2, step: 2 },
    { start: 2, end: 4, step: -1 },
  ]);
  assert.deepEqual(stepSpans([0, 2, 4], 500), []);
  assert.equal(stepSpans([0, 0.1, 0.2, 0.3], 4).length, 1);
  assert.deepEqual(stepSpans([1], 1), []);
});
test("Time signal uses 120 signed raw measurements, independent of plot settings", () => {
  const p = new Samples();
  assert.equal(recentSignal(p), undefined);
  p.append([[0, 99, 0]]);
  assert.deepEqual(recentSignal(p), { count: 1, mean: 99, sigma: 0, span: 0 });
  p.append(Array.from({ length: 120 }, (_, i) => [1, i % 2 ? 1 : -3, i + 1]));
  const result = recentSignal(p);
  assert.equal(result.count, 120);
  assert.ok(Math.abs(result.mean + 1) < 1e-14);
  assert.ok(Math.abs(result.sigma - 2) < 1e-14);
  assert.equal(result.span, 4);
});
test("the recent interval window does not erase the longest gap", () => {
  const p = new Samples();
  p.append([[0, 0, 0]]);
  assert.equal(intervals(p), undefined);
  p.append([[1, 0, 5]]);
  assert.deepEqual(intervals(p), {
    longest: 5,
    right: 1,
    recent: [5],
    peak: 5,
  });
  p.append(Array.from({ length: 121 }, (_, i) => [1, 0, i + 6]));
  const before = intervals(p);
  assert.deepEqual(before, {
    longest: 5,
    right: 1,
    recent: Array(120).fill(1),
    peak: 1,
  });
  assert.deepEqual(intervals(p), before);
  p.append([[1, 0, 134]]);
  assert.equal(intervals(p).longest, 8);
  assert.equal(intervals(p).right, 123);
  assert.equal(intervals(p).recent.at(-1), 8);
  assert.equal(gapText(undefined), "—");
  assert.equal(gapText(0.003), "3.00 ms");
  assert.equal(gapText(0.000002), "2.00 µs");
  assert.equal(gapText(5), "5.000 s");
});
test("locate the first tied longest gap and distinguish a recorded pause from an unexplained interval", () => {
  const points = new Samples();
  points.append([0, 1, 7, 13, 14].map((t) => [0, 0, t]));
  const { right } = intervals(points);
  assert.equal(right, 2);
  const events = [
    { start_s: 1, end_s: 7 },
    { start_s: 8, end_s: 8 },
    { start_s: 14, end_s: 18 },
  ];
  assert.deepEqual(
    [...recordedPauseEnds(points, events, "wall_clock")],
    [right],
  );
  assert.equal(recordedPauseEnds(points, events, "unknown"), undefined);
  points.append([[0, 0, 13]]);
  assert.equal(recordedPauseEnds(points, events, "wall_clock"), undefined);
});
const step = { ...defaults, debug: false };
const run = { config: step, points: [[0.1, 0.001, 0.5]], state: "completed" };
test("a return sweep checks the turning point instead of the final sample", () => {
  const plan = {
    min: 0,
    max: 0.9,
    last: 0,
    total: 7,
    values: [0, 0.3, 0.6, 0.9, 0.6, 0.3, 0],
  };
  const c = { ...step, start: 0, stop: 1, step: 0.3, hysteresis: true };
  assert.equal(stepEndpoint(c, plan), 0.9);
  assert.equal(programEnd(c, plan), "Turn 900 mV");
  assert.equal(programEnd({ ...c, stop: 0.9 }, plan), null);
  assert.equal(
    stepEndpoint({ ...c, start: 0.9, stop: 0 }, { ...plan, last: 0.9 }),
    0,
  );
});
test("SI entries round-trip through the same decimal, invalid underflow cannot become zero", () => {
  for (const [value, unit, expected] of [
    ["5 µA", "A", 5e-6],
    ["700 mV", "V", 0.7],
    ["-7e2 mV", "V", -0.7],
    ["2.5e-1 nA", "A", 2.5e-10],
    ["0", "A", 0],
    ["1 mA", "A", 0.001],
    ["25uA", "A", 25e-6],
    ["25µA", "A", 25e-6],
    ["25 μA", "A", 25e-6],
    ["−100mV", "V", -0.1],
    ["−1e−3 A", "A", -0.001],
    [" -1.5e+3 mV ", "V", -1.5],
    ["5.25 ms", "s", 0.00525],
    ["2.4e-4", "V", 2.4e-4],
    ["+.5 V", "V", 0.5],
    ["2 MA", "A", 2e6],
    ["1.", "", 1],
    ["12 fA", "A", 12e-15],
    ["1 aV", "V", 1e-18],
    ["1 daV", "V", 10],
    ["1e315 pA", "A", 1e303],
  ])
    assert.equal(parse(value, unit), expected);
  for (const wrong of [
    "1e-325",
    "1e-320 pA",
    "1e309",
    "2V",
    "",
    "-",
    "1 m",
    "1a",
    "20 mV",
    "1 m A",
    "1..0",
    "nan",
    "-inf",
    "1e320",
    "1e-322 mA",
    "0x10",
    "0,25",
    "1 A 2 A",
    "1 aaA",
    "1 xA",
  ])
    assert.ok(!Number.isFinite(parse(wrong, "A")), wrong);
  assert.ok(!Number.isFinite(parse("1 mA", "")));
});

test("SI editor text preserves exact draft values even at floating point limits", () => {
  for (const value of [
    0, 0.1, 0.12345678901234568, 0.3, -1.06e-11, 5e-324, 1.7e308,
  ])
    for (const unit of ["A", "V", "s", ""])
      assert.equal(parse(exactQuantity(value, unit), unit), value);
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
