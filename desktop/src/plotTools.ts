import { parse } from "./model.ts";
import {
  type PlotTrace,
  type Series,
  type Extent,
  valueText,
  nearest,
  timeWindow,
} from "./plotMath.ts";

type Field = { name: string; unit: string; base: string; log?: boolean };
export interface Rulers {
  x: Field;
  y: Field;
  extent: Extent;
}

// Unqualified numbers follow the units printed on the plotted rulers.
// A typed SI unit overrides the scale, but never the dimension.
function axisNumber(input: string, field: Field) {
  const text = input.trim();
  if (!/[0-9.AVsΩ]$/.test(text)) return NaN;
  return parse(/[AVsΩ]$/.test(text) ? text : text + field.unit, field.base);
}
export function axisDefaults({ x, y, extent }: Rulers) {
  function pair(r: Extent["x"], field: Field) {
    const scale = axisNumber("1", field);
    const values = [r.lo, r.hi].map((v) => (field.log ? 10 ** v : v) / scale);
    for (let n = 9; n <= 15; n += 2) {
      const labels = values.map((v) => String(Number(v.toPrecision(n))));
      if (labels[0] !== labels[1]) return labels;
    }
    return values.map(String);
  }
  return [...pair(extent.x, x), ...pair(extent.y, y)];
}

export function readBounds(rulers: Rulers, fields: string[]): Extent | string {
  const initial = axisDefaults(rulers);
  const out = {} as Extent;
  for (const key of ["x", "y"] as const) {
    const field = rulers[key],
      before = rulers.extent[key];
    const values = (["lo", "hi"] as const).map((edge, i) => {
      const j = (key === "x" ? 0 : 2) + i;
      if (fields[j] === initial[j]) return before[edge];
      const value = axisNumber(fields[j], field);
      return field.log ? Math.log10(value) : value;
    });
    const [lo, hi] = values;
    if (!Number.isFinite(lo) || !Number.isFinite(hi))
      return field.log
        ? "Enter positive magnitudes for the log axis."
        : "Enter valid " +
            field.name.toLowerCase() +
            " limits" +
            (field.unit ? " in " + field.unit : "") +
            ".";
    if (hi <= lo) return field.name + " maximum must exceed its minimum.";
    const span = hi - lo;
    if (
      !Number.isFinite(span) ||
      span / 1e6 === 0 ||
      span <= 4 * Number.EPSILON * Math.max(Math.abs(lo), Math.abs(hi))
    )
      return "Choose a resolvable " + field.name.toLowerCase() + " range.";
    out[key] = { lo, hi };
  }
  return out;
}

export type TimeJump = { id: string; a: number; b: number };
// Focus the two actual timestamps even if Last N has already scrolled past.
// A mixed timeline falls back to one-based sample numbers for every trace.
export function intervalBounds(
  trace: PlotTrace,
  jump: TimeJump,
  index: boolean,
): Extent | null {
  if (
    trace.id !== jump.id ||
    jump.a < 0 ||
    jump.b !== jump.a + 1 ||
    !Number.isInteger(jump.a)
  )
    return null;
  const a = trace.points.at(jump.a),
    b = trace.points.at(jump.b);
  if (!a || !b) return null;
  const from = index ? jump.a + 1 : a[2],
    to = index ? jump.b + 1 : b[2];
  if (!(to > from)) return null;
  const side = (to - from) * 0.35;
  const before = Math.max(0, jump.a - 3),
    after = Math.min(trace.points.length - 1, jump.b + 3);
  const x = {
    lo: Math.min(from - side, index ? before + 1 : trace.points.at(before)![2]),
    hi: Math.max(to + side, index ? after + 1 : trace.points.at(after)![2]),
  };
  // A long pause may put hundreds of neighbouring points in the held
  // region. Fit to that whole region once, without rescaling on later polls.
  const { start, end } = timeWindow(trace.points, 0, index, x);
  const measured = Array.isArray(trace.points) ? null : trace.points.measured;
  let lo = Infinity,
    hi = -Infinity;
  for (let i = start; i < end; i++) {
    const v = measured ? measured[i] : trace.points.at(i)![1];
    lo = Math.min(lo, v);
    hi = Math.max(hi, v);
  }
  const pad = (hi - lo) * 0.12 || Math.abs(lo) * 0.05 || 1;
  if (![lo - pad, hi + pad, x.lo, x.hi].every(Number.isFinite)) return null;
  return {
    x,
    y: { lo: lo - pad, hi: hi + pad },
  };
}

