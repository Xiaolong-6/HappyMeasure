// Inputs are always SI values in acquisition order. Projection and reduction never
// mutate them. Preserve index correspondence through discontinuities (NaN).
import type { Samples, XYPoint } from "./samples";
export type { XYPoint } from "./samples";
type Points = Samples | XYPoint[];
export type PlotView = "Linear" | "Log" | "V/I" | "dV/dI" | "Time";
export interface PlotTrace {
  id: string;
  no?: string;
  name: string;
  color: string;
  mode: "VOLT" | "CURR";
  points: Points;
  pauseEnds?: ReadonlySet<number>;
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
  beforeLast?: Series["limits"];
  extrema?: Extrema;
}

// Changing selection may switch source dimensions, but it must not reorder a
// comparison. The table and chart share the same newest-first sequence.
export function plotMode(traces: PlotTrace[], preferred: PlotTrace["mode"]) {
  if (traces.some((t) => t.mode === preferred && t.points.length))
    return preferred;
  return traces.find((t) => t.points.length)?.mode ?? preferred;
}

// Acquisition and import append immutable samples to a fresh store per run.
// Validate the full timeline, including samples outside Last N, only once.
const timelines = new WeakMap<Points, { checked: number; issue?: string }>();

export function timingIssue(points: Points): string | undefined {
  let state = timelines.get(points);
  if (!state || state.checked > points.length) {
    state = { checked: 0 };
    timelines.set(points, state);
  }
  if (state.issue || state.checked === points.length) return state.issue;
  const times = Array.isArray(points) ? undefined : points.elapsed;
  let previous = state.checked ? points.at(state.checked - 1)![2] : -Infinity;
  while (!state.issue && state.checked < points.length) {
    const i = state.checked++;
    const time = times ? times[i] : points.at(i)![2];
    if (!Number.isFinite(time) || time < 0) state.issue = "Invalid time";
    else if (time < previous) state.issue = "Time reversed";
    else if (time === previous)
      state.issue = time === 0 ? "Timing unavailable" : "Repeated time";
    previous = time;
  }
  return state.issue;
}

export function sampleRate(points: Points) {
  if (points.length < 2 || timingIssue(points)) return null;
  const elapsed = points.at(-1)![2] - points.at(0)![2];
  if (!(elapsed > 0) || !Number.isFinite(elapsed)) return null;
  const hz = (points.length - 1) / elapsed;
  return Number.isFinite(hz) ? hz : null;
}

// Keep rates below one sample per second distinguishable, even on a
// multi-hour trace. Never round a valid positive rate to zero.
export function rateText(hz: number) {
  return hz < 1 ? String(Number(hz.toPrecision(3))) : hz.toFixed(1);
}

