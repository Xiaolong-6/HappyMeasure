import assert from "node:assert/strict";

// Start after a simulator Time run with at least four readings.
export async function checkIntervalStats(page, theme, resize, snapshot, sizes) {
  const button = (name) => page.getByRole("button", { name, exact: true });
  const toggle = button("A/B cursors");
  if ((await toggle.getAttribute("aria-pressed")) === "true")
    await toggle.click();
  await toggle.click();
  const chips = page.locator(".cursorChips button");
  const open = async () => {
    await button("Interval statistics").click();
    await page.locator(".intervalSummary").waitFor();
  };
  const close = async () => {
    await button("Close statistics").click();
    await page.locator(".intervalPanel").waitFor({ state: "hidden" });
  };
  // Keyboard placement follows the original indices even with multiple traces.
  await chips.first().press("ArrowRight");
  await chips.last().press("ArrowRight");
  await open();
  assert.match(await page.locator(".intervalSummary").innerText(), /#1 – #2/);
  assert.equal(await page.locator(".intervalPanel dd").count(), 8);
  await button("Set dark").click();
  assert.ok(await button("Set light").isDisabled());
  await close();
  await button("Clear cursors").click();
  for (let i = 0; i < 3; i++) await chips.first().press("ArrowRight");
  await chips.last().press("ArrowRight");
  const prior = await page.locator(".cursorDeltas").innerText();
  await open();
  assert.match(await page.locator(".intervalSummary").innerText(), /#3 – #4/);
  await button("Set light").click();
  assert.match(
    await page.locator(".intervalResponse").innerText(),
    /A[\s\S]*%/,
  );
  const closeIcon = '.intervalPanel [aria-label="Close statistics"]';
  for (const size of sizes ?? [
    [1366, 768, 1],
    [800, 600, 1],
  ]) {
    await resize(size);
    const stats = await page.locator(".intervalPanel").boundingBox();
    const plot = await page.locator(".plotArea").first().boundingBox();
    assert.ok(
      stats.x + stats.width <= plot.x,
      "Statistics cover the measured plot",
    );
    assert.equal(await page.locator(".toast[role=status]").count(), 0);
    await snapshot(theme + "-Statistics-" + size[0], [
      closeIcon,
      ".intervalResponse",
      "footer .start",
    ]);
  }
  await button("Clear regions").click();
  assert.equal(await page.locator(".intervalResponse").count(), 0);
  await close();
  await resize([1920, 1080, 1]);
  assert.equal(await page.locator(".cursorDeltas").innerText(), prior);
  await toggle.click();
  console.log(
    "HM_INTERVAL_OK",
    theme,
    "signed means, independent regions, A/B retention",
  );
}