export type ProbeAnchor = { id: string; index: number; x: number };
export function sameSource(a: number, b: number) {
  return (
    Number.isFinite(a) &&
    Number.isFinite(b) &&
    (a === b ||
      Math.abs(a - b) <=
        4 * Number.EPSILON * Math.max(Math.abs(a), Math.abs(b)))
  );
}
// An equal abscissa on the other curve is required. Never infer a branch
// from the source trace's array position, nor interpolate between steps.
function corresponding(s: Series, source: number) {
  if (s.monotone) {
    const i = nearest(s.x, source);
    if (!sameSource(s.x[i], source)) return -1;
    if (sameSource(s.x[i - 1], source) || sameSource(s.x[i + 1], source))
      return -2;
    return i;
  }
  let at = -1;
  for (let i = 0; i < s.x.length; i++) {
    if (!sameSource(s.x[i], source)) continue;
    if (at !== -1) return -2;
    at = i;
  }
  return at;
}

export type SweepFilter = "Both" | "Forward" | "Reverse";
type Leg = Exclude<SweepFilter, "Both">;

// Source order is authoritative, even for partial and imported runs.
// Cache only an append-only prefix per trace, never a copy of the points.
type Geometry = { checked: number; sign: number; turn: number };
const paths = new WeakMap<PlotTrace["points"], Geometry>();

// Positive = index of a single turn, 0 = one way, -1 = ambiguous.
export function sweepTurn(
  trace: PlotTrace & { config?: { sweep_kind?: string } },
) {
  if (trace.config?.sweep_kind === "TIME") return -1;
  const p = trace.points;
  let path = paths.get(p);
  if (!path || path.checked > p.length) {
    path = { checked: 0, sign: 0, turn: 0 };
    paths.set(p, path);
  }
  if (path.turn < 0 || path.checked === p.length) return path.turn;
  const source = Array.isArray(p) ? null : p.source;
  for (let i = Math.max(1, path.checked); i < p.length; i++) {
    const a = source ? source[i - 1] : p.at(i - 1)![0];
    const b = source ? source[i] : p.at(i)![0];
    const sign = Math.sign(b - a);
    if (
      !Number.isFinite(a) ||
      !Number.isFinite(b) ||
      sameSource(a, b) ||
      (path.turn && sign !== path.sign)
    ) {
      path.turn = -1;
      break;
    }
    if (path.sign && sign !== path.sign) path.turn = i - 1;
    path.sign = sign;
  }
  path.checked = p.length;
  return path.turn;
}

// Each leg has its own searchable source grid. A single measured
// turning point belongs to Forward only.
function legs(s: Series) {
  const turn = sweepTurn(s.trace);
  if (turn < 0) return [];
  if (!turn) return [s];
  const split = turn + 1;
  const part = (start: number, end?: number): Series => ({
    ...s,
    monotone: true,
    start,
    x: s.x.subarray(start, end),
    y: s.y.subarray(start, end),
  });
  return [part(0, split), part(split)];
}

