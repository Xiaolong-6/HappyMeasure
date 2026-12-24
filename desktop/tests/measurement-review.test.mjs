import test from "node:test";
import assert from "node:assert/strict";
import {
  defaults,
  estimate,
  hasSettings,
  normalizePreferences,
  prefs,
  shownSettings,
  timingRows,
} from "../src/model.ts";
import { rateText, sampleRate } from "../src/plotMath.ts";
import { compareSettings } from "../src/comparison.ts";

test("startup isolates invalid preference fields without overriding valid choices", () => {
  for (const raw of [
    null,
    1,
    [],
    "bad",
    { columns: null },
    { columns: {} },
    { columns: [null, "Invalid"] },
  ]) {
    assert.deepEqual(normalizePreferences(raw), prefs);
  }
  assert.deepEqual(
    normalizePreferences({
      columns: ["Source", "Source", null, "Removed", "Points"],
      dark: true,
      autoBackup: "false",
      record: false,
      markers: 1,
      openPanel: true,
      lastN: 1307,
      scale: 85,
      refresh: 250,
      font: "Segoe UI",
      ignored: true,
    }),
    {
      ...prefs,
      columns: ["Source", "Points"],
      dark: true,
      record: false,
      openPanel: true,
      lastN: 1307,
      scale: 85,
      refresh: 250,
      font: "Segoe UI",
    },
  );
  assert.deepEqual(
    normalizePreferences({
      columns: [],
      dark: "yes",
      markers: 0,
      openPanel: [],
      autoBackup: false,
      lastN: Infinity,
      scale: 0,
      refresh: -50,
      font: "  ",
    }),
    { ...prefs, columns: [], autoBackup: false },
  );
  assert.deepEqual(
    normalizePreferences({
      lastN: 1.2,
      scale: 200,
      refresh: 1e6,
      font: { name: "Verdana" },
    }),
    prefs,
  );
  assert.deepEqual(
    normalizePreferences({ lastN: 0, refresh: 100, scale: 125 }),
    { ...prefs, lastN: 0, refresh: 100, scale: 125 },
  );
});

test("the saved Operator column becomes Comment exactly once", () => {
  for (const columns of [
    ["Operator", "Source"],
    ["Operator", "Comment", "Source"],
  ]) {
    assert.deepEqual(normalizePreferences({ columns }).columns, [
      "Comment",
      "Source",
    ]);
  }
});

const timed = {
  ...defaults,
  sweep_kind: "TIME",
  duration_s: 3,
  interval_s: 1.2,
};
test("scheduled time uses only the engine's last slot while Fast uses duration", () => {
  assert.equal(estimate(timed, 3, 2.4), "Last at 2.4 s");
  assert.equal(estimate(timed, 3), "—");
  assert.equal(estimate({ ...timed, interval_s: 5 }, 1, 0), "One sample");
  assert.equal(estimate({ ...timed, fast_acquisition: true }, null), "3 s");
  assert.equal(
    estimate({ ...timed, continuous_time: true }, null),
    "Until stopped",
  );
  const rows = Object.fromEntries(
    timingRows(timed, undefined, { total: 3, lastScheduledS: 2.4 }),
  );
  assert.equal(rows.Duration, "3 s");
  assert.equal(rows["Last scheduled read"], "2.4 s");
});

test("Time review includes explicit continuous mode and all active custom controls", () => {
  const custom = {
    ...timed,
    continuous_time: true,
    custom_acquisition: true,
    trigger_delay_s: 0.03,
    digital_filter: true,
    digital_filter_count: 7,
  };
  const rows = Object.fromEntries(timingRows(custom));
  assert.equal(rows.Duration, "Until stopped");
  assert.equal(rows.Interval, "1.2 s");
  assert.equal(rows["Trigger delay"], "30 ms");
  assert.equal(rows["Digital filter"], "On");
  assert.equal(rows["Filter count"], "7");
  assert.equal(rows["Read measure only"], "On");
  assert.equal(rows["Set each sample"], "Off");
  assert.equal(rows["Range telemetry"], "Off");
  const partial = {
    config: custom,
    knownSettings: ["sweep_kind", "continuous_time", "custom_acquisition"],
  };
  const limited = Object.fromEntries(timingRows(custom, partial));
  assert.equal(limited.Duration, "Until stopped");
  assert.equal(limited.Interval, "Unknown");
  assert.equal(limited["Trigger delay"], "Unknown");
  assert.equal(limited["Filter count"], undefined);
  assert.equal(limited["Digital filter"], "Unknown");
});

test("untrusted and partial metadata never promote placeholder settings", () => {
  for (const t of [
    { config: timed, configIssue: "Changed metadata" },
    { config: timed, knownSettings: ["sweep_kind"] },
  ]) {
    assert.equal(hasSettings(t, "constant_value"), false);
    const shown = shownSettings(timed, t);
    assert.equal(shown.route, "Unknown");
    assert.equal(shown.nplc, "Unknown");
    assert.equal(shown.limit, "Unknown");
    assert.equal(shown.range[1], "Unknown");
  }
});

test("Fast imports retain recorded timing in comparisons with current profile", () => {
  const legacy = { ...timed, fast_acquisition: true, nplc: 5, delay_s: 0.2 };
  const trace = { config: legacy, loadedFrom: "CSV" };
  const result = compareSettings(trace, legacy);
  const changes = result.rows.filter((row) => row.status === "changed");
  assert.deepEqual(
    changes.map(({ label, left, right }) => [label, left, right]),
    [
      ["NPLC", "5", "0.1"],
      ["Delay", "200 ms", "0 s"],
    ],
  );
  assert.equal(shownSettings(legacy, trace).nplc, "5");
  assert.match(
    Object.fromEntries(timingRows(legacy, trace))["Fast timing"],
    /unverified/,
  );
  const partial = {
    ...trace,
    knownSettings: ["sweep_kind", "fast_acquisition"],
  };
  const rows = compareSettings(partial, legacy).rows;
  assert.equal(rows.find(({ label }) => label === "NPLC").left, "Unknown");
  assert.equal(rows.find(({ label }) => label === "Delay").left, "Unknown");
});

test("slow positive rates stay visible while normal rates retain a decimal", () => {
  const hz = sampleRate([
    [3, 1e-6, 0],
    [3, 2e-6, 60],
    [3, 3e-6, 120],
  ]);
  assert.equal(rateText(hz), "0.0167");
  assert.ok(Number(rateText(1e-10)) > 0);
  assert.equal(rateText(1), "1.0");
  assert.equal(rateText(125.253), "125.3");
});
