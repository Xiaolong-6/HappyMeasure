import test from "node:test";
import assert from "node:assert/strict";
import { recordedPauseEnds } from "../src/intervals.ts";
import { Samples } from "../src/samples.ts";
import {
  analyze,
  recordedPauses,
  sampling,
  summaryCsv,
} from "../src/sampling.ts";
import { defaults } from "../src/model.ts";

test("sampling computes percentiles from all elapsed intervals without moving timestamps", () => {
  const times = Float64Array.of(7, 8, 18, 21, 23);
  const old = times.slice();
  const g = sampling(times, new Set([3, 4]));
  assert.deepEqual(times, old);
  assert.equal(g.count, 4);
  assert.equal(g.rate, 4 / 16);
  assert.equal(g.duration, 16);
  assert.equal(g.mean, 4);
  assert.equal(g.median, 2.5);
  assert.ok(Math.abs(g.p95 - 8.95) < 1e-12);
  assert.ok(Math.abs(g.p99 - 9.79) < 1e-12);
  assert.equal(g.max, 10);
  assert.equal(g.longest, 2);
  assert.equal(g.over2, 1);
  assert.equal(g.over5, 0);
  assert.equal(g.paused, 2);
  assert.deepEqual([...g.rights], [2, 3, 4]);
});

test("strict thresholds, ties, only actual pause indices and no duplicate endpoints", () => {
  const times = Float64Array.of(0, 1, 2, 3, 4, 5, 7, 12, 18, 24);
  const g = sampling(times, new Set([0, 5, 8, 11]));
  assert.equal(g.median, 1);
  assert.equal(g.longest, 8);
  assert.equal(g.over2, 3);
  assert.equal(g.over5, 2);
  assert.equal(g.paused, 2);
  assert.deepEqual([...g.rights], [8, 9, 7, 5]);
  const pair = sampling(Float64Array.of(5, 6), new Set());
  assert.deepEqual([...pair.rights], [1]);
  assert.equal(pair.p99, 1);
  assert.equal(pair.over2, 0);
});

test("invalid or unrepresentable timelines suppress timing, never fill gaps", () => {
  for (const times of [
    [],
    [3],
    [0, 0],
    [0, 1, 1],
    [0, 2, 1],
    [-1, 0],
    [NaN, 1],
    [0, Infinity],
    [0, Number.MIN_VALUE],
  ])
    assert.equal(sampling(Float64Array.from(times), new Set()), undefined);
  const result = analyze({
    elapsed: Float64Array.of(0, 0),
    measured: Float64Array.of(-3, 1),
    pauses: new Set(),
  });
  assert.equal(result.timing, undefined);
  assert.deepEqual(result.signal, { min: -3, max: 1, mean: -1, sigma: 2 });
});

test("batch summaries do not keep large interval lists and reject inconsistent signal data", () => {
  const input = {
    elapsed: Float64Array.of(1, 2, 3, 4, 13),
    pauses: new Set([4]),
  };
  const r = analyze({ ...input, measured: Float64Array.of(5, 5, 5, 5, 5) });
  assert.equal(r.signal.sigma, 0);
  assert.equal(r.timing.over5, 1);
  assert.equal(r.timing.paused, 1);
  assert.equal(r.timing.rights.length, 0);
  assert.throws(
    () => analyze({ ...input, measured: Float64Array.of(3) }),
    /count/,
  );
  assert.throws(
    () => analyze({ ...input, measured: Float64Array.of(3, 3, NaN, 3, 3) }),
    /Invalid/,
  );
  assert.throws(
    () =>
      analyze({ ...input, measured: Float64Array.of(1e308, -1e308, 0, 0, 0) }),
    /range/,
  );
});

test("summary export preserves signed readings, trace scope, unknown settings and escaped labels", () => {
  const trace = {
    id: "trace",
    no: "01",
    name: '=-1,"label"',
    config: {
      ...defaults,
      mode: "CURR",
      device_name: "Diode",
      operator: "\t+1",
    },
    state: "error",
    error: "Run stopped",
    points: { length: 2 },
  };
  const info = analyze({
    elapsed: Float64Array.of(0, 0),
    measured: Float64Array.of(-3, 1),
    pauses: new Set(),
  });
  const stats = new Map([[trace.id, info]]);
  const csv = summaryCsv([trace], stats);
  assert.match(
    csv,
    /^Trace,Name,Device,Comment,Program,State,Unit,Readings,Mean,Population_SD,Min,Max,/,
  );
  assert.ok(csv.includes('"\'=-1,""label"""'));
  assert.ok(csv.includes('"\'\t+1","STEP","error","V",2,-1,2,-3,1,'));
  assert.ok(csv.endsWith('"Run stopped"\r\n'));
  const plain = summaryCsv(
    [{ ...trace, knownSettings: [], name: "Test", config: { ...defaults } }],
    stats,
  );
  assert.ok(plain.includes(',,"error","A",2,-1,2,-3,1,'));
  assert.equal(
    plain.split("\r\n")[1].split(",").length,
    plain.split("\r\n")[0].split(",").length,
  );
  assert.throws(() => summaryCsv([trace], new Map()), /Incomplete/);
  assert.throws(
    () => summaryCsv([{ ...trace, points: { length: 3 } }], stats),
    /Incomplete/,
  );
});