// A 25 mV grid need not share its midpoint with a 10 mV grid. Try a
// bounded neighbourhood around the midpoint before showing unmatched rows.
// Only use this for the first placement. Explicit picks always stay put.
export function initialComparison(
  series: Series[],
  centre: number,
  visible: (x: number, y: number) => boolean,
  sweeps = false,
) {
  const grids = (sweeps ? series.flatMap(legs) : series).filter(
    (s) => s.monotone && s.x.length,
  );
  if (!grids.length) return;
  const s = grids.reduce((a, b) => (a.x.length <= b.x.length ? a : b));
  const mid = nearest(s.x, centre);
  let best: { s: Series; i: number } | undefined;
  let score = 0,
    distance = Infinity;
  for (let offset = 0; offset <= Math.min(24, s.x.length - 1); offset++) {
    for (const i of offset ? [mid - offset, mid + offset] : [mid]) {
      if (i < 0 || i >= s.x.length || !visible(s.x[i], s.y[i])) continue;
      const gap = Math.abs(s.x[i] - centre);
      if (score === grids.length && gap >= distance) continue;
      let matches = 1;
      for (const row of grids) {
        if (row !== s && Number.isFinite(row.y[corresponding(row, s.x[i])]))
          matches++;
      }
      if (matches > score || (matches === score && gap < distance)) {
        best = { s, i };
        score = matches;
        distance = gap;
      }
    }
    if (score === grids.length) break;
  }
  return best;
}

export function probeRows(
  series: Series[],
  anchor: ProbeAnchor,
  unit: string,
  filter?: SweepFilter,
) {
  function row(s: Series, leg?: Leg, missing?: string) {
    const t = s.trace;
    const i = missing
      ? -1
      : !leg && t.id === anchor.id
        ? anchor.index - s.start
        : corresponding(s, anchor.x);
    const y = s.y[i];
    const label =
      missing ??
      (i === -2
        ? "Repeated X"
        : i < 0
          ? "No sample"
          : !Number.isFinite(y)
            ? "Undefined"
            : null);
    const value = label
      ? null
      : s.view === "Log"
        ? Math.abs(t.points.at(i + s.start)![1])
        : y;
    return {
      id: t.id,
      no: t.no ?? t.id,
      name: t.name,
      color: t.color,
      index: i < 0 ? undefined : i + s.start,
      y,
      text: label ?? valueText(value!, unit, 9),
      value,
      source: s.x[i],
      leg,
      change: null as number | null,
    };
  }
  return series.flatMap((s) => {
    if (!filter || s.view !== "Linear") return [row(s)];
    const [out, back] = legs(s);
    if (!out) {
      // Preserve the deliberately picked sample in Both. Never classify
      // plateaus, multiple cycles or Time readbacks as a particular leg.
      return [filter === "Both" ? row(s) : row(s, undefined, "Unclear leg")];
    }
    const a = row(out, "Forward");
    if (filter === "Forward" || (!back && filter === "Both")) return [a];
    if (!back) return [row(s, "Reverse", "No return")];
    const b = row(back, "Reverse");
    if (filter === "Reverse") return [b];
    if (
      a.value !== null &&
      b.value !== null &&
      sameSource(a.source, b.source) &&
      Number.isFinite(b.value - a.value)
    )
      b.change = b.value - a.value;
    return [a, b];
  });
}

// Tab-separated SI values. Keep both the selected X and the actual
// recorded coordinate to expose numeric round-off at the matching limit.
export function sweepTable(
  rows: ReturnType<typeof probeRows>,
  x: number,
  unit: string,
) {
  const source = unit === "A" ? "V" : "A";
  return [
    [
      "Trace",
      "Leg",
      "Sample",
      "Selected (" + source + ")",
      "Recorded (" + source + ")",
      "Reading (" + unit + ")",
      "Reverse - Forward (" + unit + ")",
      "Status",
    ],
    ...rows.map((r) => [
      r.no,
      r.leg ?? "Unclassified",
      r.index === undefined ? "" : r.index + 1,
      x,
      r.source,
      r.value,
      r.change,
      r.value === null ? r.text : "",
    ]),
  ]
    .map((cells) => cells.join("\t"))
    .join("\n");
}
