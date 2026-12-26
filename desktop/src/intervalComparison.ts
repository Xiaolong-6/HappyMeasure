import { timingIssue, valueText } from "./plotMath.ts";
import { hasSettings, routineStop, type Trace } from "./model.ts";
import {
  intervalStats,
  crossesPause,
  type IntervalResult,
} from "./intervalStatistics.ts";
import { csvCell } from "./sampling.ts";

type Pins = { id: string; a: number; b: number };
export type IntervalWindow = {
  ref: Trace;
  start: number;
  end: number;
};

export function timeRecord(t: Trace) {
  return hasSettings(t, "sweep_kind") && t.config.sweep_kind === "TIME";
}

export function referenceWindow(t: Trace, pins: Pins) {
  if (
    t.id !== pins.id ||
    !timeRecord(t) ||
    timingIssue(t.points) ||
    !Number.isInteger(pins.a) ||
    !Number.isInteger(pins.b)
  )
    return;
  const times = t.points.elapsed;
  const start = times[Math.min(pins.a, pins.b)];
  const end = times[Math.max(pins.a, pins.b)];
  if (start < end) return { ref: t, start, end };
}

// Closed bounds on the stored elapsed seconds. Never choose a nearest
// reading outside the interval, re-zero a trace, or synthesize endpoints.
function bound(times: Float64Array, value: number, after: boolean) {
  let lo = 0,
    hi = times.length;
  while (lo < hi) {
    const mid = lo + Math.floor((hi - lo) / 2);
    if (times[mid] < value || (after && times[mid] === value)) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export type IntervalRow = {
  t: Trace;
  stats?: IntervalResult;
  note: string;
};

// Keep short separations visible late in a multi-hour recording.
export function timeLabels(start: number, end: number) {
  const format = (t: number) =>
    t >= 1000 ? Number(t.toPrecision(10)) + " s" : valueText(t, "s", 8);
  const a = format(start),
    b = format(end);
  return a === b && start !== end ? [start + " s", end + " s"] : [a, b];
}

// Selection survives a backup status refresh. Ask for explicit inclusion
// again if the record gains a warning after the user checked it.
export function selectedInterval(
  row: IntervalRow,
  choices?: ReadonlyMap<string, string>,
) {
  return (
    !!row.stats &&
    (choices ? choices.get(row.t.id) === row.note : !row.note && row.t.visible)
  );
}

export async function matchInterval(
  t: Trace,
  window: IntervalWindow,
  signal?: AbortSignal,
): Promise<IntervalRow> {
  const { start, end, ref } = window;
  const skip = (note: string) => ({ t, note });
  if (signal?.aborted) return skip("Cancelled");
  if (!timeRecord(t)) return skip("Not a Time trace");
  if (t.recovering || ["running", "paused", "stopping"].includes(t.state))
    return skip("Incomplete trace");
  if (t.mode !== ref.mode) return skip("Different source mode");
  if (!t.points.length) return skip("No readings");
  const issue = timingIssue(t.points);
  if (issue) return skip(issue);
  const times = t.points.elapsed;
  const first = bound(times, start, false),
    last = bound(times, end, true) - 1;
  if (last < first) return skip("No samples in window");
  const stats = await intervalStats(t.points, first, last, signal);
  if (!stats) return skip(signal?.aborted ? "Cancelled" : "Invalid readings");
  const notes: string[] = [];
  if (times[0] > start || times[times.length - 1] < end)
    notes.push("Partial window");
  if (stats.count === 1) notes.push("Single reading");
  if (t.elapsedBasis !== "wall_clock" || ref.elapsedBasis !== "wall_clock")
    notes.push("Check time basis");
  if (
    crossesPause(stats, t.pauseEnds) ||
    (t.elapsedBasis === "wall_clock" &&
      t.pauseEvents?.some(
        (p) => p.start_s < p.end_s && p.start_s < end && p.end_s > start,
      ))
  )
    notes.push("Recorded pause");
  if (stats.sourceMin !== stats.sourceMax) notes.push("Source varies");
  if (t.error || t.state === "error") notes.push("Run error");
  else if (!routineStop(t) && (t.warning || t.state === "stopped"))
    notes.push("Check run");
  if (t.backupError) notes.push("Backup failed");
  return { t, stats, note: notes.join(" · ") };
}

export function intervalCsv(window: IntervalWindow, rows: IntervalRow[]) {
  const header =
    "Reference_trace,Window_start_s,Window_end_s,Trace,Name,Device,Comment,State,Elapsed_basis,Source_unit,Source_min,Source_max,Unit,First_sample,Last_sample,First_s,Last_s,Samples,Duration_s,Mean,Population_SD,Peak_to_peak,Minimum,Maximum,Drift_per_s,Mean_rate_Sa_s,Review,Warning,Error,Backup_error";
  const lines = rows.map(({ t, stats: s, note }) => {
    if (!s || t.mode !== window.ref.mode || s.last >= t.points.length)
      throw Error("Incomplete comparison.");
    const seconds = t.points.elapsed;
    return [
      window.ref.no,
      window.start,
      window.end,
      t.no,
      t.name,
      t.config.device_name,
      hasSettings(t, "operator") ? t.config.operator : undefined,
      t.state,
      t.elapsedBasis,
      t.mode === "VOLT" ? "V" : "A",
      s.sourceMin,
      s.sourceMax,
      t.mode === "VOLT" ? "A" : "V",
      s.first + 1,
      s.last + 1,
      seconds[s.first],
      seconds[s.last],
      s.count,
      s.duration,
      s.mean,
      s.sigma,
      s.span,
      s.min,
      s.max,
      s.drift,
      s.rate,
      note,
      t.warning,
      t.error,
      t.backupError,
    ]
      .map(csvCell)
      .join(",");
  });
  return [header, ...lines, ""].join("\r\n");
}
