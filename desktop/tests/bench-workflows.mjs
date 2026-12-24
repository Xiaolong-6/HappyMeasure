import { inspectTraceActions } from "./trace-workflows.mjs";
import { inspectAxes } from "./axes-workflows.mjs";
import assert from "node:assert/strict";
import { inspectProgram } from "./program-workflows.mjs";
import { inspectLegend } from "./curve-workflows.mjs";

// The two traces are deliberately from different models. Selecting, pinning
// and copying a program must leave the connected simulator untouched.
export async function inspectTraces(page, capture) {
  await inspectTraceActions(page, capture);
  await inspectAxes(page);
  const rows = page.locator(".trace-table tbody tr");
  const row = rows.last(),
    newest = rows.first();
  const byTip = (name) => page.locator('[data-tip="' + name + '"]').first();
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
  await byTip("Compare settings").click();
  const comparison = page.locator("dialog .compareSettings");
  await comparison.waitFor();
  assert.equal(await comparison.locator("strong").innerText(), "1 change");
  assert.match(await comparison.innerText(), /Diode-like nonlinear/);
  await capture("Compare");
  await page.keyboard.press("Escape");
  await row.locator(".trace-name").click();
  await byTip("Copy settings to next run").click();
  await newest.locator(".trace-name").click();
  await page.locator("button.start:enabled").waitFor();
  const summary = page.locator(".draftChanges button.between");
  assert.match(await summary.innerText(), /From Trace 01/i);
  await summary.click();
  await clear();
  await capture("Next-Run");
  await summary.click();
  await byTip("Copy settings to next run").click();
  await page.locator("button.start:enabled").waitFor();
  await row.locator(".pinTrace").click();
  await row.locator('[data-tip="Hide trace"]').click();
  const plot = page.locator(".plotArea canvas:last-of-type").first();
  await byTip("A/B cursors").click();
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
  await row.locator('[data-tip="Show trace"]').click();
  await clear();
  await capture("Dual-Cursor");
  await inspectProgram(page, capture);
  await inspectLegend(page);
  await byTip("Clear cursors").click();
  assert.equal(await deltas.count(), 0);
  await byTip("A/B cursors").click();
  await clear();
  const fresh = await plot.boundingBox();
  await page.mouse.move(
    fresh.x + fresh.width * 0.55,
    fresh.y + fresh.height * 0.5,
  );
  await page.mouse.wheel(0, -120);
  const fit = byTip("Resume auto-fit");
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
  const fallback = page.locator("footer .liveReadings");
  const history = page.locator(".trace-title");
  const readings = async () => {
    assert.ok(await fallback.isVisible());
    assert.match(await fallback.innerText(), /[0-9,]+ pts\s+\d[\d.]* Sa\/s/);
  };
  assert.ok(await fallback.isHidden());
  assert.doesNotMatch(await page.locator(".plotStatus").innerText(), /Sa\/s/);
  assert.doesNotMatch(await page.locator(".meter").innerText(), /Point \d/);
  assert.equal(await history.getAttribute("aria-expanded"), "false");
  assert.ok(await page.getByLabel("Time view", { exact: true }).isVisible());
  const viewport = page.viewportSize();
  await page.setViewportSize({ width: 800, height: 600 });
  const chart = page.locator(".plotGrid");
  const height = (await chart.boundingBox()).height;
  assert.ok(height >= 290, "Compact acquisition chart crowded by history");
  const pinned = await monitor.evaluate((panel) => {
    panel.scrollTop = panel.scrollHeight;
    const rect = panel.querySelector(".sampleSummary").getBoundingClientRect();
    const area = panel.getBoundingClientRect();
    panel.scrollTop = 0;
    return rect.top >= area.top && rect.bottom <= area.bottom;
  });
  assert.ok(pinned, "Monitor lost the live readings when scrolled");
  await history.click();
  await page.locator(".trace-table").waitFor();
  assert.ok((await chart.boundingBox()).height < height);
  await history.click();
  await monitor.getByText("View setup").click();
  await page.locator(".returnMonitor").waitFor();
  await readings();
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
  const focus = page.locator(".plotFocus");
  await focus.click();
  assert.ok(await monitor.isHidden());
  await readings();
  for (const selector of [
    "header .output",
    ".sourceReading .subMeter",
    "footer .stop",
    "footer .liveReadings",
  ]) {
    const box = await page.locator(selector).boundingBox();
    assert.ok(
      box &&
        box.x >= 0 &&
        box.y >= 0 &&
        box.x + box.width <= 800 &&
        box.y + box.height <= 600,
      selector + " clipped in compact Focus",
    );
  }
  assert.ok(await page.locator("footer .stop").isEnabled());
  assert.ok(await page.locator(".meter").isVisible());
  await focus.click();
  await monitor.waitFor();
  assert.ok(await fallback.isHidden());
  await page.setViewportSize(viewport);
  console.log(
    "HM_MONITOR_OK statistics, compact Focus, history, locked setup, Stop",
  );
}

