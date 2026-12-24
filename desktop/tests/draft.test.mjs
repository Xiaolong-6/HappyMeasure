import test from "node:test";
import assert from "node:assert/strict";
import { defaults, normalize } from "../src/model.ts";
import { editDraft, labelError, splitDraft } from "../src/draft.ts";

test("Device and Comment preserve the plan identity but update the launch snapshot", () => {
  const initial = splitDraft(defaults);
  const named = editDraft(initial, { device_name: " D 02 " });
  const latest = editDraft(named, { operator: "冷却 · 23 °C" });
  assert.equal(latest.program, initial.program);
  const config = normalize({ ...latest.program, ...latest.labels });
  assert.equal(config.device_name, "D 02");
  assert.equal(config.operator, "冷却 · 23 °C");
  assert.deepEqual(initial.labels, {
    device_name: defaults.device_name,
    operator: "",
  });
  for (const key of Object.keys(initial.program)) {
    const changed = editDraft(latest, {
      [key]: defaults[key],
      operator: "next",
    });
    assert.notEqual(changed.program, initial.program, key);
  }
  const invalid = editDraft(latest, { compliance: NaN });
  assert.notEqual(invalid.program, initial.program);
  assert.equal(
    editDraft(invalid, { operator: "typing" }).program,
    invalid.program,
  );
});

test("labels use the engine's text limits even when no preview is requested", () => {
  assert.equal(labelError({ ...defaults, operator: "🧪".repeat(100_000) }), "");
  assert.match(
    labelError({ ...defaults, operator: "x".repeat(100_001) }),
    /Comment/,
  );
  assert.match(labelError({ ...defaults, device_name: "A\0B" }), /Device/);
});
