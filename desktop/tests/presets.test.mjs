import test from "node:test";
import assert from "node:assert/strict";
import { defaults, readPresets, savePresets } from "../src/model.ts";

test("damaged presets cannot invalidate valid choices or overwrite the original text", () => {
  const data = new Map();
  globalThis.localStorage = {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
  };
  const key = "hm:presets";
  const valid = { name: "Good", config: defaults };
  for (const raw of ["{}", "{", "null", "[null]"]) {
    data.set(key, raw);
    const { items, damaged } = readPresets();
    assert.deepEqual(items, []);
    assert.ok(damaged);
    assert.ok(savePresets([valid]));
    assert.ok([...data.values()].includes(raw));
  }
  const bad = [
    { compliance: null },
    { terminal: "UNKNOWN" },
    { mode: "" },
    { device_name: {} },
    { output_off_after_run: false },
  ];
  data.set(
    key,
    JSON.stringify([
      valid,
      ...bad.map((delta) => ({
        name: "Bad",
        config: { ...defaults, ...delta },
      })),
    ]),
  );
  assert.deepEqual(readPresets().items, [valid]);
  const before = data.get(key);
  globalThis.window = new EventTarget();
  globalThis.localStorage.setItem = () => {
    throw Error("Full");
  };
  assert.equal(savePresets([valid]), false);
  assert.equal(data.get(key), before);
  delete globalThis.localStorage;
  delete globalThis.window;
});
