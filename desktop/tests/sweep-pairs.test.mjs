import test from "node:test";
import assert from "node:assert/strict";
import { pairRow, pairSweeps, pairText } from "../src/sweepPairs.ts";
import { Samples } from "../src/samples.ts";

function sweep(x, mode = "VOLT", sweep_kind = "STEP") {
  const points = new Samples();
  points.append(x.map((v, i) => [v, 1 - i, i]));
  return { config: { mode, sweep_kind }, points };
}
test("a complete table includes both signed legs, unequal source grids, partial returns and each turning point once", async () => {
  for (const sign of [-1, 1]) {
    const t = sweep([0, 1, 2, 3, 2, 1.5].map((x) => sign * x));
    const pairs = await pairSweeps(t);
    assert.deepEqual([...pairs.forward], [1, 2, 0, 3, 4]);
    assert.deepEqual([...pairs.reverse], [0, 0, 6, 5, 0]);
    assert.equal(pairs.paired, 1);
    const match = pairRow(t, pairs, 3);
    assert.equal(match.delta, -2);
    assert.equal(match.x, 2 * sign);
    assert.equal(pairRow(t, pairs, 2).x, 1.5 * sign);
    assert.equal(pairRow(t, pairs, 4).delta, undefined);
  }
});
test("shared endpoints in repeated cycles never reuse readings, including in an unfinished final cycle", async () => {
  for (const sign of [-1, 1]) {
    const t = sweep([0, 1, 2, 1, 0, 1, 2, 1, 0, 1].map((x) => sign * x));
    const pairs = await pairSweeps(t);
    assert.equal(pairs.paired, 3);
    assert.deepEqual([...pairs.forward], [1, 2, 3, 0, 6, 7, 10]);
    assert.deepEqual([...pairs.reverse], [5, 4, 0, 9, 8, 0, 0]);
    assert.deepEqual([...pairs.cycle], [1, 1, 1, 2, 2, 2, 3]);
    const partial = await pairSweeps(
      sweep([0, 1, 2, 1, 0, 1, 2, 1].map((x) => sign * x)),
    );
    assert.deepEqual([...partial.reverse], [5, 4, 0, 8, 0]);
  }
});
test("CSV and TSV preserve each coordinate, original index, SI units, zeroes and signed differences", async () => {
  const t = sweep([0, 1, 2, 1 + Number.EPSILON, 0], "CURR");
  const p = await pairSweeps(t);
  const csv = pairText(t, p, ",");
  assert.equal(pairText(t, p, "\t"), csv.replaceAll(",", "\t"));
  assert.deepEqual(csv.trimEnd().split("\r\n"), [
    "Cycle,Source_A,Forward_V,Reverse_V,Reverse_minus_forward_V,Forward_sample,Reverse_sample,Forward_source_A,Reverse_source_A,Status",
    "1,0,1,-3,-4,1,5,0,0,Paired",
    "1,1,0,-2,-2,2,4,1,1.0000000000000002,Paired",
    "1,2,-1,,,3,,2,,Forward only",
  ]);
  const v = sweep([0, 1, 2, 1.00000000001, 0]);
  const pv = await pairSweeps(v);
  assert.equal(pv.paired, 1);
  assert.match(pairText(v, pv, ","), /Source_V,Forward_A,Reverse_A/);
  assert.match(
    pairText(v, pv, ","),
    /1,1.00000000001,,-2,,,4,,1.00000000001,Reverse only/,
  );
});
test("reject ambiguous boundaries, unsupported Time, unresolved opposite grids and irregular multi-cycle scans", async () => {
  const eps = Number.EPSILON;
  for (const x of [
    [0, 0],
    [0, 1, 2],
    [0, 1, 1, 0],
    [0, 1, 2, 1, 2, 1, 0],
    [0, 1, 0, 2, 0],
    [0, 1, 0, 2],
    [0, 1, 0, 1, -1],
    [1 - 3 * eps, 1 + 3 * eps, 2, 1],
    [1, 2, 1 + 3 * eps, 1 - 3 * eps],
  ]) {
    await assert.rejects(pairSweeps(sweep(x)));
  }
  await assert.rejects(pairSweeps(sweep([0, 1, 0], "VOLT", "TIME")));
});
test("large sweeps retain the full grid and allow cancellation before publishing any result", async () => {
  const n = 40000;
  const t = sweep(
    Array.from({ length: 2 * n + 1 }, (_, i) => n - Math.abs(i - n)),
  );
  const stop = new AbortController();
  const promise = pairSweeps(t, stop.signal);
  stop.abort();
  await assert.rejects(promise, { name: "AbortError" });
  const p = await pairSweeps(t);
  assert.equal(p.paired, n);
  assert.equal(p.forward.length, n + 1);
  assert.equal(p.reverse[0], n * 2 + 1);
  assert.equal(p.reverse.at(-1), 0);
});

test("every repeated-cycle sample belongs to exactly one row even on different outgoing and return grids", async () => {
  for (const sign of [-1, 1]) {
    const grid = (mask) =>
      [1, 2, 3, 4, 5].filter((_, i) => mask & (1 << i)).map((v) => sign * v);
    for (let a = 0; a < 32; a++)
      for (let b = 0; b < 32; b++) {
        const t = sweep([
          0,
          ...grid(a),
          6 * sign,
          ...grid(b).reverse(),
          0,
          ...grid(b),
          6 * sign,
          ...grid(a).reverse(),
          0,
        ]);
        const p = await pairSweeps(t);
        const samples = [...p.forward, ...p.reverse]
          .filter(Boolean)
          .sort((a, b) => a - b);
        assert.deepEqual(
          samples,
          Array.from({ length: t.points.length }, (_, i) => i + 1),
        );
        assert.equal(p.paired, 1 + 2 * grid(a & b).length);
        for (let i = 0; i < p.cycle.length; i++) {
          const row = pairRow(t, p, i);
          if (row.a && row.b) {
            assert.equal(row.a[0], row.b[0]);
            assert.equal(row.delta, row.b[1] - row.a[1]);
            assert.ok(row.f < row.r);
          }
        }
      }
  }
});

test("overflow leaves the signed readings intact and a stale index cannot export a partial table", async () => {
  const t = sweep([]);
  t.points.append([
    [0, -Number.MAX_VALUE, 0],
    [1, 0, 1],
    [0, Number.MAX_VALUE, 2],
  ]);
  const p = await pairSweeps(t);
  const csv = pairText(t, p, ",");
  assert.doesNotMatch(csv, /Infinity/);
  assert.match(csv, /Delta overflow/);
  t.points.append([[1, 0, 3]]);
  assert.throws(() => pairText(t, p, ","), /trace changed/);
});
