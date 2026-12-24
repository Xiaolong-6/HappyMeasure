import assert from "node:assert/strict";

// Exercise the real engine review reply and the local preset store together.
export async function checkClassicReview(page) {
  const dialog = page.locator("dialog[open]");
  const load = (data) =>
    dialog.getByLabel("Classic JSON").setInputFiles({
      name: "presets.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(data)),
    });
  const saved = () =>
    page.evaluate(() => JSON.parse(localStorage.getItem("hm:presets")));
  const before = await saved();
  const add = dialog.getByRole("button", { name: "Add to presets" });
  const step = {
    default_mode: "VOLT",
    default_start: 0,
    default_step: 0.1,
    default_stop: 1,
    default_compliance: 0.001,
  };
  const skipped = {
    "Archived pulse": { ...step, default_sweep_kind: "MANUAL_OUTPUT" },
    "Bad limit": { ...step, default_compliance: -1 },
  };
  const table = "0, 1, 0.00005 # forward";
  const mixed = {
    default_mode: step,
    ...skipped,
    "Classic defaults": {
      ...step,
      default_sweep_kind: "ADAPTIVE",
      default_adaptive_segments: table,
      default_adaptive_logic: "values = [" + "0.001,".repeat(20001) + "]",
    },
  };
  await load(mixed);
  const issues = dialog.getByRole("status");
  await issues.filter({ hasText: "2 ready to add · 2 skipped" }).waitFor();
  await dialog.getByText("presets.json", { exact: true }).waitFor();
  assert.match(await issues.innerText(), /Archived pulse.*Manual output/);
  assert.match(await issues.innerText(), /Bad limit.*compliance/);
  await dialog.getByText("default_mode", { exact: true }).waitFor();
  await dialog.getByText("20,001", { exact: true }).waitFor();
  await dialog.getByText("Segment table · V", { exact: true }).click();
  assert.equal(await dialog.locator("pre").innerText(), table);
  assert.deepEqual(await saved(), before);

  // Replacing a reviewed file with a rejected one must clear all pending writes.
  await load(skipped);
  await issues.filter({ hasText: "0 ready to add · 2 skipped" }).waitFor();
  assert.ok(await add.isDisabled());
  assert.equal(await dialog.locator(".classicProgram").count(), 0);
  assert.deepEqual(await saved(), before);

  await load(mixed);
  await issues.filter({ hasText: "2 ready to add · 2 skipped" }).waitFor();
  await add.click();
  await dialog.getByText("Classic defaults (2)", { exact: true }).waitFor();
  const [first, second, ...rest] = await saved();
  assert.equal(first.name, "default_mode");
  assert.equal(second.name, "Classic defaults (2)");
  assert.equal(second.config.adaptive_segments, table);
  assert.equal(second.config.adaptive_logic, "");
  assert.deepEqual(rest, before);
  console.log(
    "HM_MIGRATION_OK mixed presets, skipped names, invalid replacement, table, consent and collisions",
  );
}
