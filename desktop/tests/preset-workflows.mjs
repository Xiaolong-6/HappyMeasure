import assert from "node:assert/strict";

// The setup round-trip fixture has already loaded Short sweep on different
// wiring. Add programs with identical endpoints to exercise the real planner.
export async function checkPresets(page) {
  const snapshot = () =>
    page.evaluate(() => localStorage.getItem("hm:presets"));
  const original = await snapshot();
  const saved = JSON.parse(original);
  const base = saved.find((p) => p.name === "Short sweep").config;
  const samples = [
    ["Diode · coarse", 0.05, 18],
    ["Diode · medium", 0.025, 35],
    ["Diode · fine", 0.01, 86],
  ];
  const collection = samples.map(([name, step]) => ({
    name,
    config: { ...base, start: -0.2, stop: 0.65, step, hysteresis: false },
  }));
  collection.push({ name: "Invalid step", config: { ...base, step: 0 } });
  const write = (data) =>
    page.evaluate((value) => localStorage.setItem("hm:presets", value), data);
  const dialog = page.locator("dialog[open]");
  const button = (name) => dialog.getByRole("button", { name, exact: true });
  const search = dialog.getByLabel("Search presets");
  const name = dialog.getByLabel("Preset name", { exact: true });
  const row = (text) =>
    dialog.locator(".presetChoice").filter({ hasText: text });
  const initial = JSON.stringify([...collection, ...saved]);
  await write(initial);
  try {
    await page
      .locator("header")
      .getByRole("button", { name: "Presets", exact: true })
      .click();
    for (const [label, step, count] of samples) {
      const item = row(label);
      await item.getByText(count + " pts", { exact: true }).waitFor();
      const text = await item.innerText();
      assert.ok(text.includes(step * 1000 + " mV step"));
      assert.ok(text.includes("Limit 1 mA"));
    }
    await row("Invalid step").click();
    await row("Invalid step").getByText("Invalid", { exact: true }).waitFor();
    assert.ok(await button("Load preset").isDisabled());
    await row("Diode · fine").click();
    await row("Diode · medium").click();
    const details = dialog.locator(".deskDetail");
    await details.getByText("Step · 35 pts", { exact: true }).waitFor();
    assert.match(
      await details.locator("tr").filter({ hasText: "Step" }).innerText(),
      /10 mV\s+25 mV/,
    );
    await button("All settings").click();
    await details
      .locator("tr")
      .filter({ hasText: "Sense" })
      .getByText("4-wire", { exact: true })
      .first()
      .waitFor();
    assert.equal(
      await details
        .locator("tr")
        .filter({ hasText: "Sense" })
        .getByText("2-wire", { exact: true })
        .count(),
      0,
    );
    await search.fill("missing preset");
    await dialog.getByText("No matching presets", { exact: true }).waitFor();
    await search.fill("CoArSe");
    assert.equal(await row("Diode").count(), 1);
    await button("Duplicate preset").click();
    await name.fill("Short sweep");
    assert.ok(await button("Duplicate").isDisabled());
    assert.equal(await snapshot(), initial);
    await name.fill("Copy");
    await button("Duplicate").click();
    await row("Copy").waitFor();
    assert.deepEqual(
      JSON.parse(await snapshot())[0].config,
      collection[0].config,
    );
    await button("Rename preset").click();
    await name.fill("New name");
    await button("Rename").click();
    await row("New name").waitFor();
    const beforeDelete = await snapshot();
    await button("Delete preset").click();
    await button("Cancel").click();
    assert.equal(await snapshot(), beforeDelete);
    await button("Delete preset").click();
    await button("Confirm delete").click();
    assert.equal(await snapshot(), initial);
    await button("Close").click();
    await dialog.waitFor({ state: "detached" });
    console.log(
      "HM_PRESETS_OK counts, comparison, routing, invalid plans, search, duplicate, rename and confirmed deletion",
    );
  } finally {
    await write(original);
  }
}
