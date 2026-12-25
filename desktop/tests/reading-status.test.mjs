import test from "node:test";
import assert from "node:assert/strict";
import { readingStatus } from "../src/readingStatus.ts";
import { defaults, storageState } from "../src/model.ts";
const testTrace = {
  state: "running",
  config: { ...defaults, sweep_kind: "TIME" },
};
const fresh = {
  overflow: 0,
  invalid: 0,
  consecutiveSkipped: 0,
  lastValidAgeS: 0,
};

test("a fresh poll cannot make a skipped reading live", () => {
  const readings = {
    ...fresh,
    overflow: 120,
    consecutiveSkipped: 120,
    lastValidAgeS: null,
  };
  const t = { ...testTrace, readings };
  assert.match(readingStatus(t).note, /Overflow × 120.*No valid reading/);
  readings.lastValidAgeS = 4.4;
  assert.ok(readingStatus(t).historical);
  assert.match(readingStatus(t).note, /Last valid reading 4.4 s ago/);
  assert.deepEqual(
    readingStatus({ ...t, readings: { ...fresh, invalid: 1 } }),
    {
      historical: false,
      note: "Invalid × 1",
    },
  );
});

test("pause, scheduled intervals and a backlogged display are not meter faults", () => {
  const t = { ...testTrace, readings: { ...fresh, lastValidAgeS: 6 } };
  assert.ok(readingStatus(t).historical);
  assert.equal(readingStatus({ ...t, state: "paused" }).note, "");
  assert.equal(
    readingStatus({ ...t, config: { ...t.config, interval_s: 10 } }).note,
    "",
  );
  assert.ok(
    readingStatus({ ...t, catchingUp: true, readings: fresh }).historical,
  );
  assert.equal(
    storageState({ state: "completed", backupPending: true }),
    "Saving",
  );
});
