import { test } from "node:test";
import assert from "node:assert/strict";
import { defaults, normalize, parse } from "../src/model.ts";
import { compareSettings, exactQuantity } from "../src/comparison.ts";

const record = (updates = {}) => ({ config: { ...defaults, ...updates } });
const diff = (left, right) => compareSettings(record(left), record(right));
const field = (result, label) => result.rows.find((r) => r.label === label);
const changes = (result) =>
  result.rows
    .filter((r) => r.status === "changed" && !r.identity)
    .map((r) => r.label);

test("count measurement differences separately from operator, device and hidden drafts", () => {
  const result = diff(
    {},
    {
      step: 0.005,
      device_name: "Device 02",
      operator: "Lab A",
      delay_s: 0,
      measure_range: 0.7,
      interval_s: 9,
      port: "unused",
      adaptive_segments: "disabled draft",
    },
  );
  assert.equal(result.differences, 1);
  assert.equal(result.unknown, 0);
  assert.deepEqual(changes(result), ["Step"]);
  assert.equal(field(result, "Step").left, "10 mV");
  assert.equal(field(result, "Step").right, "5 mV");
  assert.equal(field(result, "Device").status, "changed");
  assert.equal(field(result, "Operator").status, "changed");
  assert.equal(field(result, "Measure range").right, "Auto");
  assert.equal(field(result, "Interval"), undefined);
  assert.equal(field(result, "Sequence"), undefined);
  assert.equal(field(result, "Port"), undefined);
});
test("preserve close limits and physical units in both source directions", () => {
  const result = compareSettings(
    record(),
    normalize({ ...defaults, compliance: 0.0010000000000001 }),
  );
  assert.equal(result.differences, 1);
  assert.equal(field(result, "Compliance").left, "1 mA");
  assert.equal(field(result, "Compliance").right, "1.0000000000001 mA");
  assert.equal(exactQuantity(-5e-12, "A"), "-5 pA");
  assert.equal(exactQuantity(0, "V"), "0 V");
  assert.equal(exactQuantity(1.002, "V"), "1.002 V");
  for (const n of [
    1e-14, -2e-9, 5e-6, 0.0010000000000001, 0.7, 42, 2125, 6.53e6,
  ]) {
    assert.equal(parse(exactQuantity(n, "V"), "V"), n);
  }
  const actual = diff(
    {},
    { mode: "CURR", auto_measure_range: false, measure_range: 10 },
  );
  assert.equal(field(actual, "Measure range").right, "10 V");
  assert.equal(field(actual, "Compliance").right, "1 mV");
  assert.equal(field(actual, "Start").right, "-200 mA");
});
test("partial and changed CSV metadata never expose a guessed program or limit", () => {
  for (const trace of [
    { ...record(), knownSettings: ["mode", "device_name"] },
    { ...record(), configIssue: "Changed metadata" },
  ]) {
    const d = compareSettings(trace, defaults);
    assert.ok(d.unknown > 0);
    assert.equal(d.differences, 0);
    for (const key of [
      "Program",
      "Compliance",
      "Terminals",
      "Sense",
      "Delay",
      "Model",
      "Step",
      "Operator",
    ]) {
      assert.equal(field(d, key).left, "Unknown");
      assert.equal(field(d, key).status, "unknown");
    }
    assert.equal(field(d, "Source → measure").left, "V → A");
  }
});
test("profiles use only applicable settings and reflect Fast execution overrides", () => {
  const fast = {
    sweep_kind: "TIME",
    fast_acquisition: true,
    continuous_time: true,
  };
  const d = diff(fast, {
    ...fast,
    nplc: 5,
    delay_s: 4,
    interval_s: 123,
    start: 7,
    duration_s: 9,
    trigger_delay_s: 1,
  });
  assert.equal(d.differences, 0);
  assert.equal(field(d, "NPLC").left, "0.1");
  assert.equal(field(d, "Delay").right, "0 s");
  assert.equal(field(d, "Interval").right, "Best effort");
  const custom = { sweep_kind: "TIME", custom_acquisition: true };
  assert.deepEqual(
    changes(
      diff(custom, {
        ...custom,
        digital_filter_count: 15,
        trigger_delay_s: 5e-6,
      }),
    ),
    ["Trigger delay"],
  );
  assert.deepEqual(
    changes(
      diff(
        { ...custom, digital_filter: true },
        { ...custom, digital_filter: true, digital_filter_count: 15 },
      ),
    ),
    ["Filter count"],
  );
});
test("Adaptive compares only active sequence text and the relevant flags", () => {
  const adaptive = { sweep_kind: "ADAPTIVE" };
  assert.equal(
    diff(adaptive, { ...adaptive, adaptive_logic: "disabled", step: 123 })
      .differences,
    0,
  );
  const a = { ...adaptive, adaptive_segments: "" };
  const result = diff(a, {
    ...a,
    adaptive_logic: "values = [1, 2]",
    adaptive_remove_duplicates: false,
    hysteresis: true,
  });
  assert.deepEqual(changes(result), [
    "Sequence",
    "Remove duplicates",
    "Reverse",
  ]);
  assert.match(
    field(result, "Sequence").right,
    /Logic \(V\)\nvalues = \[1, 2\]/,
  );
});
test("fixed ranges require recorded values, and incomplete CSV fields cannot silently match", () => {
  const unknown = compareSettings(
    {
      ...record({ auto_measure_range: false }),
      knownSettings: ["mode", "auto_measure_range", "compliance"],
      configIssue: "Incomplete settings",
    },
    normalize({ ...defaults, compliance: 0.0001 }),
  );
  assert.deepEqual(changes(unknown), ["Compliance"]);
  assert.equal(unknown.differences, 1);
  assert.equal(field(unknown, "Measure range").left, "Unknown");
  assert.equal(field(unknown, "Source range").left, "Unknown");
  assert.equal(field(unknown, "Measure range").status, "unknown");
  const source = { mode: "CURR", debug: false };
  const fixed = diff(source, {
    ...source,
    debug_model: "unused",
    range_settle_delay_ms: 5,
    discard_after_range_change: 6,
    auto_source_range: false,
    source_range: 1e-4,
  });
  assert.deepEqual(changes(fixed), ["Source range"]);
  assert.equal(field(fixed, "Source range").right, "100 µA");
});
