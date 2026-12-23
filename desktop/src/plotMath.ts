// Inputs are always SI values in acquisition order. Projection and reduction never
// mutate them. Preserve index correspondence through discontinuities (NaN).
export type XYPoint = [number, number, number];
export type PlotView = "Linear" | "Log" | "V/I" | "dV/dI" | "Time";
export interface PlotTrace {
  id: string;
  no?: string;
  name: string;
  color: string;
  mode: "VOLT" | "CURR";
  points: XYPoint[];
}
export interface Series {
  trace: PlotTrace;
  start: number;
  x: Float64Array;
  y: Float64Array;
  monotone: boolean;
  view: PlotView;
  useIndex: boolean;
  limits: { xl: number; xh: number; yl: number; yh: number };
}

// Changing selection may switch source dimensions, but it must not reorder a
// comparison. The table and chart share the same newest-first sequence.
export function plotMode(traces: PlotTrace[], preferred: PlotTrace["mode"]) {
  if (traces.some((t) => t.mode === preferred && t.points.length))
    return preferred;
  return traces.find((t) => t.points.length)?.mode ?? preferred;
}

// Acquisition and import append immutable triples to a fresh array per run.
// Validate the full timeline, including samples outside Last N, only once.
const timelines = new WeakMap<XYPoint[], { checked: number; issue?: string }>();

export function timingIssue(points: XYPoint[]): string | undefined {
  let state = timelines.get(points);
  if (!state || state.checked > points.length) {
    state = { checked: 0 };
    timelines.set(points, state);
  }
  while (!state.issue && state.checked < points.length) {
    const i = state.checked++;
    const time = points[i][2];
    if (!Number.isFinite(time) || time < 0) state.issue = "Invalid time";
    else if (i && time < points[i - 1][2]) state.issue = "Time reversed";
    else if (i && time === points[i - 1][2])
      state.issue = time === 0 ? "Timing unavailable" : "Repeated time";
  }
  return state.issue;
}

export function sampleRate(points: XYPoint[]) {
  if (points.length < 2 || timingIssue(points)) return null;
  const elapsed = points.at(-1)![2] - points[0][2];
  if (!(elapsed > 0) || !Number.isFinite(elapsed)) return null;
  const hz = (points.length - 1) / elapsed;
  return Number.isFinite(hz) ? hz : null;
}

// Two-column legacy files have no timestamps. Plot the entire comparison by
// point number if even one trace cannot be placed on the common seconds axis.
export function needsPointIndex(traces: PlotTrace[], mode: PlotTrace["mode"]) {
  return traces.some(
    ({ points, mode: m }) =>
      m === mode &&
      points.length > 0 &&
      (points.length === 1
        ? points[0][2] === 0 || !!timingIssue(points)
        : sampleRate(points) == null),
  );
}

export function difference(hits: { no: string; value: number }[]) {
  if (hits.length !== 2 || hits[0].no === hits[1].no) return null;
  const [a, b] =
    Number(hits[0].no) < Number(hits[1].no) ? [hits[1], hits[0]] : hits;
  return { name: "Δ " + a.no + " − " + b.no, value: a.value - b.value };
}

// The source trajectory separates forward and reverse branches. For a
// voltage sweep, measured current must also be locally invertible to obtain
// dV/dI. A duplicate or reversal in either coordinate breaks the line.
function resistance(points: XYPoint[], j: number, v: number, a: number) {
  const p = points[j],
    l = points[j - 1],
    r = points[j + 1];
  if (!l || !r) {
    const q = l ?? r;
    return !q || p[0] === q[0] || p[a] === q[a]
      ? NaN
      : (q[v] - p[v]) / (q[a] - p[a]);
  }
  const left = p[a] - l[a],
    right = r[a] - p[a];
  if (!left || !right || left < 0 !== right < 0) return NaN;
  if (p[0] === l[0] || r[0] === p[0] || p[0] < l[0] !== r[0] < p[0]) return NaN;
  // Unequal steps require the derivative of the local three-point quadratic.
  return (
    (right * ((p[v] - l[v]) / left) + left * ((r[v] - p[v]) / right)) /
    (left + right)
  );
}

