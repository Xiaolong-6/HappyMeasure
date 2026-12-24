import { inspectTraceActions } from "./trace-workflows.mjs";
import assert from "node:assert/strict";
import { inspectProgram } from "./program-workflows.mjs";
import { inspectLegend } from "./curve-workflows.mjs";

// The two traces are deliberately from different models. Selecting, pinning
// and copying a program must leave the connected simulator untouched.
export async function inspectTraces(page, capture) {
  await inspectTraceActions(page, capture);
  const rows = page.locator(".trace-table tbody tr");
  const row = rows.last(),
    newest = rows.first();
  const byTitle = (name) => page.locator('[title="' + name + '"]').first();
  const button = (name) =>
    page.getByRole("button", { name, exact: true }).first();
  const clear = async () => {
    await page.mouse.move(2, 2);
    await page.waitForTimeout(100);
  };
  assert.equal(await newest.locator(".storage").innerText(), "Backed up");
  await row.locator(".pinTrace").click();
  await clear();
  assert.match(await newest.locator(".compareCell").innerText(), /1 change/);
  await byTitle("Compare settings").click();
  const comparison = page.locator("dialog .compareSettings");
  await comparison.waitFor();
  assert.equal(await comparison.locator("strong").innerText(), "1 change");
  assert.match(await comparison.innerText(), /Diode-like nonlinear/);
  await capture("Compare");
  await page.keyboard.press("Escape");
  await row.locator(".trace-name").click();
  await byTitle("Copy settings to next run").click();
  await newest.locator(".trace-name").click();
  await page.locator("button.start:enabled").waitFor();
  const summary = page.locator(".draftChanges button.between");
  assert.match(await summary.innerText(), /From Trace 01/i);
  await summary.click();
  await clear();
  await capture("Next-Run");
  await summary.click();
  await byTitle("Copy settings to next run").click();
  await page.locator("button.start:enabled").waitFor();
  await row.locator(".pinTrace").click();
  await row.locator('[title="Hide trace"]').click();
  const plot = page.locator(".plotArea canvas:last-of-type").first();
  await byTitle("A/B cursors").click();
  await page.locator(".cursorReadout").waitFor();
  await clear();
  const rect = await plot.boundingBox();
  const click = (fraction) =>
    page.mouse.click(
      rect.x + rect.width * fraction,
      rect.y + rect.height * 0.52,
    );
  await click(0.35);
  await click(0.74);
  await clear();
  const deltas = page.locator(".cursorDeltas");
  await deltas.waitFor({ timeout: 4000 });
  for (const name of ["ΔV", "ΔI", "Δt", "Δ(V/I)"])
    assert.ok((await deltas.innerText()).includes(name));
  assert.match(await page.locator(".cursorReadout").innerText(), /Trace 02/);
  await row.locator('[title="Show trace"]').click();
  await clear();
  await capture("Dual-Cursor");
  await inspectProgram(page, capture);
  await inspectLegend(page);
  await byTitle("Clear cursors").click();
  assert.equal(await deltas.count(), 0);
  await byTitle("A/B cursors").click();
  await clear();
  const fresh = await plot.boundingBox();
  await page.mouse.move(
    fresh.x + fresh.width * 0.55,
    fresh.y + fresh.height * 0.5,
  );
  await page.mouse.wheel(0, -120);
  const fit = byTitle("Resume auto-fit");
  await fit.waitFor({ timeout: 4000 });
  await row.locator(".trace-name").click();
  assert.ok(await fit.isVisible(), "Selecting a compatible trace lost zoom");
  await newest.locator(".trace-name").click();
  await fit.click();
  await fit.waitFor({ state: "hidden" });
  assert.equal(await rows.count(), 2);
  assert.ok(await button("Start").isEnabled());
  await clear();
  console.log(
    "HM_INSPECT_OK reference, reuse, provenance, compare, A/B readouts, zoom retention, resume",
  );
}
export async function inspectLive(page) {
  const monitor = page.locator("aside.monitor");
  await monitor.waitFor();
  assert.match(await monitor.innerText(), /Mean rate/);
  await monitor.locator(".timingChart").waitFor();
  await monitor.locator(".signalStats").waitFor();
  assert.equal(await page.locator(".planPane").count(), 0);
  await page.locator("footer progress").waitFor();
  assert.doesNotMatch(await page.locator(".meter").innerText(), /No live data/);
  await monitor.getByText("View setup").click();
  await page.locator(".returnMonitor").waitFor();
  assert.ok(
    await page
      .locator(".editor fieldset")
      .first()
      .evaluate(
        (field) =>
          field.disabled &&
          [...field.querySelectorAll("input, select, textarea")].every(
            (input) => input.matches(":disabled"),
          ),
      ),
    "Active editor fields must stay locked",
  );
  assert.ok(await page.locator("footer .stop").isEnabled());
  await page.locator(".returnMonitor").click();
  await monitor.waitFor();
  console.log("HM_MONITOR_OK statistics, locked setup, Stop");
}
