import { measure, source, type Trace } from "./model.ts";
import { sameSource } from "./plotTools.ts";

// Only store indices into the original readings. One-based sample numbers
// leave zero available for a missing reading on either leg.
export type SweepPairs = {
  forward: Uint32Array;
  reverse: Uint32Array;
  cycle: Uint32Array;
  paired: number;
};

const unclear =
  "Repeated or indistinguishable sources make the legs ambiguous.";
const irregular =
  "Multiple sweeps must return to the same start and turn at the same source.";
const yieldToBench = () => new Promise<void>((resume) => setTimeout(resume, 0));

// A reversal belongs to the leg that reached it. Never reuse that sample
// on a second leg or in a second cycle. Merge each pair of monotone legs in
// the initial sweep direction, including unmatched readings on either grid.
export async function pairSweeps(
  t: Trace,
  signal?: AbortSignal,
): Promise<SweepPairs> {
  signal?.throwIfAborted();
  const x = t.points.source;
  if (t.config.sweep_kind === "TIME" || x.length < 3)
    throw Error("Choose a sweep with forward and reverse readings.");
  const forward = new Uint32Array(x.length);
  const reverse = new Uint32Array(x.length);
  const cycle = new Uint32Array(x.length);
  const sign = Math.sign(x[1] - x[0]);
  let start = 0,
    turn = -1,
    firstTurn = -1,
    current = 1,
    count = 0,
    paired = 0;
  for (let i = 1; i <= x.length; i++) {
    if (i % 32768 === 0) {
      await yieldToBench();
      signal?.throwIfAborted();
    }
    if (i < x.length) {
      if (
        !Number.isFinite(x[i - 1]) ||
        !Number.isFinite(x[i]) ||
        sameSource(x[i - 1], x[i])
      )
        throw Error(unclear);
      const outbound = Math.sign(x[i] - x[i - 1]) === sign;
      if (turn < 0 && !outbound) {
        turn = i - 1;
        if (firstTurn < 0) firstTurn = turn;
        else if (!sameSource(x[turn], x[firstTurn])) throw Error(irregular);
      }
      if (turn < 0 || !outbound) continue;
      if (!sameSource(x[i - 1], x[0])) throw Error(irregular);
    } else {
      if (firstTurn < 0)
        throw Error("The recorded source never reversed direction.");
      // A stopped final cycle may end partway through either leg.
      if (current > 1) {
        const bound = turn < 0 ? x[firstTurn] : x[0];
        if (
          (x[i - 1] - bound) * sign * (turn < 0 ? 1 : -1) > 0 &&
          !sameSource(x[i - 1], bound)
        )
          throw Error(irregular);
      }
      if (turn < 0) turn = i - 1;
    }
    let a = start,
      b = i - 1;
    while (a <= turn || b > turn) {
      if (count && count % 32768 === 0) {
        await yieldToBench();
        signal?.throwIfAborted();
      }
      cycle[count] = current;
      if (a <= turn && b > turn && sameSource(x[a], x[b])) {
        // Machine-roundoff equality is not transitive. Do not select one
        // of two records when both could match the same opposite sample.
        if (
          (a < turn && sameSource(x[a + 1], x[b])) ||
          (b > turn + 1 && sameSource(x[a], x[b - 1]))
        )
          throw Error(unclear);
        forward[count] = ++a;
        reverse[count] = b-- + 1;
        paired++;
      } else if (a <= turn && (b <= turn || sign * (x[a] - x[b]) < 0))
        forward[count] = ++a;
      else reverse[count] = b-- + 1;
      count++;
    }
    current++;
    start = i;
    turn = -1;
  }
  return {
    forward: forward.subarray(0, count),
    reverse: reverse.subarray(0, count),
    cycle: cycle.subarray(0, count),
    paired,
  };
}

export function pairRow(t: Trace, pairs: SweepPairs, i: number) {
  const f = pairs.forward[i],
    r = pairs.reverse[i];
  const a = f ? t.points.at(f - 1) : undefined;
  const b = r ? t.points.at(r - 1) : undefined;
  const delta = a && b ? b[1] - a[1] : undefined;
  return {
    cycle: pairs.cycle[i],
    f,
    r,
    a,
    b,
    x: a?.[0] ?? b![0],
    delta: delta !== undefined && Number.isFinite(delta) ? delta : undefined,
  };
}

// The native generic save bridge encodes this report as a byte array.
// Bound memory before crossing it. Never emit a truncated comparison.
export function pairText(t: Trace, pairs: SweepPairs, separator: "," | "\t") {
  if (pairs.paired + pairs.cycle.length !== t.points.length)
    throw Error("The trace changed. Reopen Analysis to compare all readings.");
  const x = source(t.config),
    y = measure(t.config);
  const lines = [
    [
      "Cycle",
      "Source_" + x,
      "Forward_" + y,
      "Reverse_" + y,
      "Reverse_minus_forward_" + y,
      "Forward_sample",
      "Reverse_sample",
      "Forward_source_" + x,
      "Reverse_source_" + x,
      "Status",
    ].join(separator),
  ];
  let size = lines[0].length + 2;
  for (let i = 0; i < pairs.cycle.length; i++) {
    const { cycle, a, b, delta, f, r, x } = pairRow(t, pairs, i);
    const status = !a
      ? "Reverse only"
      : !b
        ? "Forward only"
        : delta === undefined
          ? "Delta overflow"
          : "Paired";
    const line = [
      cycle,
      x,
      a?.[1],
      b?.[1],
      delta,
      f || "",
      r || "",
      a?.[0],
      b?.[0],
      status,
    ].join(separator);
    size += line.length + 2;
    if (size > 16 * 1024 * 1024)
      throw Error(
        "Comparison exceeds 16 MiB. Use Readings CSV for the original samples.",
      );
    lines.push(line);
  }
  return lines.join("\r\n") + "\r\n";
}
