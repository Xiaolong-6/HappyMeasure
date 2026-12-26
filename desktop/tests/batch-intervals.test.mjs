import test from "node:test";
import assert from "node:assert/strict";
import { Samples } from "../src/samples.ts";
import {
  matchInterval,
  selectedInterval,
  timeLabels,
  referenceWindow,
  intervalCsv,
} from "../src/intervalComparison.ts";
import { routineStop } from "../src/model.ts";

function trace(times, patch = {}) {
  const points = new Samples();
  points.append(times.map((t, i) => [0.5, 2 * t - 5, t]));
  return {
    id: "a",
    no: "01",
    name: "PD",
    config: {
      sweep_kind: "TIME",
      device_name: "Test",
      operator: "note",
      continuous_time: true,
    },
    state: "completed",
    mode: "VOLT",
    points,
    elapsedBasis: "wall_clock",
    visible: true,
    ...patch,
  };
}
const origin = trace([0, 1, 1.3, 2, 2.1, 3, 4]);
const window = referenceWindow(origin, { id: "a", a: 5, b: 1 });

test("reversed cursors define a closed elapsed window, preserving unequal sampling grids and original indices", async () => {
  assert.equal(window.start, 1);
  assert.equal(window.end, 3);
  const a = await matchInterval(origin, window);
  assert.equal(a.stats.count, 5);
  const target = trace([0, 0.3, 0.99, 1, 1.5, 2, 2.5, 3, 3.01], {
    id: "b",
    visible: false,
  });
  const r = await matchInterval(target, window);
  assert.equal(r.note, "");
  const {
    first,
    last,
    count,
    mean,
    min,
    max,
    span,
    drift,
    rate,
    sigma,
    duration,
  } = r.stats;
  assert.deepEqual(
    [first, last, count, mean, min, max, span, drift, rate, duration],
    [3, 7, 5, -1, -3, 1, 4, 2, 2, 2],
  );
  assert.equal(sigma, Math.sqrt(2));
  const inside = await matchInterval(trace([0, 1.1, 2.95, 4]), window);
  assert.equal(inside.stats.count, 2);
  assert.equal(inside.stats.duration, 2.95 - 1.1);
  assert.equal(inside.note, "");
  assert.equal(target.visible, false);
});

test("no extrapolation or ambiguous clocks, modes, recoveries and sweeps", async () => {
  for (const [t, reason] of [
    [trace([0, 0.99, 3.001]), "No samples in window"],
    [trace([0, 1, 1, 3]), "Repeated time"],
    [trace([0, 2, 1, 3]), "Time reversed"],
    [trace([0, 1, 3], { mode: "CURR" }), "Different source mode"],
    [trace([0, 1], { knownSettings: [] }), "Not a Time trace"],
    [trace([0, 1], { recovering: true }), "Incomplete trace"],
    [trace([0, 1], { state: "running" }), "Incomplete trace"],
    [trace([]), "No readings"],
  ]) {
    const row = await matchInterval(t, window);
    assert.equal(row.stats, undefined);
    assert.equal(row.note, reason);
    assert.throws(() => intervalCsv(window, [row]));
  }
  for (const [id, a, b] of [
    ["a", 1, 1],
    ["a", 0, 100],
    ["a", 0.5, 1],
    ["b", 1, 2],
    ["a", -1, 3],
  ])
    assert.equal(referenceWindow(origin, { id, a, b }), undefined);
  assert.equal(
    referenceWindow(trace([0, 1, 2, 1]), { id: "a", a: 0, b: 2 }),
    undefined,
  );
});

