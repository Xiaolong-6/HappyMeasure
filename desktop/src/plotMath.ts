// Inputs are always SI values in acquisition order. Projection and reduction never
// mutate them. Preserve index correspondence through discontinuities (NaN).
export type XYPoint = [number, number, number];
export type PlotView = "Linear" | "Log" | "V/I" | "dV/dI" | "Time";
export interface PlotTrace {
  id: string;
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
}

export function project(
  trace: PlotTrace,
  view: PlotView,
  lastN: number,
  useIndex = false,
): Series {
  const { points, mode } = trace;
  const start =
    view === "Time" && lastN > 0
      ? Math.max(0, points.length - Math.floor(lastN))
      : 0;
  const x = new Float64Array(points.length - start);
  const y = new Float64Array(x.length);
  const v = mode === "VOLT" ? 0 : 1;
  const a = 1 - v;
  let monotone = true;
  for (let i = 0; i < x.length; ++i) {
    const j = i + start;
    const point = points[j];
    x[i] = view === "Time" ? (useIndex ? j + 1 : point[2]) : point[0];
    if (i && (x[i] === x[i - 1] || x[i] < x[i - 1] !== x[1] < x[0]))
      monotone = false;
    if (view === "Log")
      y[i] = point[1] === 0 ? NaN : Math.log10(Math.abs(point[1]));
    else if (view === "V/I") y[i] = point[a] === 0 ? NaN : point[v] / point[a];
    else if (view === "dV/dI") {
      // Central difference, with one-sided differences at the ends.
      const l = points[Math.max(0, j - 1)];
      const r = points[Math.min(points.length - 1, j + 1)];
      const di = r[a] - l[a];
      y[i] = di === 0 ? NaN : (r[v] - l[v]) / di;
    } else y[i] = point[1];
  }
  return { trace, x, y, start, monotone };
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
  const extra = (hi - lo) * ratio || (log ? 0.5 : Math.abs(lo) * 0.05 || 1);
  return { lo: lo - extra, hi: hi + extra };
}

export function bounds(series: Series[], view: PlotView): Extent | null {
  let xl = Infinity,
    xh = -Infinity,
    yl = Infinity,
    yh = -Infinity;
  for (const { x, y } of series) {
    for (let i = 0; i < x.length; i++) {
      if (!Number.isFinite(x[i]) || !Number.isFinite(y[i])) continue;
      xl = Math.min(xl, x[i]);
      xh = Math.max(xh, x[i]);
      yl = Math.min(yl, y[i]);
      yh = Math.max(yh, y[i]);
    }
  }
  return xl === Infinity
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
  const { unit, scale } = units(base, v);
  return (
    String(Number((v / scale).toPrecision(6))).replace("-", "−") +
    (unit ? " " + unit : "")
  );
}

export interface Tick {
  value: number;
  label: string;
}
export function axis(range: Range, base: string, count: number, log = false) {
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
  const step = decades
    ? Math.ceil(raw)
    : ([1, 2, 2.5, 5, 10].find((n) => n * order >= raw) ?? 10) * order;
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
    ticks.push({ value, label: label.replace("-", "−") });
  }
  return { unit, ticks };
}
