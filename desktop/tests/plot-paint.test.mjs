import assert from "node:assert/strict";
import test from "node:test";
import { axis } from "../src/plotMath.ts";
import { paint } from "../src/plotCanvas.ts";

// Inspect the exported base and transient overlay separately, without
// depending on the host's antialiasing, system fonts or display scale.
function canvas(width, height, dpr = 1) {
  const marks = [],
    labels = [],
    boxes = [],
    major = [],
    ticks = [],
    strokes = [];
  let from;
  const ctx = {
    measureText(text) {
      return { width: text.length * 7 };
    },
    fillText(text, x, y, maxWidth = Infinity) {
      labels.push(text);
      const width = Math.min(maxWidth, this.measureText(text).width);
      const left =
        this.textAlign === "center"
          ? x - width / 2
          : this.textAlign === "right"
            ? x - width
            : x;
      boxes.push({ text, left, right: left + width, y });
    },
    setLineDash(dash) {
      this.dash = dash;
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
      strokes.push({
        color: this.strokeStyle,
        alpha: this.globalAlpha ?? 1,
        dash: this.dash ?? [],
        composite: this.globalCompositeOperation ?? "source-over",
      });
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
  ])
    ctx[method] = () => {};
  return {
    clientWidth: width,
    clientHeight: height,
    ownerDocument: { defaultView: { devicePixelRatio: dpr } },
    getContext: () => ctx,
    marks,
    labels,
    boxes,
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

test("Time traces have no line or selectable chord over an acknowledged pause", () => {
  for (const n of [10, 10000]) {
    const points = Array.from({ length: n }, (_, i) => [
      0,
      1e-6,
      i / n + (i >= n / 2 ? 5 : 0),
    ]);
    const options = { view: "Time", lastN: 0, markers: false, dark: false };
    const pick = (pauseEnds) =>
      paint(
        canvas(640, 320),
        canvas(640, 320),
        {
          ...options,
          traces: [{ ...trace, points, pauseEnds }],
        },
        null,
      ).pickCurve({ x: 320, y: 155 });
    assert.equal(pick(undefined), trace.id);
    assert.equal(pick(new Set([n / 2])), undefined);
  }
});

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
  const partial = axis({ lo: -5.8, hi: -4.6 }, "A", 6, true);
  assert.equal(partial.unit, "µA");
  assert.ok(partial.ticks.length >= 3);
  for (const tick of partial.ticks) {
    const expected = 10 ** tick.value / 1e-6;
    assert.ok(Math.abs(Number(tick.label) / expected - 1) < 0.005);
  }
});

test("femtoamp endpoints and fractional µA changes retain the same precision on both sides of the bias", () => {
  const fine = axis({ lo: -6e-13, hi: 6e-13 }, "A", 12);
  assert.equal(fine.unit, "fA");
  assert.deepEqual(
    [fine.ticks[0].label, fine.ticks.at(-1).label],
    ["−600", "600"],
  );
  const bias = axis({ lo: 1e-6 - 1e-13, hi: 1e-6 + 1e-13 }, "A", 4);
  assert.equal(bias.unit, "µA");
  assert.deepEqual(
    bias.ticks.map((t) => t.label),
    ["0.99999990", "0.99999995", "1.00000000", "1.00000005", "1.00000010"],
  );
});

test("narrow charts keep signed ticks, deep zoom labels and axis titles separated at fractional display scaling", () => {
  for (const [w, h] of [
    [288, 154],
    [350, 210],
    [472, 212],
    [840, 330],
  ]) {
    for (const view of ["Linear", "Log", "Time"]) {
      const base = canvas(w, h, 1.25);
      const points = Array.from({ length: 51 }, (_, i) => [
        -1.00000025 + i * 1e-8,
        (i - 24) * 1e-14,
        10800 + i * 1e-5,
      ]);
      paint(
        base,
        canvas(w, h, 1.25),
        { traces: [{ ...trace, points }], view, lastN: 0, markers: false },
        null,
      );
      assert.ok(
        base.labels.includes(
          view === "Time" ? "Elapsed time (ks)" : "Voltage (V)",
        ),
      );
      assert.ok(
        base.labels.includes(
          view === "Log" ? "|Current| (A) · log" : "Current (fA)",
        ),
      );
      const xLabels = base.boxes.filter(
        (box) => box.y === h - (w < 390 ? 28 : 35),
      );
      assert.ok(xLabels.length >= 2, JSON.stringify(base.labels));
      for (const [i, box] of base.boxes.entries()) {
        assert.ok(box.left >= 0 && box.right <= w, JSON.stringify(box));
        for (const other of base.boxes.slice(i + 1)) {
          if (Math.abs(box.y - other.y) < 12)
            assert.ok(
              box.right + 3 <= other.left || other.right + 3 <= box.left,
              JSON.stringify([box, other]),
            );
        }
      }
    }
  }
});

test("coincident paths retain continuous strokes, one plot legend, original points and deterministic selection", () => {
  const points = [
    [0, 1.0000001e-6, 0],
    [1, 1.0000002e-6, 1],
    [2, 1.0000003e-6, 2],
  ];
  const secondary = {
    ...trace,
    id: "other",
    no: "02",
    color: "#008564",
    points,
  };
  const base = canvas(650, 300),
    overlay = canvas(650, 300);
  const chart = paint(
    base,
    overlay,
    {
      traces: [{ ...trace, points }, secondary],
      view: "Linear",
      lastN: 0,
      selectedId: secondary.id,
      markers: false,
    },
    null,
  );
  const lines = base.strokes.filter((s) => s.color === secondary.color);
  assert.equal(lines.length, 2);
  assert.equal(lines[0].composite, "source-atop");
  assert.ok(lines[0].dash.length);
  assert.equal(lines[1].composite, "destination-over");
  assert.deepEqual(lines[1].dash, []);
  assert.ok(
    !base.labels.some(
      (text) => text.includes("Plotted") || text.includes("#02"),
    ),
  );
  // The shared midpoint lies at the intersection of two labelled ticks.
  const midX = base.boxes.find((box) => Number(box.text) === 1);
  const point = {
    x: (midX.left + midX.right) / 2,
    y: base.boxes.find((box) => Number(box.text) === 1.0000002).y,
  };
  assert.equal(chart.pickCurve(point), secondary.id);
  assert.deepEqual(chart.cursor(point), { id: secondary.id, index: 1, x: 1 });
  assert.ok(overlay.labels.includes("1.0000002 µA"));
  assert.deepEqual(points[1], [1, 1.0000002e-6, 1]);
});