// Two-column legacy files have no timestamps. Plot the entire comparison by
// point number if even one trace cannot be placed on the common seconds axis.
export function needsPointIndex(traces: PlotTrace[], mode: PlotTrace["mode"]) {
  return traces.some(
    ({ points, mode: m }) =>
      m === mode &&
      points.length > 0 &&
      (points.length === 1
        ? points.at(0)![2] === 0 || !!timingIssue(points)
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
function resistance(
  source: Float64Array,
  voltage: Float64Array,
  current: Float64Array,
  j: number,
) {
  if (!j || j === source.length - 1) {
    const k = j ? j - 1 : 1;
    return k >= source.length ||
      source[j] === source[k] ||
      current[j] === current[k]
      ? NaN
      : (voltage[k] - voltage[j]) / (current[k] - current[j]);
  }
  const left = current[j] - current[j - 1],
    right = current[j + 1] - current[j];
  if (!left || !right || left < 0 !== right < 0) return NaN;
  if (
    source[j] === source[j - 1] ||
    source[j] === source[j + 1] ||
    source[j] < source[j - 1] !== source[j + 1] < source[j]
  )
    return NaN;
  // Unequal steps require the derivative of the local three-point quadratic.
  return (
    (right * ((voltage[j] - voltage[j - 1]) / left) +
      left * ((voltage[j + 1] - voltage[j]) / right)) /
    (left + right)
  );
}

// A held Time view has a fixed domain while the live Last N window advances.
// Keep one neighbour on each side so clipped line segments remain continuous.
export function timeWindow(
  points: Points,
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
      if (points.at(i)![2] < target) lo = i + 1;
      else hi = i;
    }
    return lo;
  }
  return {
    start: Math.max(0, lower(held.lo) - 1),
    end: Math.min(end, lower(held.hi) + 2),
  };
}

// Plain triple arrays are also accepted by the standalone plotting API.
// Desktop traces already hold columns and lend their buffers to the renderer.
function columns(points: Points) {
  if (!Array.isArray(points)) return points;
  const source = new Float64Array(points.length);
  const measured = new Float64Array(points.length);
  const elapsed = new Float64Array(points.length);
  for (let i = 0; i < points.length; i++) {
    source[i] = points[i][0];
    measured[i] = points[i][1];
    elapsed[i] = points[i][2];
  }
  return { source, measured, elapsed };
}

// Only synthetic indices and transformed ordinates need extra storage.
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
    previous?.view === view &&
    previous.useIndex === useIndex &&
    previous.trace.points === points &&
    previous.trace.mode === mode &&
    previous.start === start &&
    previous.x.length < end - start
      ? previous
      : undefined;
  const { source, measured, elapsed } = columns(points);
  const length = end - start;
  const indexed = view === "Time" && useIndex;
  const x = indexed
    ? extend(prefix?.x, length)
    : (view === "Time" ? elapsed : source).subarray(start, end);
  const y =
    view === "Linear" || view === "Time"
      ? measured.subarray(start, end)
      : extend(prefix?.y, length);
  const differential = view === "dV/dI";
  // A new neighbour changes the previous endpoint's one-sided derivative.
  // Resume from the last stable limits and recompute that one endpoint.
  const prior = differential ? prefix?.beforeLast : prefix?.limits;
  const limits = prior
    ? { ...prior }
    : { xl: Infinity, xh: -Infinity, yl: Infinity, yh: -Infinity };
  let beforeLast: Series["beforeLast"];
  const voltage = mode === "VOLT" ? source : measured;
  const current = mode === "VOLT" ? measured : source;
  let monotone = prefix?.monotone ?? true;
  const first = Math.max(0, (prefix?.x.length ?? 0) - (differential ? 1 : 0));
  for (let i = first; i < length; ++i) {
    const j = i + start;
    if (indexed) x[i] = j + 1;
    if (i && (x[i] === x[i - 1] || x[i] < x[i - 1] !== x[1] < x[0]))
      monotone = false;
    if (view === "Log")
      y[i] = measured[j] === 0 ? NaN : Math.log10(Math.abs(measured[j]));
    else if (view === "V/I")
      y[i] = current[j] === 0 ? NaN : voltage[j] / current[j];
    else if (differential) {
      if (i === length - 1) beforeLast = { ...limits };
      y[i] = resistance(source, voltage, current, j);
    }
    // Retain the source range even across undefined derivative or V/I values.
    if (!Number.isFinite(x[i])) continue;
    limits.xl = Math.min(limits.xl, x[i]);
    limits.xh = Math.max(limits.xh, x[i]);
    if (!Number.isFinite(y[i])) continue;
    limits.yl = Math.min(limits.yl, y[i]);
    limits.yh = Math.max(limits.yh, y[i]);
  }
  return {
    trace,
    x,
    y,
    start,
    monotone,
    limits,
    beforeLast,
    view,
    useIndex,
    extrema: prefix?.extrema,
  };
}

