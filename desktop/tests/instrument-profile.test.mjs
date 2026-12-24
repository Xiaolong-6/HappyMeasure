import test from "node:test";
import assert from "node:assert/strict";
import { defaults } from "../src/model.ts";
import {
  verifiedProfile,
  readProfile,
  routing,
  disarm,
  storeProfile,
} from "../src/instrumentProfile.ts";

const serial = {
  ...defaults,
  debug: false,
  port: "COM3",
  baud_rate: 38400,
  terminal: "FRON",
  sense_mode: "4W",
};
const reply = {
  label: "Keithley 2401 · COM3",
  debug: false,
  fast: true,
  identityKey: "a2".repeat(32),
};
const approved = verifiedProfile(serial, reply, true);

test("A saved connection cannot restore the measurement program or bypass output review", () => {
  const edited = {
    ...approved,
    start: 9,
    compliance: 9,
    device_name: "Injected",
    confirmHardware: true,
    output_off_after_run: false,
  };
  const restored = readProfile(edited);
  assert.deepEqual(restored, approved);
  assert.deepEqual({ ...defaults, ...routing(restored) }, serial);
  assert.equal(approved.identityKey, reply.identityKey);
});

test("An invalid profile cannot trigger automatic verification", () => {
  for (const change of [
    { version: 0 },
    { autoVerify: "yes" },
    { debug: 0 },
    { port: "" },
    { terminal: "F" },
    { baud_rate: "38400" },
    { baud_rate: 115200 },
    { sense_mode: "X" },
  ]) {
    assert.equal(readProfile({ ...approved, ...change }), undefined);
  }
  for (const key of [
    undefined,
    "",
    true,
    "short",
    "f".repeat(63),
    "g".repeat(64),
  ]) {
    assert.equal(
      readProfile({ ...approved, identityKey: key }).autoVerify,
      false,
    );
    assert.equal(
      verifiedProfile(serial, { ...reply, identityKey: key }, true).autoVerify,
      false,
    );
  }
});

test("Manual verification or disconnect removes automatic permission and the saved identity", () => {
  const manual = verifiedProfile(serial, reply, false);
  assert.deepEqual(manual, disarm(approved));
  assert.equal(manual.autoVerify, false);
  assert.equal(manual.identityKey, undefined);
  assert.deepEqual(routing(manual), routing(approved));
  const simulator = verifiedProfile(defaults, { ...reply, debug: true }, false);
  assert.equal(simulator.autoVerify, true);
  assert.equal(simulator.identityKey, undefined);
  assert.equal(disarm(simulator).autoVerify, false);
});

test("Storage quota failure cannot leave the old port authorized", () => {
  const stored = new Map([["hm:instrument", JSON.stringify(approved)]]);
  const prior = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  try {
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: {
        removeItem: (key) => stored.delete(key),
        setItem: () => {
          throw Error("quota");
        },
      },
    });
    assert.equal(storeProfile(disarm(approved)), false);
    assert.equal(stored.has("hm:instrument"), false);
  } finally {
    if (prior) Object.defineProperty(globalThis, "localStorage", prior);
    else delete globalThis.localStorage;
  }
});
