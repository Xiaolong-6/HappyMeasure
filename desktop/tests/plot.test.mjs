import { test } from "node:test";
import assert from "node:assert/strict";
import {
  project,
  envelope,
  nearest,
  axis,
  bounds,
  valueText,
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
