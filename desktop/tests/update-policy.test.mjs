import test from "node:test";
import assert from "node:assert/strict";
import { normalizePreferences } from "../src/model.ts";
import { nextUpdateCheck, updateBlocker } from "../src/updatePolicy.ts";

test("automatic checks respect the daily interval and recover from a damaged date or clock change", () => {
  const now = 1760000000000;
  const day = 86400000;
  assert.equal(nextUpdateCheck(now, now), day);
  assert.equal(nextUpdateCheck(now - day + 1, now), 1);
  assert.equal(nextUpdateCheck(now - day, now), 0);
  for (const bad of [null, 0, "1", NaN, {}, now + 1, Infinity, -1])
    assert.equal(nextUpdateCheck(bad, now), 0);
  assert.equal(normalizePreferences({}).autoUpdates, true);
  assert.equal(normalizePreferences({ autoUpdates: false }).autoUpdates, false);
  assert.equal(normalizePreferences({ autoUpdates: false }).autoBackup, true);
});

test("installation requires idle controls, no unresolved output and no pending traces", () => {
  const idle = {
    active: "",
    busy: false,
    starting: "",
    outputFault: false,
    output: null,
    recovery: { pending: [] },
  };
  assert.equal(updateBlocker(idle), "");
  assert.equal(updateBlocker({ ...idle, device: {}, output: false }), "");
  for (const state of [
    { active: "r" },
    { starting: "s" },
    { busy: true },
    { incomplete: {} },
    { outputFault: true },
    { output: true },
    { device: {} },
    { recovery: { pending: [{}] } },
  ])
    assert.ok(updateBlocker({ ...idle, ...state }), JSON.stringify(state));
});