// A held Time view has a fixed domain while the live Last N window advances.
// Keep one neighbour on each side so clipped line segments remain continuous.
export function timeWindow(
  points: XYPoint[],
  lastN: number,
  useIndex: boolean,
  held?: Range,
) {
  const end = points.length;
  if (!held)
    return { start: lastN > 0 ? Math.max(0, end - Math.floor(lastN)) : 0, end };
  function lower(target: number) {
    if (useIndex) return Math.max(0, Math.min(end, Math.ceil(target) - 1));
    let lo = 0,
      hi = end;
    while (lo < hi) {
      const i = (lo + hi) >>> 1;
      if (points[i][2] < target) lo = i + 1;
      else hi = i;
    }
    return lo;
  }
  return {
    start: Math.max(0, lower(held.lo) - 1),
    end: Math.min(end, lower(held.hi) + 2),
  };
}

// Extend a displayed time history without reallocating and rescanning the
// entire trace on every poll. Older views retain their original length.
function extend(previous: Float64Array | undefined, length: number) {
  if (!previous) return new Float64Array(length);
  if (previous.buffer.byteLength >= length * Float64Array.BYTES_PER_ELEMENT)
    return new Float64Array(previous.buffer, 0, length);
  const buffer = new Float64Array(
    length + Math.min(65536, Math.ceil(length / 4)),
  );
  buffer.set(previous);
  return buffer.subarray(0, length);
}

export function project(
  trace: PlotTrace,
  view: PlotView,
  lastN: number,
  useIndex = false,
  held?: Range,
  previous?: Series,
): Series {
  const { points, mode } = trace;
  const { start, end } =
    view === "Time"
      ? timeWindow(points, lastN, useIndex, held)
      : { start: 0, end: points.length };
  const prefix =
    view === "Time" &&
    previous?.view === "Time" &&
    previous.useIndex === useIndex &&
    previous.trace.points === points &&
    previous.start === start &&
    previous.x.length < end - start
      ? previous
      : undefined;
  const x = extend(prefix?.x, end - start);
  const y = extend(prefix?.y, x.length);
  const limits = prefix
    ? { ...prefix.limits }
    : { xl: Infinity, xh: -Infinity, yl: Infinity, yh: -Infinity };
  const v = mode === "VOLT" ? 0 : 1;
  const a = 1 - v;
  let monotone = prefix?.monotone ?? true;
  for (let i = prefix?.x.length ?? 0; i < x.length; ++i) {
    const j = i + start;
    const point = points[j];
    x[i] = view === "Time" ? (useIndex ? j + 1 : point[2]) : point[0];
    if (i && (x[i] === x[i - 1] || x[i] < x[i - 1] !== x[1] < x[0]))
      monotone = false;
    if (view === "Log")
      y[i] = point[1] === 0 ? NaN : Math.log10(Math.abs(point[1]));
    else if (view === "V/I") y[i] = point[a] === 0 ? NaN : point[v] / point[a];
    else if (view === "dV/dI") y[i] = resistance(points, j, v, a);
    else y[i] = point[1];
    // Retain the source range even across undefined derivative or V/I values.
    if (!Number.isFinite(x[i])) continue;
    limits.xl = Math.min(limits.xl, x[i]);
    limits.xh = Math.max(limits.xh, x[i]);
    if (!Number.isFinite(y[i])) continue;
    limits.yl = Math.min(limits.yl, y[i]);
    limits.yh = Math.max(limits.yh, y[i]);
  }
  return { trace, x, y, start, monotone, limits, view, useIndex };
}

export interface Range {
  lo: number;
  hi: number;
}
export interface Extent {
  x: Range;
  y: Range;
}

