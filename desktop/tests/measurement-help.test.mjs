import test from "node:test";
import assert from "node:assert/strict";
import { defaults, normalize } from "../src/model.ts";
import { exactQuantity } from "../src/comparison.ts";
import {
  complianceHelp,
  customHelp,
  durationHelp,
  duplicatesHelp,
  filterHelp,
  instrumentHelp,
  nplcHelp,
  profileHelp,
  quantityHelp,
  rangeHelp,
  segmentCell,
  sequenceHelp,
  verifyHelp,
} from "../src/help/measurement.ts";

test("NPLC shows aperture estimates for both line frequencies and refuses invalid drafts", () => {
  assert.equal(
    nplcHelp(1, false).detail,
    "1 NPLC ≈ 20 ms at 50 Hz · 16.7 ms at 60 Hz",
  );
  assert.match(
    nplcHelp(0.01, false).detail,
    /0\.2 ms at 50 Hz · 0\.167 ms at 60 Hz/,
  );
  assert.match(nplcHelp(10, false).detail, /200 ms at 50 Hz · 167 ms at 60 Hz/);
  const fast = normalize({
    ...defaults,
    sweep_kind: "TIME",
    fast_acquisition: true,
    nplc: 5,
  });
  const fixed = nplcHelp(fast.nplc, fast.fast_acquisition);
  assert.match(
    fixed.detail,
    /Fast.*0\.1 NPLC ≈ 2 ms at 50 Hz · 1\.67 ms at 60 Hz/,
  );
  assert.equal(quantityHelp(fixed, "", "0.1").detail, fixed.detail);
  for (const n of [NaN, Infinity, -1, 0, 10.1])
    assert.doesNotMatch(nplcHelp(n, false).detail, /NaN|Infinity|≈/);
});

test("help follows source direction and keeps draft units precise", () => {
  const amp = quantityHelp(
    complianceHelp("VOLT"),
    "A",
    exactQuantity(0.00000123456789, "A"),
  );
  const volt = quantityHelp(complianceHelp("CURR"), "V", exactQuantity(1, "V"));
  assert.equal(amp.title, "Current compliance");
  assert.match(amp.detail, /1\.23456789 µA .*Base unit A/);
  assert.match(amp.shortcut, /Shift\+Enter/);
  assert.equal(volt.title, "Voltage compliance");
  assert.match(volt.detail, /1 V .*Base unit V/);
  assert.match(rangeHelp(defaults).source.body, /voltage range/);
  const current = rangeHelp({ ...defaults, mode: "CURR" });
  assert.match(current.measure.body, /voltage range/);
  assert.match(current.source.body, /current range/);
  assert.match(current.discard.detail, /measuring current only/);
});

test("Fixed range hints distinguish physical scales and source directions", () => {
  const peer = {
    debug: false,
    model: "2425",
    currentRangesA: [10e-6, 1e-3, 3],
    voltageRangesV: [0.2, 2, 100],
  };
  const voltage = rangeHelp(defaults, peer);
  assert.match(voltage.source.detail, /Auto source.*200 mV, 2 V, 100 V/);
  assert.match(voltage.measure.detail, /Auto measure.*10 µA, 1 mA, 3 A/);
  const current = rangeHelp(
    { ...defaults, mode: "CURR", auto_measure_range: false },
    peer,
  );
  assert.match(current.source.detail, /10 µA, 1 mA, 3 A/);
  assert.match(current.measure.detail, /200 mV, 2 V, 100 V/);
  assert.doesNotMatch(current.measure.detail, /Auto/);
  assert.match(current.measure.body, /Compliance/);
  assert.doesNotMatch(
    rangeHelp(defaults, { ...peer, debug: true }).source.detail,
    /100 V/,
  );
});

test("timing explains scheduled, Fast and unbounded runs and disabled controls", () => {
  const scheduled = {
    ...defaults,
    sweep_kind: "TIME",
    duration_s: 3,
    interval_s: 5,
  };
  assert.match(durationHelp(scheduled).body, /one sample/);
  assert.match(
    durationHelp({ ...scheduled, fast_acquisition: true }).body,
    /paused/,
  );
  const unbounded = durationHelp({ ...scheduled, continuous_time: true });
  assert.match(unbounded.body, /Run until stopped/);
  assert.doesNotMatch(quantityHelp(unbounded, "s", "3 s").detail, /3 s/);
  for (const profile of ["Fast", "Custom"])
    assert.match(profileHelp(false)[profile].detail, /2401/);
  assert.match(profileHelp(true).Fast.body, /commanded bias/);
  assert.match(customHelp.measurement_only_read.body, /commanded/);
  assert.match(rangeHelp(scheduled).measure.detail, /Auto measure/);
  assert.match(
    rangeHelp({ ...scheduled, fast_acquisition: true }).settle.detail,
    /telemetry off/,
  );
  assert.match(filterHelp(false).detail, /Enable Digital filter/);
});

test("Adaptive help distinguishes adjacent repeats and preserves base-unit spreadsheet instructions", () => {
  assert.match(duplicatesHelp(true).body, /across segments/);
  assert.match(duplicatesHelp(false).body, /consecutive/);
  const start = segmentCell("Start", "A", "0.001");
  assert.equal(start.detail, "0.001 A");
  assert.match(start.body, /tab-separated/);
  assert.match(start.shortcut, /Alt/);
  assert.match(sequenceHelp(true).Rows.detail, /Text/);
});

test("instrument setup distinguishes discovery, verification and explicit output review", () => {
  assert.match(instrumentHelp.detect.body, /without opening/);
  assert.match(verifyHelp(false).detail, /available serial port/);
  assert.match(verifyHelp(true).detail, /review/);
  assert.match(instrumentHelp.automatic.body, /never starts/);
});
