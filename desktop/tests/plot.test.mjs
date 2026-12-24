import { test } from "node:test";
import assert from "node:assert/strict";
import { Samples } from "../src/samples.ts";
import {
  project,
  cursorValues,
  resistanceDeltaText,
  cursorDelta,
  timeWindow,
  envelope,
  nearest,
  sampleAt,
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
test("an internal clock reset invalidates the entire time overlay including Last N", () => {
  const valid = trace([
    [1, 0, 0],
    [1, 1, 1],
  ]);
  const running = trace([
    [1, 1, 0],
    [1, 2, 1],
    [1, 3, 2],
  ]);
  assert.equal(sampleRate(running.points), 1);
  assert.equal(needsPointIndex([valid, running], "VOLT"), false);
  running.points.push([1, 4, 0.001]);
  assert.equal(sampleRate(running.points), null);
  running.points.push([1, 5, 1.001], [1, 6, 2.001]);
  assert.equal(sampleRate(running.points), null);
  const index = needsPointIndex([valid, running], "VOLT");
  assert.equal(index, true);
  assert.deepEqual([...project(running, "Time", 2, index).x], [5, 6]);
  assert.deepEqual(
    axis({ lo: 0.9, hi: 4.1 }, "", 12, false, index).ticks.map((t) => t.label),
    ["1", "2", "3", "4"],
  );
  assert.equal(running.points[3][2], 0.001);
  assert.equal(sampleRate(valid.points), 1);
  for (const bad of [NaN, Infinity, -1, 1]) {
    const points = [0, 1, bad, 3].map((t) => [0, 1, t]);
    assert.equal(sampleRate(points), null);
    assert.ok(needsPointIndex([trace(points)], "VOLT"));
  }
});

test("differentiating an ideal 10 kΩ resistor does not magnify numerical noise", () => {
  const points = [1, 2, 3, 4, 5].map((i) => [i / 100, i / 1e6, i - 1]);
  for (const view of ["V/I", "dV/dI"]) {
    const series = project(trace(points), view, 0);
    const original = [...series.y];
    const y = bounds([series], view).y;
    assert.ok(y.lo < 9900 && y.hi > 10100);
    const labels = axis(y, "Ω", 7).ticks.map((t) => t.label);
    assert.ok(labels.length >= 3);
    assert.equal(new Set(labels).size, labels.length);
    assert.deepEqual([...series.y], original);
  }
  const real = project(
    trace([
      [0.01, 1e-6, 0],
      [0.02000002, 2e-6, 1],
    ]),
    "V/I",
    0,
  );
  assert.ok(bounds([real], "V/I").y.hi - bounds([real], "V/I").y.lo < 1);
  const deep = axis({ lo: 9999.999999999996, hi: 10000 }, "Ω", 7).ticks;
  assert.ok(deep.length > 0);
  assert.equal(new Set(deep.map((t) => t.label)).size, deep.length);
  assert.equal(new Set(deep.map((t) => t.value)).size, deep.length);
});
test("A/B uses original signed samples for both source directions and reports the change in V/I", () => {
  const values = [
    [-2, -0.002, 1],
    [0.8, 0.0004, 1.5],
    [1, 0.00025, 1.75],
  ];
  for (const sample of [
    trace(values),
    trace(
      values.map(([v, i, t]) => [i, v, t]),
      "CURR",
    ),
  ]) {
    const log = project(sample, "Log", 0);
    const derivative = project(sample, "dV/dI", 0);
    assert.deepEqual(cursorValues(sample, 0), {
      v: -2,
      i: -0.002,
      t: 1,
      r: 1000,
    });
    assert.deepEqual(cursorDelta(sample, 0, 2), {
      v: 3,
      i: 0.00025 + 0.002,
      t: 0.75,
      r: 3000,
    });
    assert.deepEqual(cursorDelta(sample, 2, 0), {
      v: -3,
      i: -(0.00025 + 0.002),
      t: -0.75,
      r: -3000,
    });
    assert.equal(cursorDelta(sample, 0, 0).r, 0);
    assert.notEqual(log.y[0], cursorValues(sample, 0).i);
    assert.notEqual(derivative.y[0], cursorValues(sample, 0).r);
    assert.equal(cursorDelta(sample, -1, 0), undefined);
    assert.equal(cursorDelta(sample, 0, 3), undefined);
  }
});
test("A/B does not assign physical deltas to invalid times, undefined resistance or overflow", () => {
  const x = trace([
    [0, 0, 0],
    [1, 1e-6, 1],
    [2, 1e-6, 0.5],
  ]);
  assert.deepEqual(cursorDelta(x, 0, 1), { v: 1, i: 1e-6, t: null, r: null });
  const y = trace(
    [
      [1, 0, 0],
      [1, 0, 0],
    ],
    "CURR",
  );
  assert.deepEqual(cursorDelta(y, 0, 1), { v: 0, i: 0, t: null, r: 0 });
  const big = trace([
    [-1e308, 1, 1],
    [1e308, 1, 2],
  ]);
  assert.deepEqual(cursorDelta(big, 0, 1), { v: null, i: 0, t: 1, r: null });
});
test("Manual Time zoom anchors original samples across Last N updates and never mutates raw data", () => {
  const run = trace(
    Array.from({ length: 140 }, (_, i) => [1, i * 1e-6, i + 10]),
  );
  const manual = { lo: 137, hi: 142 };
  for (const index of [true, false]) {
    const initial = project(run, "Time", 20, index, manual);
    assert.equal(initial.start, index ? 135 : 126);
    const before = run.points.length;
    for (let i = before; i < before + 120; i++)
      run.points.push([1, i * 1e-6, i + 10]);
    const held = project(run, "Time", 20, index, manual);
    for (let x = manual.lo; x <= manual.hi; x++) {
      const target = nearest(held.x, x);
      assert.equal(held.x[target], x);
      assert.equal(held.start + target, index ? x - 1 : x - 10);
    }
    const fit = project(run, "Time", 20, index);
    assert.equal(fit.x.length, 20);
    assert.equal(fit.start, before + 100);
    assert.equal(run.points[0][2], 10);
    assert.equal(run.points.length, before + 120);
  }
});
test("Manual Time clipping preserves segments crossing the viewport and clamps positions", () => {
  const points = [
    [1, 1, 0.1],
    [2, 2, 20],
    [3, 3, 200],
  ];
  const between = timeWindow(points, 1, false, { lo: 2, hi: 3 });
  assert.equal(between.start, 0);
  assert.ok(between.end >= 2);
  assert.deepEqual(timeWindow(points, 0, false, { lo: 300, hi: 301 }), {
    start: 2,
    end: 3,
  });
  assert.deepEqual(timeWindow([], 20, false, { lo: 1, hi: 2 }), {
    start: 0,
    end: 0,
  });
  assert.deepEqual(timeWindow(points, 2, false), { start: 1, end: 3 });
});
test("Growing Time history matches fresh projections after shifts, zoom and axis changes", () => {
  const run = trace([
    [3, 2e-6, 1],
    [4, -1e-6, 2],
  ]);
  let previous = project(run, "Time", 0);
  for (let i = 3; i < 40; i++) {
    const oldX = [...previous.x];
    const oldY = [...previous.y];
    run.points.push([i * 0.1, Math.cos(i) * i, i]);
    const lastN = i < 18 ? 0 : 8;
    const index = i >= 30;
    const held = i >= 24 && i < 29 ? { lo: 14, hi: 25 } : undefined;
    const updated = project(run, "Time", lastN, index, held, previous);
    const rebuilt = project(run, "Time", lastN, index, held);
    assert.deepEqual([...updated.x], [...rebuilt.x]);
    assert.deepEqual([...updated.y], [...rebuilt.y]);
    assert.deepEqual(updated.limits, rebuilt.limits);
    assert.deepEqual([...previous.x], oldX);
    assert.deepEqual([...previous.y], oldY);
    previous = updated;
  }
  assert.equal(valueText(0.003 - 0.0020000000000000005, "s"), "1 ms");
});
test("Dense A/B hit testing reaches a single-sample spike within a pixel in either direction", () => {
  const pts = Array.from({ length: 10001 }, (_, i) => [
    i / 10000,
    i === 7000 ? 7e-5 : i === 3000 ? -7e-5 : 0,
    i,
  ]);
  for (const samples of [pts, [...pts].reverse()]) {
    const curve = project(trace(samples), "Linear", 0);
    const domain = bounds([curve], "Linear");
    for (const [x, y] of [
      [0.7, 7e-5],
      [0.3, -7e-5],
    ]) {
      const hit = sampleAt(curve, domain, x + 0.0004, y, 0.001, 1e-6);
      assert.equal(curve.x[hit.i], x);
      assert.equal(curve.y[hit.i], y);
      const linked = sampleAt(curve, domain, x, undefined, 0.001, 1e-6);
      assert.equal(linked.i, hit.i);
      const cut = { ...domain, y: { lo: -1e-6, hi: 1e-6 } };
      assert.equal(curve.y[sampleAt(curve, cut, x, y, 0.001, 1e-6).i], 0);
    }
  }
  const loop = project(
    trace([
      [0, 1, 1],
      [1, 2, 2],
      [0, 3, 3],
    ]),
    "Linear",
    0,
  );
  assert.equal(
    sampleAt(loop, bounds([loop], "Linear"), 0, 2.9, 0.01, 0.01).i,
    2,
  );
});
test("Cursor ΔR labels distinguish machine roundoff, physical differences and undefined resistance", () => {
  const a = 10000,
    b = 9999.999999999998;
  assert.equal(resistanceDeltaText(b - a, a, b), "≈0 Ω");
  assert.equal(resistanceDeltaText(0, a, a), "0 Ω");
  assert.equal(resistanceDeltaText(1e-12, 0, 1e-12), "1 pΩ");
  assert.equal(resistanceDeltaText(1e-8, a, a + 1e-8), "10 nΩ");
  assert.equal(resistanceDeltaText(null, null, b), "—");
});

function packedBytes(rows) {
  // Exercise an unaligned view of a larger transport buffer.
  const bytes = new Uint8Array(
    new ArrayBuffer(24 * rows.length + 2),
    1,
    24 * rows.length,
  );
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  rows.forEach((row, i) =>
    row.forEach((v, j) => view.setFloat64(24 * i + 8 * j, v, true)),
  );
  return bytes;
}

test("binary and JSON pages preserve sample order, SI precision and atomic retries", () => {
  const values = [
    [0, -0, 0],
    [-1e-27, 1.2345678901234567, 0.125],
    [3.14, 1e-9, 0.5],
  ];
  const samples = new Samples(1);
  for (const invalid of [-1, 1.5, NaN, Infinity, null])
    assert.throws(() => samples.reserve(invalid));
  samples.append([values[0]]);
  const held = samples.elapsed;
  const bytes = packedBytes(values.slice(1));
  assert.throws(() => samples.appendPacked(bytes.subarray(1)));
  assert.throws(() =>
    samples.appendPacked(packedBytes([values[1], [1, Infinity, 4]])),
  );
  assert.throws(() => samples.append([values[1], [1, 2, NaN]]));
  assert.throws(() => samples.append([[1, 2]]));
  assert.equal(samples.length, 1);
  assert.deepEqual([...samples.elapsed], [0]);
  samples.appendPacked(bytes);
  bytes.fill(0);
  assert.deepEqual([...held], [0]);
  assert.deepEqual(samples.slice(0, 100), values);
  assert.deepEqual(samples.slice(-2), values.slice(-2));
  assert.deepEqual(samples.slice(-160, -1), values.slice(-160, -1));
  assert.deepEqual(samples.at(-1), values[2]);
  assert.equal(samples.at(3), undefined);
  assert.equal(samples.at(-4), undefined);
  assert.equal(cursorValues(trace(samples), -1), undefined);
  assert.equal(sampleRate(samples), 4);
  samples.append([[10, 0, 0]]);
  assert.equal(sampleRate(samples), null);
  assert.equal(needsPointIndex([trace(samples)], "VOLT"), true);
});

test("one million samples share three columns across Linear, Time and held windows", () => {
  const n = 1_000_000;
  const samples = new Samples(n);
  const page = new Uint8Array(24 * 10_000);
  const view = new DataView(page.buffer);
  for (let start = 0; start < n; start += 10_000) {
    for (let i = 0; i < 10_000; i++) {
      const index = start + i;
      view.setFloat64(24 * i, index / 1e6, true);
      view.setFloat64(
        24 * i + 8,
        index === 300000 ? -70e-6 : index === 700000 ? 70e-6 : 0,
        true,
      );
      view.setFloat64(24 * i + 16, index / 1000, true);
    }
    samples.appendPacked(page);
  }
  const t = trace(samples);
  const linear = project(t, "Linear", 0);
  const time = project(t, "Time", 0);
  const held = project(t, "Time", 5000, false, { lo: 250, hi: 750 });
  assert.equal(linear.x.buffer, samples.source.buffer);
  assert.equal(linear.y.buffer, samples.measured.buffer);
  assert.equal(time.y.buffer, linear.y.buffer);
  assert.equal(time.x.buffer, samples.elapsed.buffer);
  assert.equal(held.x.buffer, time.x.buffer);
  assert.equal(held.y.buffer, time.y.buffer);
  assert.equal(held.start, 249999);
  assert.equal(
    linear.x.byteLength + linear.y.byteLength + time.x.byteLength,
    24 * n,
  );
  assert.equal(sampleRate(samples), 1000);
  for (const s of [linear, time]) {
    const domain = bounds([s], s.view);
    const step = s.view === "Time" ? 1 : 0.001;
    const ids = envelope(s, (x) => x / step + 0.5);
    for (const i of [300000, 700000]) {
      assert.ok(ids.includes(i));
      assert.equal(
        sampleAt(s, domain, s.x[i] + step * 0.1, s.y[i], step, 1e-6).i,
        i,
      );
    }
  }
  const delta = cursorDelta(t, 300000, 700000);
  assert.equal(delta.t, 400);
  assert.equal(delta.i, 140e-6);
  assert.deepEqual(samples.slice(999999, 1000099), [[0.999999, 0, 999.999]]);
});

test("growing packed traces update each transform and discard superseded endpoint extrema", () => {
  for (const mode of ["VOLT", "CURR"]) {
    const values = [
      [0, 0, 0],
      [1, 2, 1],
      [3, 7, 2],
      [3, 9, 3],
      [2, 1, 4],
      [4, -1, 5],
      [0, 0, 6],
      [1, 3, 7],
      [2, 5, 8],
    ];
    for (const name of ["Linear", "Log", "Time", "V/I", "dV/dI"]) {
      const t = trace(new Samples(), mode);
      let previous = project(t, name, 0);
      for (const row of values) {
        t.points.append([row]);
        const next = project(t, name, 0, false, undefined, previous);
        const fresh = project(t, name, 0);
        assert.deepEqual(next.x, fresh.x);
        assert.deepEqual(next.y, fresh.y);
        assert.deepEqual(next.limits, fresh.limits);
        assert.equal(next.monotone, fresh.monotone);
        previous = next;
      }
      assert.deepEqual(t.points.slice(0), values);
    }
  }
});

test("dense envelope caching preserves ties, undefined gaps and descending order across zoom", () => {
  const n = 70000;
  const points = new Samples(n);
  points.append(
    Array.from({ length: n }, (_, i) => [
      -i,
      i === 7222 ? 0 : i % 49 === 0 ? 100 : 1,
      i,
    ]),
  );
  const t = trace(points);
  let s = project(t, "Log", 0);
  for (const step of [250, 300, 30]) {
    const scale = (x) => x / step;
    const all = envelope(s, scale);
    // Compare with a direct scan of the same pixels without ordered block skipping.
    const expected = envelope({ ...s, monotone: false }, scale);
    assert.deepEqual(all, expected);
    assert.ok(all.includes(7222));
    points.append([[-points.length, 1e3, points.length]]);
    s = project(t, "Log", 0, false, undefined, s);
  }
});
