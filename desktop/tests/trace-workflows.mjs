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
  const viewport = page.viewportSize();
  assert.equal(await rows.count(), 2);
  await names.first().focus();
  await page.keyboard.press("ArrowDown");
  assert.equal(await previous.getAttribute("aria-selected"), "true");
  await page.keyboard.press("Home");
  assert.equal(await current.getAttribute("aria-selected"), "true");

  await current.locator('[title="Hide trace"]').click();
  assert.equal(await current.getAttribute("aria-selected"), "true");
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
  await current.locator('[title="Show trace"]').click();
  await fold.click();
  assert.ok(await traces.locator("table").isHidden());
  assert.ok(await traces.locator(".export-selected").isEnabled());
  await fold.click();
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
    "HM_TRACES_OK keyboard selection, hidden selection, export scopes, collapse and compact layout",
  );
}
