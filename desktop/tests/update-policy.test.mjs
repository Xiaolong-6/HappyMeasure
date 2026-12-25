import test from "node:test";
import assert from "node:assert/strict";
import { normalizePreferences } from "../src/model.ts";
import {
  nextUpdateCheck,
  readHistory,
  updateBlocker,
  versionLabel,
} from "../src/updatePolicy.ts";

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

test("update history accepts only bounded dates and applicable feed versions", () => {
  const now = 1760000000000;
  const feed = { version: "1.2.0-beta.25", seenAt: now - 500 };
  const failed = { checkedAt: now, status: "failed", feed };
  assert.deepEqual(
    readHistory(now, { ...failed, notes: "ignored", installable: true }, now),
    failed,
  );
  assert.deepEqual(readHistory(now, { ...failed, checkedAt: now - 100 }, now), {
    checkedAt: now,
    feed,
  });
  for (const bad of [null, 0, "1", NaN, {}, now + 1, Infinity, -1])
    assert.deepEqual(readHistory(bad, failed, now), { checkedAt: 0 });
  for (const damaged of [
    null,
    "x",
    { status: "constructor" },
    { feed: { ...feed, version: 123 } },
    { feed: { ...feed, version: "wrong" } },
    { feed: { ...feed, seenAt: now + 1 } },
  ])
    assert.deepEqual(readHistory(now, damaged, now), { checkedAt: now });
  assert.equal(versionLabel("1.2.0-beta.25"), "1.2b25");
  assert.equal(versionLabel("1.2.3-beta.1"), "1.2.3b1");
  assert.equal(versionLabel("1.2.0"), "1.2");
  assert.equal(versionLabel("1.2.3"), "1.2.3");
});