test("filtering pause intervals recomputes every metric and keeps original Locate endpoints", () => {
  const elapsed = Float64Array.of(0, 40, 41, 42, 48, 49, 80, 81, 87, 100);
  const old = elapsed.slice();
  const pauses = new Set([1, 6, 9]);
  const { timing, unpaused } = analyze({ elapsed, pauses });
  assert.equal(timing.count, 9);
  assert.equal(timing.paused, 3);
  assert.equal(timing.duration, 100);
  assert.equal(timing.median, 6);
  assert.deepEqual([...timing.rights], [1, 6, 9]);
  assert.equal(unpaused.count, 6);
  assert.equal(unpaused.paused, 0);
  assert.equal(unpaused.duration, 16);
  assert.equal(unpaused.rate, 6 / 16);
  assert.equal(unpaused.mean, 16 / 6);
  assert.equal(unpaused.median, 1);
  assert.equal(unpaused.p95, 6);
  assert.equal(unpaused.p99, 6);
  assert.equal(unpaused.over2, 2);
  assert.equal(unpaused.over5, 2);
  assert.equal(unpaused.max, 6);
  assert.equal(unpaused.longest, 4);
  assert.deepEqual([...unpaused.rights], [4, 8]);
  assert.deepEqual(elapsed, old);
  assert.deepEqual([...pauses], [1, 6, 9]);
});

test("filtered gaps never invent a rate or bridge an invalid timeline", () => {
  const pauses = new Set([1, 2]);
  const allPaused = analyze({ elapsed: Float64Array.of(1, 2, 3), pauses });
  assert.equal(allPaused.timing.paused, 2);
  assert.equal(allPaused.unpaused, undefined);
  for (const times of [
    [1, 1, 2],
    [1, 0, 2],
    [1, NaN, 2],
  ])
    assert.equal(
      sampling(Float64Array.from(times), new Set([1]), true, true),
      undefined,
    );
  const one = analyze({
    elapsed: Float64Array.of(0, 1e-10, 1e10),
    pauses: new Set([2]),
  });
  assert.equal(one.unpaused.count, 1);
  assert.equal(one.unpaused.duration, 1e-10);
  assert.deepEqual([...one.unpaused.rights], [1]);
  // An excluded tail must not inflate the rounding tolerance of earlier gaps.
  const tail = analyze({
    elapsed: Float64Array.of(0, 1, 2, 3, 5.000000001, 1e16),
    pauses: new Set([5]),
  });
  assert.equal(tail.unpaused.over2, 1);
});

test("several recorded events can share a gap and stay distinct in a full summary CSV", () => {
  const points = new Samples();
  points.append([
    [0, 1, 1],
    [0, 2, 2],
    [0, 3, 5],
  ]);
  const pauseEvents = [
    { start_s: 2, end_s: 2.5 },
    { start_s: 3, end_s: 4 },
    { start_s: 4, end_s: 4 },
    { start_s: 5.5, end_s: 6 },
  ];
  const trace = {
    id: "p",
    no: "01",
    name: "Test",
    config: defaults,
    points,
    pauseEvents,
    elapsedBasis: "wall_clock",
    pauseEnds: recordedPauseEnds(points, pauseEvents, "wall_clock"),
  };
  assert.deepEqual(recordedPauses(trace), { events: 3, intervals: 1 });
  const report = analyze({
    elapsed: points.elapsed,
    measured: points.measured,
    pauses: trace.pauseEnds,
  });
  assert.equal(report.unpaused, undefined);
  assert.equal(report.timing.rate, 0.5);
  const stats = new Map([[trace.id, report]]);
  const columns = (row) => {
    const [names, values] = summaryCsv([row], stats)
      .split("\r\n")
      .map((line) => line.split(","));
    return Object.fromEntries(names.map((name, i) => [name, values[i]]));
  };
  const result = columns(trace);
  assert.equal(result.Pause_events, "3");
  assert.equal(result.Pause_intervals, "1");
  assert.equal(result.Span_s, "4");
  const unknown = columns({
    ...trace,
    elapsedBasis: "unknown",
    pauseEnds: undefined,
  });
  assert.equal(unknown.Pause_events, "3");
  assert.equal(unknown.Pause_intervals, "");
});
