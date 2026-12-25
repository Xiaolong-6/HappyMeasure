import test from "node:test";
import assert from "node:assert/strict";
import { Samples } from "../src/samples.ts";
import {
  intervalStats,
  crossesPause,
  photoResponse,
} from "../src/intervalStatistics.ts";
import { recordedPauseEnds } from "../src/intervals.ts";
import { sampling } from "../src/sampling.ts";
import { sampleAt } from "../src/plotMath.ts";

test("zero dark means in different acquisition orders never produce a percentage", async () => {
  for (const darkValues of [
    [1, -2, 1],
    [-2, 1, 1],
    [1, 1, -2],
    [0.1, 0.2, -0.3],
  ]) {
    const points = new Samples();
    points.append(darkValues.map((x, i) => [1, x * 1e-9, i]));
    points.append([
      [2, 1e-6, 3],
      [2, 1e-6, 4],
    ]);
    const dark = await intervalStats(points, 0, 2);
    const light = await intervalStats(points, 3, 4);
    assert.deepEqual(photoResponse(dark, light), {
      delta: 1e-6,
      percent: null,
    });
    assert.equal(dark.sourceMax, 1);
    assert.equal(light.sourceMin, 2);
  }
});

test("well-resolved tiny dark currents retain their sign and relative change", async () => {
  const points = new Samples();
  points.append([
    [0, -1e-21, 0],
    [1, -1e-21, 1],
    [1, 1e-21, 2],
  ]);
  const dark = await intervalStats(points, 0, 1);
  assert.equal(dark.sourceMin, 0);
  assert.equal(dark.sourceMax, 1);
  assert.deepEqual(photoResponse(dark, await intervalStats(points, 2, 2)), {
    delta: 2e-21,
    percent: -200,
  });
});

test("duplicate timestamps preserve identifiable pauses on both sides", async () => {
  const points = new Samples();
  points.append([0, 1, 1, 2].map((t) => [0, 1e-6, t]));
  const ends = recordedPauseEnds(
    points,
    [
      { start_s: 0.1, end_s: 0.9 },
      { start_s: 1, end_s: 1.9 },
    ],
    "wall_clock",
  );
  assert.deepEqual([...ends], [1, 3]);
  assert.ok(crossesPause(await intervalStats(points, 0, 1), ends));
  assert.ok(!crossesPause(await intervalStats(points, 1, 2), ends));
  assert.ok(crossesPause(await intervalStats(points, 2, 3), ends));
  points.append([[0, 1e-6, 1]]);
  assert.equal(
    recordedPauseEnds(points, [{ start_s: 0.1, end_s: 0.9 }], "wall_clock"),
    undefined,
  );
});

test("strict gap counts and the endpoint list agree at decimal thresholds", () => {
  for (const offset of [0, 28800]) {
    for (const multiple of [2, 5]) {
      for (const delta of [-1e-7, 0, 1e-7]) {
        const t = 0.3 + 0.1 * multiple + delta;
        const times = Float64Array.from(
          [0.1, 0.2, 0.3, t, t + 0.1, t + 0.2, t + 0.8, t + 0.9],
          (x) => offset + x,
        );
        const summary = sampling(times, new Set());
        const above2 = multiple > 2 || delta > 0;
        assert.equal(summary.over2, 1 + Number(above2));
        assert.equal(summary.over5, 1 + Number(multiple === 5 && delta > 0));
        assert.deepEqual([...summary.rights], above2 ? [6, 3] : [6]);
      }
    }
  }
});

test("closest visible reading wins over a steep edge in either direction", () => {
  const extent = { x: { lo: 0, hi: 0.01 }, y: { lo: 0, hi: 1e-7 } };
  const x = Float64Array.of(0, 0.005, 0.01);
  const y = Float64Array.of(0, 1e-7, 1e-7);
  for (const expected of [0, 2]) {
    const curve = { x, y, monotone: true };
    const hit = sampleAt(curve, extent, 0.0031, 0, 0.001, 1e-9);
    assert.equal(hit.i, expected);
    assert.equal(sampleAt(curve, extent, 0.0031, undefined, 0.001, 1e-9).i, 1);
    x.reverse();
    y.reverse();
  }
});

test("cached hit testing agrees with exhaustive search for dense and clipped signals", () => {
  const x = Float64Array.from({ length: 70000 }, (_, i) => i / 100);
  const y = Float64Array.from(x, (v) => Math.sin(v / 80) * 100);
  y[14600] = -115;
  y[25037] = NaN;
  const extent = { x: { lo: 0, hi: 700 }, y: { lo: -120, hi: 80 } };
  const curve = { x, y, monotone: true };
  for (const [tx, ty] of [
    [166, -109],
    [314, 32],
    [245, 3],
    [130, 68],
    [6.36, 2],
  ]) {
    const reference = sampleAt(
      { ...curve, monotone: false },
      extent,
      tx,
      ty,
      1,
      1,
    );
    assert.deepEqual(sampleAt(curve, extent, tx, ty, 1, 1), reference);
  }
});