function pad(lo: number, hi: number, ratio: number, log = false): Range {
  // Finite differences can amplify roundoff on an ideal straight line.
  // Use the constant-value fit within ten relative digits. This changes
  // only the initial viewport, never the projected data or manual zoom.
  const magnitude = Math.max(Math.abs(lo), Math.abs(hi), log ? 1 : 0);
  const extra =
    hi - lo <= magnitude * 1e-10
      ? log
        ? 0.5
        : magnitude * 0.05 || 1
      : (hi - lo) * ratio;
  return { lo: lo - extra, hi: hi + extra };
}

export function bounds(series: Series[], view: PlotView): Extent | null {
  let xl = Infinity,
    xh = -Infinity,
    yl = Infinity,
    yh = -Infinity;
  for (const { limits } of series) {
    xl = Math.min(xl, limits.xl);
    xh = Math.max(xh, limits.xh);
    yl = Math.min(yl, limits.yl);
    yh = Math.max(yh, limits.yh);
  }
  return yl === Infinity
    ? null
    : { x: pad(xl, xh, 0.035), y: pad(yl, yh, 0.07, view === "Log") };
}

// Min/max plus first and last of each consecutive pixel column, emitted in
// acquisition order. A turn in a sweep or an undefined point breaks a bucket.
export function envelope(
  { x, y }: Series,
  scale: (v: number) => number,
): number[] {
  const result: number[] = [];
  let i = 0;
  while (i < x.length) {
    const first = i;
    const column = Math.floor(scale(x[i]));
    let low = i,
      high = i;
    ++i;
    if (Number.isFinite(y[first])) {
      while (
        i < x.length &&
        Number.isFinite(y[i]) &&
        Math.floor(scale(x[i])) === column
      ) {
        if (y[i] < y[low]) low = i;
        if (y[i] > y[high]) high = i;
        ++i;
      }
    }
    const a = Math.min(low, high),
      b = Math.max(low, high);
    result.push(first);
    if (a > first && a < i - 1) result.push(a);
    if (b > a && b < i - 1) result.push(b);
    if (i > first + 1) result.push(i - 1);
  }
  return result;
}

export function nearest(x: Float64Array, target: number) {
  let l = 0,
    r = x.length - 1;
  const ascending = x[r] >= x[0];
  while (l < r) {
    const m = (l + r) >>> 1;
    if (x[m] < target === ascending) l = m + 1;
    else r = m;
  }
  return l && Math.abs(x[l - 1] - target) <= Math.abs(x[l] - target)
    ? l - 1
    : l;
}

const prefixes = ["f", "p", "n", "µ", "m", "", "k", "M", "G", "T"];
export function units(unit: string, value: number) {
  const p =
    value && unit
      ? Math.min(4, Math.max(-5, Math.floor(Math.log10(Math.abs(value)) / 3)))
      : 0;
  return { unit: prefixes[p + 5] + unit, scale: 10 ** (3 * p) };
}

export function valueText(v: number, base: string) {
  const { unit, scale } = units(base, Number(v.toPrecision(6)));
  return (
    String(Number((v / scale).toPrecision(6))).replace("-", "−") +
    (unit ? " " + unit : "")
  );
}

export interface Tick {
  value: number;
  label: string;
}
export function axis(
  range: Range,
  base: string,
  count: number,
  log = false,
  index = false,
) {
  const { lo, hi } = range;
  const ticks: Tick[] = [];
  const span = hi - lo;
  const decades = log && span >= 1.15;
  const { unit, scale } = units(
    base,
    decades ? 1 : log ? 10 ** hi : Math.max(Math.abs(lo), Math.abs(hi)),
  );
  const raw = span / Math.max(2, count);
  const order = 10 ** Math.floor(Math.log10(raw));
  const grid = decades
    ? Math.ceil(raw)
    : ([1, 2, 2.5, 5, 10].find((n) => n * order >= raw) ?? 10) * order;
  const step = index ? Math.ceil(grid) : grid;
  const decimals = Math.min(
    12,
    Math.max(
      0,
      -Math.floor(Math.log10(step / scale)) + (step === order * 2.5 ? 1 : 0),
    ),
  );
  const start = Math.ceil(lo / step);
  // Index iteration is bounded even when the span approaches machine precision.
  for (let i = 0; i <= count + 2; ++i) {
    const value = (start + i) * step;
    if (value > hi) break;
    if (index && value < 1) continue;
    let label: string;
    if (decades)
      label =
        "10" +
        String(value)
          .split("")
          .map((d) => (d === "-" ? "⁻" : "⁰¹²³⁴⁵⁶⁷⁸⁹"[Number(d)]))
          .join("");
    else if (log)
      label = String(
        Number(
          (10 ** value / scale).toPrecision(
            Math.min(11, Math.max(3, 2 - Math.floor(Math.log10(step)))),
          ),
        ),
      );
    else if (decimals > 7 || Math.abs(value / scale) >= 1e6)
      label = String(Number((value / scale).toPrecision(12)));
    else label = (value / scale).toFixed(decimals);
    label = label.replace("-", "−");
    // At deep zoom several candidate ticks can round to the same value.
    const previous = ticks.at(-1);
    if (previous?.label !== label && previous?.value !== value)
      ticks.push({ value, label });
  }
  return { unit, ticks };
}

