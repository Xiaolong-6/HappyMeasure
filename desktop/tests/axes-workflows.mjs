import assert from "node:assert/strict";

// The two measured Step curves share the same source grid. Inspecting
// each one must leave the selected record, the program and output alone.
export async function inspectAxes(page) {
  const plot = page.locator(".plotArea").first();
  const button = (name) => plot.getByRole("button", { name, exact: true });
  const probe = button("Shared X cursor");
  const selected = () =>
    page
      .locator(".trace-table tbody tr[aria-selected=true] .trace-name")
      .innerText();
  const initial = await selected();
  await probe.click();
  const rows = plot.locator(".sharedReading .probeLine:not(.delta)");
  await rows.first().waitFor();
  assert.equal(await rows.count(), 2);
  const anchor = rows.locator("small").first();
  const before = await anchor.innerText();
  await probe.press("ArrowRight");
  await page.waitForFunction(
    (old) =>
      document.querySelector(".sharedReading .probeLine small").textContent !==
      old,
    before,
  );
  assert.equal(
    Number((await anchor.innerText()).slice(1)),
    Number(before.slice(1)) + 1,
  );
  await button("Close shared cursor").click();
  await button("Axis limits").click();
  const form = plot.locator(".boundsEditor");
  const field = (name) => form.getByLabel(name);
  await field("X minimum").fill("0.5 A");
  assert.ok(await button("Apply").isDisabled());
  await field("X minimum").fill("-100 mV");
  await field("X maximum").fill("0.5 V");
  await button("Apply").click();
  const fit = plot.locator(".resumeFit");
  await fit.waitFor();
  await button("Axis limits").click();
  assert.equal(await field("X minimum").inputValue(), "-100");
  assert.equal(await field("X maximum").inputValue(), "500");
  await page.keyboard.press("Escape");
  await form.waitFor({ state: "detached" });
  await fit.click();
  await fit.waitFor({ state: "detached" });
  assert.equal(await selected(), initial);
  console.log(
    "HM_AXES_OK shared X, original sample steps, SI bounds, validation and fit",
  );
}
