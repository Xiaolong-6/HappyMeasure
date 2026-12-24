import assert from "node:assert/strict";
import test from "node:test";
import { paint } from "../src/plotCanvas.ts";

// Inspect the exported base and transient overlay separately, without
// depending on the host's antialiasing, system fonts or display scale.
function canvas(width, height, dpr = 1) {
  const marks = [],
    labels = [],
    major = [],
    ticks = [],
    strokes = [];
  let from;
  const ctx = {
    measureText(text) {
      return { width: text.length * 7 };
    },
    fillText(text) {
      labels.push(text);
    },
    fillRect(x, y, w, h) {
      if (w < 4) marks.push({ x: x + w / 2, y: y + h / 2 });
    },
    moveTo(x, y) {
      from = { x, y };
    },
    lineTo(x, y) {
      if (from && x - from.x === 3 && y === from.y) ticks.push(y);
      if (from && x - from.x === 4 && y === from.y) major.push(y);
      from = { x, y };
    },
    stroke() {
      strokes.push({ color: this.strokeStyle, alpha: this.globalAlpha ?? 1 });
    },
  };
  for (const method of [
    "setTransform",
    "clearRect",
    "save",
    "restore",
    "beginPath",
    "rect",
    "clip",
    "arc",
    "fill",
    "roundRect",
    "setLineDash",
  ])
    ctx[method] = () => {};
  return {
    clientWidth: width,
    clientHeight: height,
    ownerDocument: { defaultView: { devicePixelRatio: dpr } },
    getContext: () => ctx,
    marks,
    labels,
    major,
    ticks,
    strokes,
  };
}

const trace = {
  id: "run",
  no: "01",
  name: "D1",
  mode: "VOLT",
  color: "#9260cf",
};

test("Time paints the range of a dense column and still snaps to every original sample", () => {
  const peak = 34897;
  const points = Array.from({ length: 131072 }, (_, i) => [
    0.1,
    1e-6,
    i / 1024,
  ]);
  points[peak][1] = 9e-6;
  points[peak + 1][1] = -7e-6;
  const options = {
    view: "Time",
    traces: [{ ...trace, points }],
    lastN: 0,
    markers: false,
  };
  for (const dark of [true, false]) {
    const base = canvas(600, 300, 1.25);
    const overlay = canvas(600, 300, 1.25);
    const chart = paint(base, overlay, { ...options, dark }, null);
    assert.equal(base.width, 750);
    assert.ok(base.labels.includes("Min/max per pixel"));
    const stroke = base.strokes.find((s) => s.color === trace.color);
    assert.ok(stroke.alpha > 0 && stroke.alpha < 1);
    assert.ok(base.marks.length <= base.clientWidth * 4);
    const [high, low] = [
      base.marks.reduce((a, b) => (a.y < b.y ? a : b)),
      base.marks.reduce((a, b) => (a.y > b.y ? a : b)),
    ];
    assert.equal(Math.floor(high.x), Math.floor(low.x));
    assert.equal(chart.pickCurve(high), trace.id);
    assert.equal(chart.pickSample(high).i, peak);
    assert.equal(chart.pickSample(low).i, peak + 1);
    // This point is neither boundary nor extremum in its column.
    const anchor = { id: trace.id, index: peak + 2, x: points[peak + 2][2] };
    const raw = { x: 2 * low.x - high.x, y: (high.y + low.y) / 2 };
    assert.ok(!base.marks.some((p) => Math.abs(p.x - raw.x) < 1e-8));
    assert.deepEqual(chart.cursor(raw), anchor);
    assert.deepEqual(chart.cursor(null, anchor), anchor);
    assert.ok(overlay.labels.includes("#" + (peak + 3)));
    assert.ok(!base.labels.includes("#" + (peak + 3)));
    assert.deepEqual(points[peak], [0.1, 9e-6, peak / 1024]);
  }
});

test("A short sliding window stays a polyline even when history is dense", () => {
  const points = Array.from({ length: 5000 }, (_, i) => [0.2, 1e-6, i]);
  const options = {
    view: "Time",
    traces: [{ ...trace, points }],
    lastN: 100,
    markers: false,
  };
  const base = canvas(360, 185);
  const chart = paint(base, canvas(360, 185), options, null);
  assert.equal(base.marks.length, 0);
  assert.equal(base.strokes.find((s) => s.color === trace.color).alpha, 1);
  assert.equal(
    chart.pickSample(null, { id: trace.id, index: 4899, x: 4899 }),
    undefined,
  );
  assert.equal(
    chart.pickSample(null, { id: trace.id, index: 4900, x: 4900 }).i,
    0,
  );
});

test("Only full decade grids show logarithmic minor ticks at 2 and 5", () => {
  const options = { view: "Log", traces: [], lastN: 0, markers: false };
  const x = { lo: 0, hi: 1 };
  const full = canvas(500, 384);
  paint(full, canvas(500, 384), options, { x, y: { lo: -3, hi: 0 } });
  assert.equal(full.major.length, 4);
  assert.equal(full.ticks.length, 6);
  for (let i = 0; i < 3; i++) {
    const origin = full.major[i];
    const step = full.major[i + 1] - origin;
    for (const [j, factor] of [2, 5].entries()) {
      const expected = origin + step * Math.log10(factor);
      assert.ok(Math.abs(full.ticks[2 * i + j] - expected) < 1);
    }
  }
  const fine = canvas(500, 384);
  paint(fine, canvas(500, 384), options, { x, y: { lo: -0.5, hi: 0 } });
  assert.deepEqual(fine.ticks, []);
});
