import { test } from "node:test";
import assert from "node:assert/strict";
import {
  project,
  envelope,
  nearest,
  axis,
  bounds,
  valueText,
  difference,
  plotMode,
  sampleRate,
  needsPointIndex,
} from "../src/plotMath.ts";

const trace = (points, mode = "VOLT") => ({
  points,
  mode,
  id: "01",
  name: "Sample",
  color: "#107",
});
test("signed SI projections, singular points and differential resistance", () => {
  const reference = trace([
    [0, 0, 0],
    [1, 1, 1],
    [4, 2, 2],
    [9, 3, 3],
  ]);
  assert.deepEqual([...project(reference, "V/I", 0).y], [NaN, 1, 2, 3]);
  assert.deepEqual([...project(reference, "dV/dI", 0).y], [1, 2, 4, 5]);
  const swapped = trace(
    reference.points.map(([v, i, t]) => [i, v, t]),
    "CURR",
  );
  assert.deepEqual([...project(swapped, "dV/dI", 0).y], [1, 2, 4, 5]);
  const log = project(
    trace([
      [0, 0, 0],
      [1, -0.01, 0],
      [2, 0.1, 0],
    ]),
    "Log",
    0,
  );
  assert.deepEqual([...log.y], [NaN, -2, -1]);
  assert.ok(bounds([log], "Log").y.lo < -2);
});
test("Time Last N keeps full-resolution arrays intact and uses global sample indices", () => {
  const full = trace(
    Array.from({ length: 6001 }, (_, i) => [1, i * 2, i / 100]),
  );
  const s = project(full, "Time", 5000);
  assert.equal(s.start, 1001);
  assert.equal(s.x[0], 10.01);
  assert.equal(s.y[4999], 12000);
  assert.equal(project(full, "Time", 0).x.length, 6001);
  assert.equal(full.points.length, 6001);
  assert.equal(project(full, "Time", 5, true).x[0], 5997);
});
test("dV/dI separates opposite branches and retains the turnaround in the source domain", () => {
  const sweep = trace([
    [0, 0, 0],
    [1, 0.001, 1],
    [2, 0.002, 2],
    [1, 0.0011, 3],
    [0, 0.0001, 4],
  ]);
  const s = project(sweep, "dV/dI", 0);
  assert.ok(Number.isNaN(s.y[2]));
  assert.equal(s.y[1], 1000);
  assert.ok(bounds([s], "dV/dI").x.hi >= 2);
  assert.deepEqual(
    envelope(s, () => 1),
    [0, 1, 2, 3, 4],
  );
  // Measured current continues increasing even after the voltage reverses.
  const loop = trace([
    [0, 0, 0],
    [1, 0.001, 1],
    [0, 0.002, 2],
  ]);
  assert.ok(Number.isNaN(project(loop, "dV/dI", 0).y[1]));
  const repeated = trace([
    [0, 0, 0],
    [1, 0.001, 1],
    [1, 0.002, 2],
    [2, 0.003, 3],
  ]);
  assert.ok(project(repeated, "dV/dI", 0).y.slice(1, 3).every(Number.isNaN));
  const flat = trace([
    [0, 0, 0],
    [1, 1, 1],
    [2, 1, 2],
  ]);
  assert.ok(project(flat, "dV/dI", 0).y.slice(1).every(Number.isNaN));
  const single = project(trace([[0, 0, 0]]), "dV/dI", 0);
  assert.equal(bounds([single], "dV/dI"), null);
});
test("dV/dI respects unequal current steps in either sweep direction", () => {
  // V = I² when I is expressed in mA. At I=1 mA, slope is 2 kΩ.
  const points = [
    [0, 0, 0],
    [0.001, 1, 1],
    [0.003, 9, 2],
  ];
  for (const sequence of [points, [...points].reverse()]) {
    const voltage = trace(sequence.map(([i, v, t]) => [v, i, t]));
    const current = trace(sequence, "CURR");
    for (const t of [voltage, current])
      assert.equal(project(t, "dV/dI", 0).y[1], 2000);
  }
});
test("time overlays choose one axis and rates require positive duration", () => {
  const timed = trace([
    [0, 1, 0.25],
    [0, 2, 0.75],
    [0, 3, 1.25],
  ]);
  const legacy = trace([
    [0, 1, 0],
    [0, 2, 0],
    [0, 3, 0],
  ]);
  const constant = trace([
    [0, 1, 1],
    [0, 2, 1],
    [0, 3, 1],
  ]);
  assert.equal(sampleRate(timed.points), 2);
  for (const t of [legacy, constant]) {
    assert.equal(sampleRate(t.points), null);
    const index = needsPointIndex([timed, t], "VOLT");
    assert.equal(index, true);
    for (const item of [timed, t])
      assert.deepEqual([...project(item, "Time", 2, index).x], [2, 3]);
  }
  assert.equal(sampleRate([]), null);
  assert.equal(
    sampleRate([
      [0, 1, 1],
      [0, 2, 0],
    ]),
    null,
  );
  assert.equal(
    needsPointIndex([timed, { ...legacy, mode: "CURR" }], "VOLT"),
    false,
  );
  assert.deepEqual([...project(timed, "Time", 0).x], [0.25, 0.75, 1.25]);
});
test("selection cannot change the comparison sign or obscure trace identity", () => {
  const a = { no: "99", value: 4 },
    b = { no: "100", value: 1 };
  assert.deepEqual(difference([a, b]), { name: "Δ 100 − 99", value: -3 });
  assert.deepEqual(difference([a, b]), difference([b, a]));
  assert.equal(difference([a, a]), null);
  const voltage = trace([[1, 2, 1]]);
  const current = trace([[2, 1, 1]], "CURR");
  const both = [voltage, current];
  assert.equal(plotMode(both, "CURR"), "CURR");
  assert.equal(plotMode(both, "VOLT"), "VOLT");
  assert.equal(plotMode([voltage], "CURR"), "VOLT");
  assert.deepEqual(both, [voltage, current]);
});
test("pixel buckets preserve negative and positive peaks, break at undefined values", () => {
  const s = project(
    trace([5, 1, 4, 8, 7, NaN, 1, 2, 1].map((y, i) => [i, y, i])),
    "Linear",
    0,
  );
  assert.deepEqual(
    envelope(s, () => 0),
    [0, 1, 3, 4, 5, 6, 7, 8],
  );
});
test("ordered cursor handles both directions and rejects reversing sweeps for comparison", () => {
  assert.equal(nearest(new Float64Array([1, 2, 3, 4]), 3.2), 2);
  assert.equal(nearest(new Float64Array([4, 3, 2, 1]), 2), 2);
  assert.equal(nearest(new Float64Array([4, 3, 2, 1]), 3.8), 0);
  assert.equal(
    project(
      trace([
        [0, 1, 0],
        [1, 1, 1],
        [0, 2, 2],
      ]),
      "Linear",
      0,
    ).monotone,
    false,
  );
});
test("engineering units and readable exact decade labels", () => {
  assert.equal(valueText(0.000072, "A"), "72 µA");
  assert.equal(valueText(-0.33, "V"), "−330 mV");
  assert.deepEqual(
    axis({ lo: -6, hi: -4 }, "A", 4, true).ticks.map((t) => t.label),
    ["10⁻⁶", "10⁻⁵", "10⁻⁴"],
  );
});
