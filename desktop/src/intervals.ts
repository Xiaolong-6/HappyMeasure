import type { Samples } from "./samples";
import type { PauseEvent } from "./model";

// Called for traces with a validated, strictly increasing timeline.
// Keep the lifetime maximum, but bound the drawing to recent gaps.
const stats = new WeakMap<
  Samples,
  { next: number; max: number; right: number }
>();
const windowSize = 120;

export function intervals(p: Samples) {
  if (p.length < 2) return;
  let cache = stats.get(p);
  if (!cache || cache.next > p.length) {
    cache = { next: 1, max: 0, right: 1 };
    stats.set(p, cache);
  }
  const times = p.elapsed;
  while (cache.next < p.length) {
    const i = cache.next++;
    const gap = times[i] - times[i - 1];
    if (gap > cache.max) {
      cache.max = gap;
      cache.right = i;
    }
  }
  const recent = [];
  for (let i = Math.max(1, p.length - windowSize); i < p.length; i++) {
    recent.push(times[i] - times[i - 1]);
  }
  return {
    longest: cache.max,
    right: cache.right,
    recent,
    peak: Math.max(...recent),
  };
}

// Materialize once on completion or import. Pauses happen between
// transactions. Ignore clockless files, zero duration and pre-run events.
export function recordedPauseEnds(
  points: Samples,
  events?: PauseEvent[],
  basis?: string,
) {
  if (!events?.length || basis !== "wall_clock" || points.length < 2) return;
  const times = points.elapsed;
  // Equal timestamps suppress rates, but a nondecreasing timeline still
  // locates pauses. Search for the first reading at or after the pause end.
  if (times[0] < 0 || times.at(-1) === 0) return;
  for (let i = 1; i < times.length; i++) if (times[i] < times[i - 1]) return;
  const ends = new Set<number>();
  for (const { start_s, end_s } of events) {
    if (!(start_s < end_s)) continue;
    let lo = 0,
      hi = times.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (times[mid] < end_s) lo = mid + 1;
      else hi = mid;
    }
    if (lo > 0 && lo < times.length && start_s >= times[lo - 1]) ends.add(lo);
  }
  return ends;
}

export function gapText(seconds: number | undefined) {
  if (seconds === undefined) return "—";
  if (seconds >= 1) return seconds.toFixed(3) + " s";
  if (seconds < 1e-5) return (seconds * 1e6).toPrecision(3) + " µs";
  return (seconds * 1e3).toFixed(2) + " ms";
}

// Time-mode signal statistics are descriptive only. Recompute the same small
// window from original signed readings regardless of zoom or plot reduction.
export function recentSignal(p: Samples) {
  const values = p.measured;
  if (!values.length) return;
  const start = Math.max(0, values.length - windowSize);
  let min = values[start],
    max = min,
    mean = 0,
    m2 = 0;
  for (let i = start; i < values.length; i++) {
    const v = values[i];
    min = Math.min(min, v);
    max = Math.max(max, v);
    const delta = v - mean;
    mean += delta / (i - start + 1);
    m2 += delta * (v - mean);
  }
  const count = values.length - start;
  return {
    count,
    mean,
    sigma: Math.sqrt(Math.max(0, m2) / count),
    span: max - min,
  };
}