test("partial support, one reading, edge pauses, time provenance and run faults stay visible", async () => {
  const partial = await matchInterval(trace([0, 1.2, 2]), window);
  assert.equal(partial.note, "Partial window");
  assert.equal(partial.stats.count, 2);
  const one = await matchInterval(trace([0, 2, 4]), window);
  assert.equal(one.note, "Single reading");
  assert.equal(one.stats.rate, null);
  assert.equal(one.stats.drift, null);
  for (const [meta, pattern] of [
    [{ pauseEnds: new Set([2]) }, /Recorded pause/],
    [{ pauseEvents: [{ start_s: 0.91, end_s: 1.04 }] }, /Recorded pause/],
    [{ elapsedBasis: "unknown" }, /Check time basis/],
    [
      { state: "error", error: "interrupted", backupError: "failed" },
      /Run error.*Backup failed/,
    ],
    [{ warning: "overflow" }, /Check run/],
  ])
    assert.match(
      (await matchInterval(trace([0, 1.1, 2, 4], meta), window)).note,
      pattern,
    );
  const out = await matchInterval(
    trace([0, 1, 2, 3], {
      pauseEnds: new Set([1]),
      pauseEvents: [{ start_s: 0.2, end_s: 1 }],
    }),
    window,
  );
  assert.equal(out.note, "");
});

test("expected stops on continuous Time are distinguished from errors without modifying the record", async () => {
  const stopped = trace([0, 1, 2, 3], {
    state: "stopped",
    warning: "Acquisition stopped before completion.",
  });
  assert.equal(routineStop(stopped), true);
  assert.equal((await matchInterval(stopped, window)).note, "");
  for (const patch of [
    { error: "error" },
    { backupError: "disk full" },
    { warning: "other" },
    { knownSettings: ["sweep_kind"] },
    { config: { sweep_kind: "TIME", continuous_time: false } },
  ])
    assert.ok(!routineStop({ ...stopped, ...patch }));
  assert.match(
    intervalCsv(window, [await matchInterval(stopped, window)]),
    /Acquisition stopped before completion/,
  );
});

test("SI export records actual bounds, units, warnings, signed values, and escapes spreadsheet metadata", async () => {
  const t = trace([0, 1, 2, 3, 4], {
    mode: "CURR",
    name: ' =unsafe,"name"',
    warning: "@bad",
  });
  const w = referenceWindow(t, { id: t.id, a: 1, b: 3 });
  const csv = intervalCsv(w, [await matchInterval(t, w)]);
  assert.match(
    csv,
    /Window_start_s.*Source_unit.*First_sample.*Duration_s.*Drift_per_s/,
  );
  assert.ok(csv.includes('"\' =unsafe,""name"""'));
  assert.ok(csv.includes('"\'@bad"'));
  assert.ok(csv.includes('"A",0.5,0.5,"V",2,4,1,3,3,2,-1,'));
  assert.ok(csv.includes(',4,-3,1,2,1,"Check run"'));
  assert.equal(csv.split("\r\n").length, 3);
});

test("cancellation during large original sample scans never publishes a partial comparison", async () => {
  const t = trace(Array.from({ length: 100000 }, (_, i) => i / 25000));
  const controller = new AbortController();
  const work = matchInterval(t, window, controller.signal);
  controller.abort();
  assert.equal((await work).stats, undefined);
  const result = await matchInterval(t, window);
  assert.equal(result.stats.count, 50001);
  assert.equal(result.stats.rate, 25000);
});

test("late Fast endpoints remain distinguishable in the timing table", () => {
  assert.deepEqual(timeLabels(26302.679, 26302.687), [
    "26302.679 s",
    "26302.687 s",
  ]);
  const [a, b] = timeLabels(0.125, 0.12500000000001);
  assert.notEqual(a, b);
  assert.deepEqual(timeLabels(0.125, 0.25), ["125 ms", "250 ms"]);
});

test("backup polls preserve explicit exclusions and require rechecking a newly flagged interval", async () => {
  const ready = await matchInterval(origin, window);
  const pending = await matchInterval(
    { ...origin, backupPending: true },
    window,
  );
  const failed = await matchInterval(
    { ...origin, backupError: "disk full" },
    window,
  );
  assert.ok(selectedInterval(pending));
  assert.ok(!selectedInterval(ready, new Map()));
  const choices = new Map([[origin.id, pending.note]]);
  assert.ok(selectedInterval(ready, choices));
  assert.ok(!selectedInterval(failed, choices));
  choices.set(origin.id, failed.note);
  assert.ok(selectedInterval(failed, choices));
  assert.ok(!selectedInterval({ ...failed, stats: undefined }, choices));
});
