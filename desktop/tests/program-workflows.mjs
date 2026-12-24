import { inspectFocus } from "./focus-workflows.mjs";
import assert from "node:assert/strict";

// Exercise a real next-run draft while holding a pair on a completed trace.
export async function inspectProgram(page, capture) {
  const ui = (s) => page.locator(s).first();
  const next = ui(".nextPreview"),
    close = ui(".closePlan");
  const original = await ui(".cursorDeltas").innerText();
  const before = await ui(".readingPane canvas").elementHandle();
  const chart = await ui(".plotArea canvas").boundingBox();
  await page.mouse.move(
    chart.x + chart.width * 0.52,
    chart.y + chart.height / 2,
  );
  await page.mouse.wheel(0, -110);
  const held = ui(".resumeFit");
  await held.waitFor();
  await inspectFocus(page);
  await next.click();
  const divider = ui(".planGrip");
  await divider.waitFor();
  const size = await divider.getAttribute("aria-valuenow");
  await divider.press("ArrowRight");
  assert.ok(+(await divider.getAttribute("aria-valuenow")) > +size);
  await divider.press("Enter");
  assert.equal(await divider.getAttribute("aria-valuenow"), size);
  const edit = page
    .locator(".editor")
    .getByLabel("Step", { exact: true })
    .first();
  const set = async (v) => {
    await edit.fill(v);
    await edit.press("Tab");
  };
  const old = await edit.inputValue();
  await set("0");
  await ui(".planView [role=status]").waitFor();
  assert.ok(await ui(".start").isDisabled());
  await set("20 mV");
  await ui(".start:enabled").waitFor();
  assert.match(await ui(".planDelta").innerText(), /change/);
  assert.match(await ui(".planKey b").innerText(), /640 mV/);
  assert.equal(await ui(".cursorDeltas").innerText(), original);
  assert.ok(await held.isVisible());
  assert.equal(await page.locator(".trace-table tbody tr").count(), 2);
  await page.mouse.move(1, 1);
  await capture("Plan-Review");
  const viewport = page.viewportSize();
  await page.setViewportSize({ width: 800, height: 600 });
  await close.waitFor();
  // Reconfiguring the simulator must not relabel an already recorded trace.
  assert.equal(await page.locator(".setupRouting, .reviewWiring").count(), 0);
  const recorded = await ui(".meter .identity .subMeter").innerText();
  async function changeWiring(terminal, sense) {
    await ui("header .hardware").click();
    const setup = page.locator(".instrumentSetup");
    await setup.getByText(terminal, { exact: true }).click();
    await setup.getByText(sense, { exact: true }).click();
    await setup.locator(".connect").click();
    await setup.waitFor({ state: "hidden" });
    await ui(".start:enabled").waitFor();
  }
  const front = recorded.includes("Front");
  const four = recorded.includes("4-wire");
  await changeWiring(front ? "Rear" : "Front", four ? "2-wire" : "4-wire");
  assert.equal(await ui(".meter .identity .subMeter").innerText(), recorded);
  await changeWiring(front ? "Front" : "Rear", four ? "4-wire" : "2-wire");
  await ui(".start:enabled").waitFor();
  assert.ok(await ui(".readingPane").isHidden());
  await close.click();
  assert.ok(await held.isVisible());
  await page.setViewportSize(viewport);
  assert.ok(
    await before.evaluate((el) => el.isConnected),
    "Opening the plan remounted the plot",
  );
  assert.equal(await ui(".cursorDeltas").innerText(), original);
  await set(old);
  await ui(".start:enabled").waitFor();
  await held.click();
  await held.waitFor({ state: "hidden" });
  console.log(
    "HM_PROGRAM_OK invalidation, split resize, cursor and zoom continuity, compact return",
  );
}
