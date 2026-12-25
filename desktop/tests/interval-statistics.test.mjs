import test from "node:test";
import assert from "node:assert/strict";
import { Samples } from "../src/samples.ts";
import {
  intervalStats,
  crossesPause,
  photoResponse,
} from "../src/intervalStatistics.ts";

function points(times, values) {
  const p = new Samples();
  p.append(times.map((time, i) => [123, values[i], time]));
  return p;
}

test("interval endpoints are inclusive and ordered by acquisition, without source or neighboring samples", async () => {
  const p = points([0, 5, 6, 9, 10], [999, -7, -5, 1, 999]);
  const s = await intervalStats(p, 3, 1);
  assert.deepEqual(s, await intervalStats(p, 1, 3));
  assert.equal(s.count, 3);
  assert.equal(s.first, 1);
  assert.equal(s.last, 3);
  assert.equal(s.min, -7);
  assert.equal(s.max, 1);
  assert.equal(s.span, 8);
  assert.equal(s.duration, 4);
  assert.equal(s.rate, 0.5);
  assert.ok(Math.abs(s.mean + 11 / 3) < 1e-14);
  assert.ok(Math.abs(s.sigma - Math.sqrt(104 / 9)) < 1e-14);
  assert.ok(Math.abs(s.drift - 2) < 1e-14);
});

test("linear drift is the least-squares slope against actual timestamps", async () => {
  const s = await intervalStats(
    points([1e9, 1e9 + 1, 1e9 + 4], [0, 2e-12, 0]),
    0,
    2,
  );
  assert.ok(Math.abs(s.drift + 2e-12 / 13) < 1e-25);
  assert.equal(s.rate, 0.5);
});

test("a single sample has no rate or slope and invalid timelines suppress time statistics", async () => {
  const p = points([0, 3, 3, 9], [-2, 5, -4, 1]);
  assert.equal(await intervalStats(p, 0, -1), undefined);
  assert.equal(await intervalStats(p, 0, 4), undefined);
  assert.equal(await intervalStats(p, 1.5, 2), undefined);
  const single = await intervalStats(p, 0, 0);
  assert.equal(single.mean, -2);
  assert.equal(single.sigma, 0);
  assert.equal(single.duration, 0);
  assert.equal(single.drift, null);
  assert.equal(single.rate, null);
  for (const times of [
    [0, 0, 1],
    [0, 4, 3],
    [-1, 0, 2],
  ]) {
    const s = await intervalStats(points(times, [-5, 1, -2]), 0, 2);
    assert.equal(s.mean, -2);
    assert.equal(s.drift, null);
    assert.equal(s.duration, null);
    assert.equal(s.rate, null);
  }
  assert.equal(
    await intervalStats(points([0, 1], [1e308, -1e308]), 0, 1),
    undefined,
  );
});

test("only a pause boundary between the selected readings counts", () => {
  const ends = new Set([3, 5]),
    s = { first: 3, last: 4, mean: 0 };
  assert.equal(crossesPause(s, ends), false);
  assert.equal(crossesPause({ ...s, last: 5 }, ends), true);
  assert.equal(crossesPause({ ...s, first: 2 }, ends), true);
  assert.equal(crossesPause(s), false);
});

test("signed light minus dark, zero denominators and shared endpoints", () => {
  const dark = { first: 5, last: 8, mean: -2 },
    light = { first: 0, last: 4, mean: -3 };
  assert.deepEqual(photoResponse(dark, light), { delta: -1, percent: 50 });
  assert.deepEqual(photoResponse({ ...dark, mean: 0 }, light), {
    delta: -3,
    percent: null,
  });
  assert.deepEqual(photoResponse({ ...dark, mean: Number.MIN_VALUE }, light), {
    delta: -3,
    percent: null,
  });
  assert.equal(photoResponse(dark, { ...light, last: 5 }), undefined);
});

test("long intervals yield, cancel cleanly and retain the original inclusive range after growth", async () => {
  const p = new Samples();
  p.append(
    Array.from({ length: 65537 }, (_, i) => [
      0,
      i === 32768 ? -100 : 0,
      i / 10,
    ]),
  );
  const controller = new AbortController();
  const canceled = intervalStats(p, 0, 65536, controller.signal);
  controller.abort();
  assert.equal(await canceled, undefined);
  const started = intervalStats(p, 0, 65536);
  p.append([[0, 99, 6554]]);
  const s = await started;
  assert.equal(s.count, 65537);
  assert.equal(s.span, 100);
  assert.equal(s.max, 0);
  assert.ok(Math.abs(s.mean + 100 / 65537) < 1e-15);
});
