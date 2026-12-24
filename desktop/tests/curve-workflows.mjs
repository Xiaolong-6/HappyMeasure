import assert from "node:assert/strict";

// Run with two overlaid voltage sweeps and A/B markers on Trace 02.
export async function inspectLegend(page) {
  const keys = page.locator(".plotLegend button");
  const rows = page.locator(".trace-table tbody tr");
  const active = page.locator('.plotLegend [aria-pressed="true"]');
  const pair = page.locator(".cursorDeltas");
  const values = await page.locator(".pinValues strong").allTextContents();
  assert.equal(values.length, 4);
  values.forEach((value, i) => assert.match(value, i % 2 ? /A$/ : /V$/));
  const pin = page.locator(".cursorChips button").first();
  const number = async () =>
    Number((await pin.locator(".pinIndex").innerText()).slice(1));
  const start = await number();
  await pin.press("ArrowRight");
  assert.equal(await number(), start + 1);
  await pin.press("ArrowLeft");
  assert.equal(await number(), start);
  assert.deepEqual(
    await page.locator(".pinValues strong").allTextContents(),
    values,
  );
  assert.equal(await keys.count(), 2);
  assert.match(await active.getAttribute("aria-label"), /Trace 02/);
  await keys.last().hover();
  assert.equal(await pair.count(), 1, "Hovering must not clear the pair");
  await keys.last().click();
  assert.equal(await rows.last().getAttribute("aria-selected"), "true");
  assert.equal(
    await pair.count(),
    0,
    "Previous deltas must not follow a selection",
  );
  await rows.last().locator(".pinTrace").click();
  assert.match(await active.getAttribute("aria-label"), /Trace 01.*Reference/);
  await rows.last().locator(".pinTrace").click();
  await rows.first().locator(".trace-name").click();
  assert.match(await active.getAttribute("aria-label"), /Trace 02/);

  await page.locator(".view-time").click();
  const window = page.locator(".timeWindow select");
  const original = await window.inputValue();
  const shown = page.locator(".plotCount");
  const before = await shown.innerText();
  await window.selectOption("0");
  assert.equal(await shown.innerText(), before);
  await page.locator('[data-tip="Plot options"]').click();
  const setting = page.locator("dialog").getByLabel("Time view");
  assert.equal(await setting.inputValue(), "0");
  await setting.selectOption(original);
  await page.keyboard.press("Escape");
  assert.equal(await window.inputValue(), original);
  await page.locator(".view-time").click();
  // Hold the pending paint until after the first real pointer click. The
  // hidden trace must never receive A, even one frame after a view change.
  const resume = await page.evaluateHandle(() => {
    const frame = window.requestAnimationFrame;
    const queue = [];
    window.requestAnimationFrame = (fn) => -queue.push(fn);
    return () => {
      window.requestAnimationFrame = frame;
      for (const fn of queue) window.requestAnimationFrame(fn);
    };
  });
  const canvas = page.locator(".plotArea canvas:last-of-type").first();
  const click = async (x) => {
    const rect = await canvas.boundingBox();
    await page.mouse.click(
      rect.x + rect.width * x,
      rect.y + rect.height * 0.52,
    );
  };
  try {
    await rows
      .last()
      .locator('[data-tip="Hide trace"]')
      .evaluate((b) => b.click());
    await click(0.35);
  } finally {
    await resume.evaluate((release) => release());
    await resume.dispose();
  }
  assert.ok((await number()) > 0, "A was lost between visibility and repaint");
  assert.match(await page.locator(".cursorReadout").innerText(), /Trace 02/);
  await click(0.74);
  await pair.waitFor({ timeout: 4000 });
  await rows.last().locator('[data-tip="Show trace"]').click();
  assert.match(await page.locator(".cursorReadout").innerText(), /Trace 02/);
  console.log(
    "HM_CURVE_OK legend, selection, pin, cursor reset and Time window",
  );
}
