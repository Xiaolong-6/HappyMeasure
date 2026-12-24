import type { Samples } from "./samples";

// Called for traces with a validated, strictly increasing timeline.
// Keep the lifetime maximum, but bound the drawing to recent gaps.
const stats = new WeakMap<Samples, { next: number; max: number }>();
const windowSize = 120;

export function intervals(p: Samples) {
  if (p.length < 2) return;
  let cache = stats.get(p);
  if (!cache || cache.next > p.length) {
    cache = { next: 1, max: 0 };
    stats.set(p, cache);
  }
  const times = p.elapsed;
  while (cache.next < p.length) {
    const i = cache.next++;
    cache.max = Math.max(cache.max, times[i] - times[i - 1]);
  }
  const recent = [];
  for (let i = Math.max(1, p.length - windowSize); i < p.length; i++) {
    recent.push(times[i] - times[i - 1]);
  }
  return { longest: cache.max, recent, peak: Math.max(...recent) };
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
