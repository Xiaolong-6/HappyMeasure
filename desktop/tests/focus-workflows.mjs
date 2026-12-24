import assert from "node:assert/strict";

// Enter with two traces, a zoomed plot, A/B readings and the editor open.
export async function inspectFocus(page) {
  const plot = page.locator(".plotArea canvas").first();
  const mounted = await plot.elementHandle();
  const initial = await plot.boundingBox();
  const focus = page.locator(".plotFocus");
  const deltas = page.locator(".cursorDeltas");
  const pair = await deltas.innerText();
  const history = page.locator(".traces");
  const setup = page.locator(".setupSlot");
  const legend = page.locator(".legendToggle");
  await focus.click();
  assert.ok((await history.isHidden()) && (await setup.isHidden()));
  const enlarged = await plot.boundingBox();
  assert.ok(enlarged.height > initial.height && enlarged.width > initial.width);
  for (const selector of ["header", ".meter", "footer .stop", ".resumeFit"])
    assert.ok(await page.locator(selector).first().isVisible(), selector);
  await legend.press("Enter");
  const list = page.locator(".fullLegend");
  await list.waitFor();
  assert.equal(await list.locator("button").count(), 2);
  assert.match(await list.innerText(), /pts/);
  await page.keyboard.press("Escape");
  await list.waitFor({ state: "hidden" });
  assert.equal(await focus.getAttribute("aria-pressed"), "true");
  await focus.click();
  assert.ok((await setup.isVisible()) && (await history.isVisible()));
  assert.deepEqual(await plot.boundingBox(), initial);
  await focus.click();
  await page.keyboard.press("Control+f");
  const input = page.locator(".findBar input");
  await input.waitFor();
  assert.ok(await input.evaluate((el) => document.activeElement === el));
  await page.keyboard.press("Escape");
  assert.equal(await focus.getAttribute("aria-pressed"), "false");
  assert.ok(await mounted.evaluate((el) => el.isConnected));
  assert.equal(await deltas.innerText(), pair);
  assert.ok(await page.locator(".resumeFit").first().isVisible());
  console.log("HM_FOCUS_OK legend, layout, zoom, A/B, find and controls");
}