interface Range {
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

// A long monotone trace changes pixel scale as its history grows. Reuse
// extrema in finite blocks contained entirely in one pixel. Always inspect
// boundaries, gaps and the mutable last derivative sample individually.
const BLOCK = 64;
type Extrema = { pairs: Int32Array; blocks: number };
function blockExtrema(s: Series) {
  if (s.y.length < 65536 || (!s.monotone && s.limits.xl !== s.limits.xh))
    return;
  const { y } = s;
  const count = Math.floor((y.length - 1) / BLOCK);
  const cache = (s.extrema ??= { pairs: new Int32Array(count * 2), blocks: 0 });
  if (cache.pairs.length < count * 2) {
    const next = new Int32Array(Math.ceil(count * 1.25) * 2);
    next.set(cache.pairs);
    cache.pairs = next;
  }
  for (; cache.blocks < count; ++cache.blocks) {
    const start = cache.blocks * BLOCK;
    let low = start,
      high = start;
    for (let j = start; j < start + BLOCK; j++) {
      if (!Number.isFinite(y[j])) {
        low = -1;
        break;
      }
      if (y[j] < y[low]) low = j;
      if (y[j] > y[high]) high = j;
    }
    cache.pairs[2 * cache.blocks] = low;
    cache.pairs[2 * cache.blocks + 1] = high;
  }
  return cache.pairs;
}

// Min/max plus first and last of each consecutive pixel column, emitted in
// acquisition order. A turn in a sweep or an undefined point breaks a bucket.
export function envelope(
  series: Series,
  scale: (v: number) => number,
): number[] {
  const { x, y } = series;
  if (series.limits.yl === Infinity) return [];
  const pairs = blockExtrema(series);
  const result: number[] = [];
  // Keep the samples on both sides of each measured pause even when
  // the entire interval projects to a single screen column.
  const breaks =
    series.view === "Time" && series.trace.pauseEnds?.size
      ? [...series.trace.pauseEnds]
          .map((i) => i - series.start)
          .filter((i) => i > 0 && i < x.length)
      : [];
  let nextBreak = 0;
  let i = 0;
  while (i < x.length) {
    while (breaks[nextBreak] <= i) nextBreak++;
    const stop = breaks[nextBreak] ?? x.length;
    const first = i;
    const column = Math.floor(scale(x[i]));
    let low = i,
      high = i;
    ++i;
    if (Number.isFinite(y[first])) {
      while (
        i < stop &&
        Number.isFinite(y[i]) &&
        Math.floor(scale(x[i])) === column
      ) {
        if (
          pairs &&
          i % BLOCK === 0 &&
          i + BLOCK < stop &&
          Math.floor(scale(x[i + BLOCK - 1])) === column
        ) {
          const at = (i / BLOCK) * 2;
          const min = pairs[at],
            max = pairs[at + 1];
          if (min >= 0) {
            if (y[min] < y[low]) low = min;
            if (y[max] > y[high]) high = max;
            i += BLOCK;
            continue;
          }
        }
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
function units(unit: string, value: number) {
  const p =
    value && unit
      ? Math.min(4, Math.max(-5, Math.floor(Math.log10(Math.abs(value)) / 3)))
      : 0;
  return { unit: prefixes[p + 5] + unit, scale: 10 ** (3 * p) };
}

export function valueText(v: number, base: string, digits = 6) {
  const { unit, scale } = units(base, Number(v.toPrecision(digits)));
  return (
    String(Number((v / scale).toPrecision(digits))).replace("-", "−") +
    (unit ? " " + unit : "")
  );
}

interface Tick {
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
  // Two partial decades may contain only one power of ten. In that case
  // label actual magnitudes on the logarithmic grid, as for a deeper zoom.
  const decades = log && span >= 1.15 && Math.floor(hi) > Math.ceil(lo);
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
  // Keep the decimal point aligned across the whole axis, including
  // near-constant offsets. Derive precision from the grid order, avoiding
  // log10(0.09999999999999999) adding a spurious decimal place.
  const decimals =
    index || log
      ? 0
      : Math.max(
          0,
          Math.round(Math.log10(scale) - Math.log10(order)) +
            (grid === order * 2.5 ? 1 : grid === order * 10 ? -1 : 0),
        );
  // An endpoint such as 0.6 pA can be a single ulp below 6 × 0.1 pA.
  // Limit tolerance to a small fraction of a tick even at extreme zoom.
  const tolerance = Math.min(
    step * 1e-6,
    2 * Number.EPSILON * Math.max(Math.abs(lo), Math.abs(hi)),
  );
  const start = Math.ceil((lo - tolerance) / step);
  // Index iteration is bounded even when the span approaches machine precision.
  for (let i = 0; i <= count + 2; ++i) {
    const value = (start + i) * step;
    if (value > hi + tolerance) break;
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
    else if (decimals > 14 || Math.abs(value / scale) >= 1e6)
      label = String(Number((value / scale).toPrecision(15)));
    else label = (value / scale).toFixed(decimals);
    label = label.replaceAll("-", "−");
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
  if (index < 0 || !Number.isInteger(index)) return;
  const p = trace.points.at(index);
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

// Search in screen coordinates. A fixed horizontal window can miss the
// closest reading at a steep edge. A linked chart only has an x coordinate.
export function sampleAt(
  series: Series,
  extent: Extent,
  targetX: number,
  targetY: number | undefined,
  dx: number,
  dy: number,
) {
  const { x, y, monotone } = series;
  const first = monotone ? nearest(x, targetX) : 0;
  const pairs =
    monotone && targetY !== undefined ? blockExtrema(series) : undefined;
  let distance = Infinity,
    best = -1;
  function scan(start: number, step: number) {
    for (let i = start; i >= 0 && i < x.length; i += step) {
      const horizontal = ((targetX - x[i]) / dx) ** 2;
      if (monotone && horizontal > distance) break;
      // Reuse the envelope cache on long Time traces. A block can only
      // be skipped if even its nearest possible ordinate cannot win.
      if (pairs && targetY !== undefined) {
        const left = step > 0 ? i : i - BLOCK + 1;
        if (left >= 0 && left % BLOCK === 0 && left + BLOCK < x.length) {
          const at = (left / BLOCK) * 2;
          if (pairs[at] >= 0) {
            const lo = y[pairs[at]],
              hi = y[pairs[at + 1]];
            const gap = Math.max(0, lo - targetY, targetY - hi);
            if (
              lo > extent.y.hi ||
              hi < extent.y.lo ||
              horizontal + (gap / dy) ** 2 > distance
            ) {
              i += step * (BLOCK - 1);
              continue;
            }
          }
        }
      }
      if (
        x[i] >= extent.x.lo &&
        x[i] <= extent.x.hi &&
        y[i] >= extent.y.lo &&
        y[i] <= extent.y.hi
      ) {
        const d =
          horizontal +
          (targetY === undefined ? 0 : ((targetY - y[i]) / dy) ** 2);
        if (d < distance || (d === distance && i < best)) {
          distance = d;
          best = i;
        }
      }
      if (monotone && targetY === undefined) break;
    }
  }
  scan(first, monotone ? -1 : 1);
  if (monotone && targetY !== undefined) scan(first + 1, 1);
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