// Check cancellation directly. Headless Chromium can ignore browser shortcuts
// and the edit checks must never read or overwrite the operator's clipboard.
export async function inspectReloadGuard(locator, editable = false) {
  const allowed = await locator.evaluate((target) => {
    const options = { bubbles: true, cancelable: true };
    const press = (key, modifiers = {}) =>
      target.dispatchEvent(
        new KeyboardEvent("keydown", { ...options, key, ...modifiers }),
      );
    const ctrl = { ctrlKey: true };
    return {
      menu: target.dispatchEvent(
        new MouseEvent("contextmenu", { ...options, button: 2 }),
      ),
      f5: press("F5"),
      ctrlF5: press("F5", ctrl),
      refresh: press("BrowserRefresh"),
      reload: press("r", ctrl),
      hardReload: press("R", { ...ctrl, shiftKey: true }),
      copy: press("c", ctrl),
      paste: press("v", ctrl),
      type: press("r"),
    };
  });
  for (const [command, enabled] of Object.entries(allowed))
    assert.equal(
      enabled,
      command === "menu"
        ? editable
        : ["copy", "paste", "type"].includes(command),
      `${locator} unexpectedly ${enabled ? "allowed" : "blocked"} ${command}`,
    );
}

export async function inspectLiveRange(page, panel, run, until) {
  const trigger = page.locator(".meter .rangeTrigger");
  const popover = page.locator(".rangePopover");
  const fixed = popover.getByLabel("Fixed current range");
  const button = (name) => popover.getByRole("button", { name, exact: true });
  const closed = () => popover.waitFor({ state: "hidden" });
  assert.equal(run.range.telemetry, false);
  assert.ok(
    await panel.getByRole("button", { name: "Lock", exact: true }).isDisabled(),
  );
  await trigger.click();
  assert.ok(await button("Lock").isDisabled());
  await fixed.selectOption("0.0001");
  await page.keyboard.press("Escape");
  await closed();
  await trigger.click();
  await page.locator(".meter .identity").click();
  await closed();
  const previous = run.points.length;
  await until(
    () => run.status === "running" && run.points.length > previous,
    "sampling after range dismissal",
  );
  assert.deepEqual(run.rangeRequests, []);
  await trigger.click();
  await fixed.selectOption("0.01");
  assert.deepEqual(run.rangeRequests, []);
  await button("Apply").click();
  await closed();
  await until(
    () => run.range.fixed_range_A === 0.01,
    "fixed range confirmation",
  );
  await panel.getByLabel("Fixed current range").selectOption("0.0001");
  await panel.getByRole("button", { name: "Apply", exact: true }).click();
  await until(() => run.range.fixed_range_A === 0.0001, "remote fixed range");
  await trigger.click();
  await button("Auto").click();
  await closed();
  await until(() => run.range.autorange === true, "auto range confirmation");
  assert.deepEqual(run.rangeRequests, ["fixed", "fixed", "auto"]);
}
