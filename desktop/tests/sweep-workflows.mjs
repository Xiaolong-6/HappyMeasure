import assert from "node:assert/strict";

// Start after the ordinary Step example. Never use the system clipboard.
export async function inspectSweeps({ page, start, finished, fill, capture }) {
  const plot = page.locator(".plotArea").first();
  const button = (name) => plot.getByRole("button", { name, exact: true });
  const probe = button("Shared X cursor");
  const check = page.getByLabel("Forward + reverse", { exact: true });
  const rows = page.locator(".trace-table tbody tr");
  await check.check();
  for (const [device, from, to, step] of [
    ["Sweep A", 0, 0.4, 0.05],
    ["Sweep B", 0.4, 0, 0.1],
  ]) {
    await fill(/Device/i, device);
    await fill(/^Start$/, from);
    await fill(/^Stop$/, to);
    await fill(/^Step$/, step);
    await start();
    await finished();
  }
  await check.uncheck();
  await page.locator(".toast").waitFor({ state: "hidden" });
  await probe.click();
  const box = plot.locator(".sharedReading");
  const changes = box.locator(".delta");
  await changes.nth(1).waitFor();
  assert.equal(await changes.count(), 2);
  assert.equal(await box.locator('[data-leg="Reverse"]').count(), 2);
  assert.equal(await box.locator('[data-leg="Forward"]').count(), 3);
  assert.ok(await box.evaluate((e) => e.scrollWidth <= e.clientWidth + 1));
  await capture("Sweep-Both");
  await button("Reverse").click();
  assert.equal(await box.locator('[data-leg="Forward"]').count(), 0);
  assert.equal(await changes.count(), 0);
  assert.match(await box.innerText(), /No return/);
  await button("Forward").click();
  assert.equal(await box.locator('[data-leg="Reverse"]').count(), 0);
  await button("Both").click();
  await page.evaluate(() =>
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (text) => {
          window.sweepCopy = text;
        },
      },
    }),
  );
  try {
    await button("Copy sweep readings").click();
    await box.getByText("Copied", { exact: true }).waitFor();
    const copied = await page.evaluate(() => window.sweepCopy);
    assert.equal(copied.split("\n").length, 6);
    assert.match(copied, /Reverse - Forward \(A\)/);
  } finally {
    await page.evaluate(() => {
      delete navigator.clipboard;
      delete window.sweepCopy;
    });
  }
  await rows.nth(2).locator('[data-tip="Hide trace"]').click();
  await button("Reverse").click();
  await changes.first().waitFor();
  assert.equal(await changes.count(), 1);
  await capture("Sweep-Reverse");
  // The initial anchor can be on either return trace. Reopen after
  // changing visibility so only the newest sweep owns the cursor.
  await button("Close shared cursor").click();
  await rows.nth(1).locator('[data-tip="Hide trace"]').click();
  await probe.click();
  await changes.first().waitFor();
  assert.equal(await box.locator(".probeLine:not(.delta)").count(), 2);
  assert.equal(await changes.count(), 1);
  await button("Close shared cursor").click();
  for (const n of [1, 2])
    await rows.nth(n).locator('[data-tip="Show trace"]').click();
  assert.ok(await page.locator("footer .stop").isDisabled());
  console.log(
    "HM_SWEEPS_OK one and two returns, forward, reverse, signed differences and tab-separated copy",
  );
}
