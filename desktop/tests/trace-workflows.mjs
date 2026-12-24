import assert from "node:assert/strict";

// Selection, visibility and export scope are separate decisions.
export async function inspectTraceActions(page, capture) {
  const traces = page.locator(".traces");
  const rows = traces.locator("tbody tr");
  const current = rows.first(),
    previous = rows.last();
  const names = rows.locator(".trace-name");
  const options = traces.locator(".exportToggle");
  const scope = traces.locator(".exportOptions");
  const fold = traces.locator(".trace-title");
  const finder = traces.locator(".openFinder");
  const input = traces.locator(".findBar input");
  const matches = traces.locator('.findResults [role="option"]');
  const plan = page.locator(".nextPreview");
  const viewport = page.viewportSize();
  assert.equal(await rows.count(), 2);
  await names.first().focus();
  await page.keyboard.press("ArrowDown");
  assert.equal(await previous.getAttribute("aria-selected"), "true");
  await page.keyboard.press("Home");
  assert.equal(await current.getAttribute("aria-selected"), "true");

  await current.locator('[data-tip="Hide trace"]').click();
  assert.equal(await current.getAttribute("aria-selected"), "true");
  assert.equal(await current.getAttribute("data-display"), "Hidden");
  const actual = await page
    .locator(".plotGrid canvas:first-of-type")
    .first()
    .getAttribute("aria-label");
  assert.match(actual, /Trace 01/);
  assert.doesNotMatch(actual, /Trace 02/);
  assert.match(
    await traces.locator(".export-selected").getAttribute("aria-label"),
    /trace 02.*hidden/,
  );
  // Finding a record never filters the table or changes its visibility.
  await plan.click();
  await page.keyboard.press("Control+f");
  await input.fill("#999");
  await input.press("Enter");
  assert.equal(await matches.count(), 0);
  assert.equal(await rows.count(), 2);
  assert.equal(await current.getAttribute("aria-selected"), "true");
  await input.fill("#1");
  assert.equal(await matches.count(), 1);
  await input.press("Enter");
  assert.equal(await previous.getAttribute("aria-selected"), "true");
  assert.equal(await plan.getAttribute("aria-pressed"), "true");
  await plan.click();
  await finder.click();
  await input.fill("dIoDe");
  assert.equal(await matches.count(), 1);
  await matches.first().click();
  assert.equal(await current.getAttribute("aria-selected"), "true");
  assert.equal(await current.getAttribute("data-display"), "Hidden");
  await finder.click();
  await input.press("ArrowDown");
  assert.equal(await input.getAttribute("aria-activedescendant"), "match-01");
  await page.mouse.move(2, 2);
  await capture("Trace-Finder");
  await input.press("Escape");
  assert.ok(await finder.evaluate((el) => el === document.activeElement));
  assert.equal(await traces.locator(".scopeId").textContent(), "#02");
  assert.ok(await traces.locator(".export-selected").isEnabled());
  await options.click();
  assert.deepEqual(await scope.locator("b").allTextContents(), ["1", "2"]);
  await page.keyboard.press("Tab");
  assert.ok(
    await scope
      .locator(".export-visible")
      .evaluate((el) => el === document.activeElement),
  );
  await page.keyboard.press("Escape");
  assert.ok(await scope.isHidden());
  assert.ok(await options.evaluate((el) => el === document.activeElement));
  await current.locator('[data-tip="Show trace"]').click();
  await fold.click();
  assert.ok(await traces.locator("table").isHidden());
  assert.ok(await traces.locator(".export-selected").isEnabled());
  await finder.click();
  await input.fill("#02");
  await input.press("Enter");
  await rows.first().waitFor();
  await page.setViewportSize({ width: 800, height: 600 });
  await options.click();
  await page.mouse.move(2, 2);
  assert.deepEqual(await scope.locator("b").allTextContents(), ["2", "2"]);
  for (const selector of [".traceBar", ".scrollTable"]) {
    assert.ok(
      await traces
        .locator(selector)
        .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      selector + " overflows on narrow screen",
    );
  }
  await capture("Trace-Export");
  await page.keyboard.press("Escape");
  await page.setViewportSize(viewport);
  console.log(
    "HM_TRACES_OK keyboard selection, find by name and number, hidden selection, export scopes, collapse and compact layout",
  );
}