export type CursorPins = { id: string; a: number; b?: number };
const finite = (n: number) => (Number.isFinite(n) ? n : null);

export function cursorValues(trace: PlotTrace, index: number) {
  const p = trace.points[index];
  if (!p) return;
  const v = finite(p[trace.mode === "VOLT" ? 0 : 1]);
  const i = finite(p[trace.mode === "VOLT" ? 1 : 0]);
  return {
    v,
    i,
    r: i === null || i === 0 || v === null ? null : finite(v / i),
    t: timingIssue(trace.points) ? null : finite(p[2]),
  };
}

// A/B refers to the same trace in every view. Return signed electrical values
// even in the log view, and distinguish a change of V/I from a local dV/dI.
export function cursorDelta(trace: PlotTrace, a: number, b: number) {
  const A = cursorValues(trace, a),
    B = cursorValues(trace, b);
  if (!A || !B) return;
  const diff = (x: number | null, y: number | null) =>
    x === null || y === null ? null : finite(y - x);
  return {
    v: diff(A.v, B.v),
    i: diff(A.i, B.i),
    t: diff(A.t, B.t),
    r: diff(A.r, B.r),
  };
}

// A single screen pixel may contain many real samples. Search across the
// line width to hit narrow peaks and troughs without interpolating readings.
// A linked chart has an exact x coordinate and no local pointer ordinate.
export function sampleAt(
  { x, y, monotone }: Series,
  extent: Extent,
  targetX: number,
  targetY: number | undefined,
  dx: number,
  dy: number,
) {
  let first = monotone ? nearest(x, targetX) : 0,
    end = monotone ? first + 1 : x.length;
  if (monotone && targetY !== undefined) {
    while (first > 0 && Math.abs(x[first - 1] - targetX) <= 3 * dx) first--;
    while (end < x.length && Math.abs(x[end] - targetX) <= 3 * dx) end++;
  }
  let distance = Infinity,
    best = -1;
  for (let i = first; i < end; i++) {
    if (
      x[i] < extent.x.lo ||
      x[i] > extent.x.hi ||
      y[i] < extent.y.lo ||
      y[i] > extent.y.hi ||
      !Number.isFinite(y[i])
    )
      continue;
    const d =
      ((targetX - x[i]) / dx) ** 2 +
      (targetY === undefined ? 0 : ((targetY - y[i]) / dy) ** 2);
    if (d < distance) {
      distance = d;
      best = i;
    }
  }
  return best < 0 ? undefined : { i: best, distance };
}

// V/I is a derived quantity. Avoid claiming pico-ohm changes caused by
// rounding two ratios of an ideal resistor. Raw deltas remain untouched.
export function resistanceDeltaText(
  delta: number | null,
  a: number | null,
  b: number | null,
) {
  if (delta === null || a === null || b === null) return "—";
  if (
    delta !== 0 &&
    Math.abs(delta) <= 2 * Number.EPSILON * Math.max(Math.abs(a), Math.abs(b))
  )
    return "≈0 Ω";
  return valueText(delta, "Ω");
}
