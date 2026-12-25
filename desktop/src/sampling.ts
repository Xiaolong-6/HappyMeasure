import { hasSettings, measure, type Trace } from "./model.ts";

// Seconds throughout. No resampling, interpolation of readings or imputation.
export function sampling(
  times: Float64Array,
  pauses: ReadonlySet<number>,
  list = true,
) {
  const count = times.length - 1;
  if (count < 1 || !(times[0] >= 0)) return;
  const duration = times[count] - times[0];
  const rate = count / duration;
  if (!Number.isFinite(rate) || rate <= 0) return;
  const gaps = new Float64Array(count);
  let longest = 1,
    paused = 0;
  for (let i = 1; i <= count; i++) {
    const gap = times[i] - times[i - 1];
    if (!Number.isFinite(gap) || gap <= 0) return;
    gaps[i - 1] = gap;
    if (gap > gaps[longest - 1]) longest = i;
    if (pauses.has(i)) paused++;
  }
  gaps.sort();
  function percentile(p: number) {
    const x = (count - 1) * p,
      lo = Math.floor(x);
    return gaps[lo] + (x - lo) * (gaps[Math.ceil(x)] - gaps[lo]);
  }
  const median = percentile(0.5);
  let over2 = 0,
    over5 = 0;
  // Subtracting elapsed times perturbs both a gap and its median threshold.
  // Allow a few timestamp ulps, capped for unusually large time offsets.
  const resolution = Math.min(Number.EPSILON * times[count], 1e-8 * median);
  const twice = 2 * median + 4 * resolution;
  const fivefold = 5 * median + 8 * resolution;
  for (const gap of gaps) {
    if (gap > twice) over2++;
    if (gap > fivefold) over5++;
  }
  // Right endpoints are zero-based, matching the plot and pause marker indices.
  // Summaries omit the list. Only allocate enough for potential matches.
  const gap = (i: number) => times[i] - times[i - 1];
  const indices = new Uint32Array(
    list ? Math.min(count, over2 + paused + 1) : 0,
  );
  let n = 0;
  if (list) {
    for (let i = 1; i <= count; i++)
      if (gap(i) > twice || pauses.has(i) || i === longest) indices[n++] = i;
  }
  const rights = indices.subarray(0, n);
  rights.sort((a, b) => gap(b) - gap(a) || a - b);
  return {
    count,
    duration,
    rate,
    mean: duration / count,
    median,
    p95: percentile(0.95),
    p99: percentile(0.99),
    max: gaps[count - 1],
    longest,
    over2,
    over5,
    paused,
    rights,
  };
}

export type Snapshot = {
  elapsed: Float64Array;
  measured?: Float64Array;
  pauses: ReadonlySet<number>;
};
export function analyze({ elapsed, measured, pauses }: Snapshot) {
  const timing = sampling(elapsed, pauses, !measured);
  const readings = elapsed.length;
  let signal;
  if (measured) {
    if (measured.length !== readings || !readings)
      throw Error("Inconsistent reading count.");
    let min = Infinity,
      max = -Infinity,
      mean = 0,
      m2 = 0;
    for (let i = 0; i < readings; i++) {
      const n = measured[i];
      if (!Number.isFinite(n)) throw Error("Invalid reading.");
      min = Math.min(min, n);
      max = Math.max(max, n);
      const d = n - mean;
      mean += d / (i + 1);
      m2 += d * (n - mean);
    }
    const sigma = Math.sqrt(Math.max(0, m2) / readings);
    if (!Number.isFinite(mean) || !Number.isFinite(sigma))
      throw Error("Statistics outside numeric range.");
    signal = { min, max, mean, sigma };
  }
  return { readings, signal, timing };
}
export type Summary = ReturnType<typeof analyze>;

function cell(value: string | number | undefined) {
  if (typeof value !== "string") return value ?? "";
  // Keep formula-looking metadata literal in spreadsheet applications.
  const text = /^[\s\u0000-\u001f]*[=+@-]/.test(value) ? "'" + value : value;
  return '"' + text.replaceAll('"', '""') + '"';
}

export function summaryCsv(rows: Trace[], stats: Map<string, Summary>) {
  const header =
    "Trace,Name,Device,Comment,Program,State,Unit,Readings,Mean,Population_SD,Min,Max,Elapsed_basis,Span_s,Mean_rate_Sa_s,Mean_gap_s,Median_gap_s,P95_s,P99_s,Max_gap_s,Above_2x,Above_5x,Pause_intervals,Warning,Error";
  const lines = rows.map((t) => {
    const report = stats.get(t.id);
    if (!report?.signal || report.readings !== t.points.length)
      throw Error("Incomplete batch.");
    const { signal: s, timing: g } = report;
    const c = t.config;
    return [
      t.no,
      t.name,
      c.device_name,
      hasSettings(t, "operator") ? c.operator : undefined,
      hasSettings(t, "sweep_kind") ? c.sweep_kind : undefined,
      t.state,
      measure(c),
      report.readings,
      s.mean,
      s.sigma,
      s.min,
      s.max,
      t.elapsedBasis,
      g?.duration,
      g?.rate,
      g?.mean,
      g?.median,
      g?.p95,
      g?.p99,
      g?.max,
      g?.over2,
      g?.over5,
      g?.paused,
      t.warning,
      t.error,
    ]
      .map(cell)
      .join(",");
  });
  return [header, ...lines, ""].join("\r\n");
}
