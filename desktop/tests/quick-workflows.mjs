import assert from "node:assert/strict";

export async function checkQuickCommands(
  page,
  running,
  resize,
  snapshot,
  theme,
  sizes,
) {
  const box = page.locator('dialog[open][aria-label="Quick commands"]');
  const search = box.locator("[cmdk-input]");
  const press = (key) => page.keyboard.press(key);
  await press("Control+k");
  await search.waitFor();
  await page.waitForFunction(() =>
    document.activeElement?.hasAttribute("cmdk-input"),
  );
  assert.equal(
    await box
      .getByRole("option", { name: /^Start|Enable output|Remove trace/ })
      .count(),
    0,
  );
  if (running) {
    await search.fill("analysis");
    assert.equal(
      await box.getByRole("option").first().getAttribute("aria-disabled"),
      "true",
    );
    await press("Enter");
    assert.ok(await box.isVisible());
    assert.ok(await box.locator(".dialogStop button").isEnabled());
    await press("Escape");
    await box.waitFor({ state: "hidden" });
    assert.ok(await page.locator("footer .stop").isEnabled());
    return;
  }
  for (const size of sizes ?? [
    [800, 600, 1],
    [1366, 768, 1],
  ]) {
    await resize(size);
    await snapshot(theme + "-Quick-" + size[0], [
      "[cmdk-input]",
      '[cmdk-item][data-selected="true"]',
    ]);
  }
  const picked = box.locator('[cmdk-item][data-selected="true"]');
  const initial = await picked.innerText();
  await press("ArrowDown");
  assert.notEqual(await picked.innerText(), initial);
  await search.fill("zzzzz");
  await box.getByText("No matching commands").waitFor();
  await search.fill("hmwork");
  await press("Enter");
  await page.getByRole("dialog", { name: "Experiment workspace" }).waitFor();
  await press("Control+k");
  assert.equal(await box.count(), 0);
  await press("Escape");
  await page.getByRole("button", { name: "Quick commands" }).click();
  await search.fill("batch");
  await press("Enter");
  await page.getByRole("dialog", { name: "Analysis" }).waitFor();
  await page.getByRole("table", { name: "Trace statistics" }).waitFor();
  await press("Escape");
  await resize([1920, 1080, 1]);
  console.log("HM_QUICK_OK", theme);
}
