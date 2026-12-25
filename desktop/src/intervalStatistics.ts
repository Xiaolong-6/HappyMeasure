import type { Samples } from "./samples";

// Inclusive acquisition indices. The cursor's signed B − A delta remains
// separate from these statistics, which always follow acquisition order.
export type Region = {
  first: number;
  last: number;
  mean: number;
  meanRoundoff?: number;
};

export function overlaps(a: Region, b: Region) {
  return a.first <= b.last && b.first <= a.last;
}

export function crossesPause(r: Region, ends?: ReadonlySet<number>) {
  if (ends)
    for (const right of ends)
      if (right > r.first && right <= r.last) return true;
  return false;
}

function finite(n: number) {
  return Number.isFinite(n) ? n : null;
}

export function photoResponse(dark: Region, light: Region) {
  if (overlaps(dark, light)) return;
  const delta = light.mean - dark.mean;
  return {
    delta: finite(delta),
    percent:
      Math.abs(dark.mean) <= (dark.meanRoundoff ?? 0)
        ? null
        : finite((delta / dark.mean) * 100),
  };
}

// Read the published columns directly, including samples outside Last N.
// Live appends cannot change either endpoint. Yield and check cancellation
// between chunks so inspecting an overnight run never monopolizes the bench.
export async function intervalStats(
  points: Samples,
  a: number,
  b: number,
  signal?: AbortSignal,
) {
  const first = Math.min(a, b),
    last = Math.max(a, b);
  if (
    !Number.isInteger(first) ||
    !Number.isInteger(last) ||
    first < 0 ||
    last >= points.length ||
    signal?.aborted
  )
    return;
  const count = last - first + 1;
  const source = points.source,
    values = points.measured,
    times = points.elapsed;
  let min = Infinity,
    max = -Infinity,
    sourceMin = Infinity,
    sourceMax = -Infinity;
  let sum = 0,
    correction = 0,
    magnitude = 0;
  let mean = 0,
    m2 = 0,
    tMean = 0,
    t2 = 0,
    covariance = 0;
  let validTime = times[first] >= 0;
  const block = 32768;
  for (let start = first; start <= last; start += block) {
    if (start > first) {
      await new Promise<void>((resume) => setTimeout(resume, 0));
      if (signal?.aborted) return;
    }
    const stop = Math.min(start + block, last + 1);
    for (let i = start; i < stop; i++) {
      const n = i - first + 1;
      const v = values[i];
      if (!Number.isFinite(v)) return;
      min = Math.min(min, v);
      max = Math.max(max, v);
      sourceMin = Math.min(sourceMin, source[i]);
      sourceMax = Math.max(sourceMax, source[i]);
      // Neumaier summation keeps cancellation in a zero-centered dark
      // signal from turning the running mean's residue into a denominator.
      const next = sum + v;
      correction +=
        Math.abs(sum) >= Math.abs(v) ? sum - next + v : v - next + sum;
      sum = next;
      magnitude += Math.abs(v);
      // Online centered moments avoid differencing two large raw sums.
      const dy = v - mean;
      mean += dy / n;
      m2 += dy * (v - mean);
      const t = times[i] - times[first];
      if (!Number.isFinite(t) || (n > 1 && times[i] <= times[i - 1]))
        validTime = false;
      const dt = t - tMean;
      tMean += dt / n;
      t2 += dt * (t - tMean);
      covariance += dt * (v - mean);
    }
  }
  const average = (sum + correction) / count;
  if (!Number.isFinite(mean) || !Number.isFinite(average)) return;
  const duration = validTime ? times[last] - times[first] : null;
  return {
    first,
    last,
    count,
    mean: average,
    // Scale with the unsigned readings so even very small, well-resolved
    // nonzero dark means remain usable. This is purely a roundoff guard.
    meanRoundoff: 4 * Number.EPSILON * (magnitude / count),
    sourceMin,
    sourceMax,
    min,
    max,
    sigma: finite(Math.sqrt(Math.max(0, m2) / count)),
    span: finite(max - min),
    duration,
    rate: duration ? finite((count - 1) / duration) : null,
    drift:
      duration && Number.isFinite(t2) && t2 > 0
        ? finite(covariance / t2)
        : null,
  };
}

export type IntervalResult = NonNullable<
  Awaited<ReturnType<typeof intervalStats>>
>;
