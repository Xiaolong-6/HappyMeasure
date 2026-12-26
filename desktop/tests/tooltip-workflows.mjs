import assert from "node:assert/strict";
import { placement } from "../src/help/placement.ts";
import { tooltipCases } from "./tooltip-cases.mjs";

// Use the rendered NPLC hint as a template with all four text slots.
// Batch the measurements rather than waiting half a second per trigger.
async function checkHelpLayout(page, popup) {
  const cases = tooltipCases();
  const viewport = page.viewportSize();
  const { width, height } = viewport;
  for (const dark of [false, true]) {
    const sizes = await popup.evaluate(
      async (box, { cases, dark }) => {
        await document.fonts.ready;
        const host = document.createElement("div");
        host.className = dark ? "app dark" : "app";
        host.style.cssText =
          "position:fixed; visibility:hidden; pointer-events:none";
        host.style.fontSize = innerWidth === 800 ? "16.25px" : "13px";
        const hints = cases.map(({ title, body, detail, shortcut }) => {
          const probe = box.cloneNode(true);
          probe.removeAttribute("id");
          probe.querySelector(".hmTipTitle").lastChild.textContent = title;
          probe.querySelector(".hmTipBody").textContent = body;
          for (const [part, text] of [
            [".hmTipDetail", detail],
            [".hmTipKeys", shortcut],
          ]) {
            const element = probe.querySelector(part);
            if (text) element.textContent = text;
            else element.remove();
          }
          host.append(probe);
          return probe;
        });
        document.body.append(host);
        try {
          return hints.map((probe) => {
            const { width, height } = probe.getBoundingClientRect();
            return {
              width,
              height,
              overflow: probe.scrollWidth > probe.clientWidth + 1,
            };
          });
        } finally {
          host.remove();
        }
      },
      { cases, dark },
    );
    for (const [i, size] of sizes.entries()) {
      const label = cases[i].title;
      assert.equal(size.overflow, false, label);
      for (const [left, top] of [
        [0, 0],
        [width - 48, 0],
        [0, height - 32],
        [width - 48, height - 32],
        [width / 2 - 24, height / 2 - 16],
      ]) {
        const stop = {
          left: width - 270,
          top: height - 50,
          width: 260,
          height: 40,
        };
        const pos = placement(
          { left, top, width: 48, height: 32 },
          size,
          viewport,
          stop,
        );
        assert.ok(
          pos &&
            pos.top >= 10 &&
            pos.left >= 10 &&
            pos.top + size.height <= height - 10 &&
            pos.left + size.width <= width - 10 &&
            (pos.left + size.width <= stop.left ||
              pos.top + size.height <= stop.top),
          label,
        );
      }
    }
  }
  console.log(
    "HM_HELP_LAYOUT_OK",
    cases.length,
    "shared hints in both themes",
    width,
    height,
  );
}

// Isolated simulator fixture. No access to serial ports or the main session.
export async function inspectTooltips(browser, url) {
  const page = await browser.newPage({
    viewport: { width: 1380, height: 900 },
  });
  page.setDefaultTimeout(7500);
  const errors = [],
    calls = [];
  const model = "Linear resistor 10 kΩ";
  let stopped = false;
  page.on("pageerror", (e) => errors.push(e.message));
  await page.exposeFunction("__hmTestExchange", (q) => {
    calls.push(q.op);
    const ok = (data) => ({ id: q.id, ok: true, data });
    switch (q.op) {
      case "hello":
        return ok({ version: "fixture", models: [model], ports: [] });
      case "preview":
        return ok({ min: 0, max: 1, last: 1, values: [0, 1], total: 2 });
      case "connect":
        return ok({ label: model, debug: true, fast: true });
      case "start":
        return ok({ runId: "1", total: 2 });
      case "stop":
        stopped = true;
        return ok({});
      case "poll":
        return ok({
          runId: "1",
          total: 2,
          offset: q.offset,
          count: 1,
          points: q.offset ? [] : [[0.1, 0.00001, 0.1]],
          output: !stopped,
          state: stopped ? "stopped" : "running",
          backupSaved: stopped,
        });
      default:
        errors.push(q.op);
        return ok({});
    }
  });
  const popup = page.getByRole("tooltip");
  const gone = () => popup.waitFor({ state: "detached" });
  async function expectHint(trigger, pattern) {
    // The previous hint can stay visible while the pointer crosses controls.
    // Wait for this control's description, even if it already has other IDs.
    await page.waitForFunction(
      (control) => {
        const tip = document.querySelector('[role="tooltip"]');
        return (
          !!tip?.id &&
          control
            .getAttribute("aria-describedby")
            ?.split(/\s+/)
            .includes(tip.id)
        );
      },
      await trigger.elementHandle(),
    );
    await popup.waitFor();
    assert.match(await popup.innerText(), pattern);
  }
  async function check(trigger, pattern) {
    await trigger.hover();
    await expectHint(trigger, pattern);
    assert.ok(
      await popup.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return (
          r.left >= 0 &&
          r.top >= 0 &&
          r.right <= innerWidth &&
          r.bottom <= innerHeight &&
          el.contains(
            document.elementFromPoint(
              r.left + r.width / 2,
              r.top + r.height / 2,
            ),
          )
        );
      }),
      "Popup clipped, occluded or off screen",
    );
  }
  try {
    await page.goto(url);
    const detect = page.getByRole("button", {
      name: "Detect COM",
      exact: true,
    });
    await check(detect, /without opening/);
    assert.equal(await page.locator("dialog [role=tooltip]").count(), 1);
    assert.ok(!calls.includes("connect") && !calls.includes("ports"));
    await page
      .getByRole("button", { name: "Use simulator", exact: true })
      .click();
    await gone();
    await page.locator("footer .start:enabled").waitFor();
    const settings = page
      .locator("header .commands > button")
      .filter({ hasText: "Settings" });
    const quantity = page.getByLabel("Compliance", { exact: true });
    await settings.hover();
    await page.waitForTimeout(140);
    assert.equal(
      await popup.count(),
      0,
      "Tooltip opened during a pass over the toolbar",
    );
    await page.mouse.move(2, 2);
    await check(settings, /backup/i);
    await page.keyboard.press("Escape");
    await gone();
    await check(quantity, /Current compliance/);
    await page.mouse.move(2, 2);
    await gone();
    const direction = page.getByLabel("Source → Measure");
    await direction.selectOption("CURR");
    await check(quantity, /Voltage compliance/);
    await direction.selectOption("VOLT");
    await page
      .locator(".editor details summary")
      .filter({ hasText: "Ranges" })
      .click();
    const nplc = page.getByLabel("NPLC", { exact: true });
    await check(nplc, /20 ms at 50 Hz/);
    await checkHelpLayout(page, popup);
    assert.equal(
      await nplc.getAttribute("aria-describedby"),
      await popup.getAttribute("id"),
    );

    const editor = await page.locator(".editor").boundingBox();
    assert.ok((await popup.boundingBox()).x >= editor.x + editor.width);
    await popup.hover();
    await page.waitForTimeout(180);
    assert.equal(await popup.count(), 1, "Tooltip vanished while being read");
    await page.keyboard.press("Escape");
    await gone();
    assert.equal(await nplc.getAttribute("aria-describedby"), null);
    await page.mouse.move(2, 2);
    await check(nplc, /20 ms at 50 Hz/);
    const auto = page.getByRole("checkbox", { name: "Auto source" });
    const checked = await auto.isChecked();
    const box = await auto.boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    assert.equal(await auto.isChecked(), !checked, "Hint blocked the next row");
    await auto.click();
    await page.mouse.move(2, 2);
    await nplc.fill("0.5");
    await page.keyboard.press("Tab");
    await expectHint(page.getByLabel("Delay", { exact: true }), /delay/i);
    await page.keyboard.press("Shift+Tab");
    await expectHint(nplc, /10 ms at 50 Hz/);
    await page.keyboard.press("Escape");
    await gone();
    assert.ok(await nplc.evaluate((e) => document.activeElement === e));
    assert.deepEqual(
      calls.filter((op) => !["connect", "hello", "preview"].includes(op)),
      [],
    );
    await page.setViewportSize({ width: 800, height: 600 });
    // A temporary explanation must coexist with any permanent description.
    await nplc.evaluate((field) => {
      const help = document.createElement("span");
      help.hidden = true;
      help.id = "nplc-context";
      help.textContent = "Integration time";
      field.after(help);
      field.setAttribute("aria-describedby", help.id);
    });
    await check(nplc, /10 ms at 50 Hz/);
    await checkHelpLayout(page, popup);
    assert.match(await nplc.getAttribute("aria-describedby"), /^nplc-context /);
    await page.keyboard.press("Escape");
    await gone();
    assert.equal(await nplc.getAttribute("aria-describedby"), "nplc-context");
    await nplc.evaluate((field) => {
      field.removeAttribute("aria-describedby");
      document.getElementById("nplc-context").remove();
    });
    const device = page.getByRole("textbox", { name: "Device", exact: true });
    const original = await device.inputValue();
    await device.fill("W".repeat(512) + "123");
    await check(
      page.getByRole("button", { name: "Increment device number" }),
      /W124/,
    );
    const detail = popup.locator(".hmTipDetail");
    assert.ok(await detail.evaluate((el) => el.scrollHeight > el.clientHeight));
    await detail.hover();
    await page.mouse.wheel(0, 1000);
    await page.waitForFunction(
      () => document.querySelector(".hmTipDetail")?.scrollTop > 0,
    );
    await page.keyboard.press("Escape");
    await gone();
    await device.fill(original);
    const more = page
      .locator("header .commands > button")
      .filter({ hasText: "More" });
    await check(more, /commands/i);
    await more.click();
    await check(page.locator("header .menu button").last(), /version/i);
    await page.keyboard.press("Escape");
    await gone();
    assert.equal(await page.locator("header .menu").count(), 0);
    const start = page.locator("footer .start");
    const pause = page.locator("footer .pause");
    await check(pause, /Available during a run/);
    await start.click();
    await page.mouse.move(2, 2);
    await page.locator("footer .pause:enabled").waitFor();
    await page.locator(".meterActions [aria-label=Details]").click();
    const stopRow = page.locator("dialog .dialogStop");
    await check(stopRow.locator("button"), /request output off/);
    const bubble = await popup.boundingBox();
    assert.ok(bubble.y + bubble.height <= (await stopRow.boundingBox()).y);
    await page.locator("dialog [aria-label=Close]").click();
    await gone();
    assert.equal(stopped, false);
    // A non-modal legend must never swallow the operator's Stop shortcut.
    await page.locator(".plotFocus").click();
    await page.locator(".legendToggle").click();
    await page.locator(".fullLegend").waitFor();
    // Cross directly from an open hint to the adjacent control.
    await check(start, /Wait for the current run/);
    await check(pause, /Bias can remain on/);
    assert.equal(await start.getAttribute("aria-describedby"), null);
    assert.ok(
      await page.locator("footer .stop").evaluate((button) => {
        const r = button.getBoundingClientRect();
        return button.contains(
          document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2),
        );
      }),
    );
    assert.ok(await page.locator(".fullLegend").isVisible());
    await page.keyboard.press("Escape");
    await gone();
    await page.locator(".fullLegend").waitFor({ state: "hidden" });
    await page.locator(".meter em").filter({ hasText: "Stopped" }).waitFor();
    assert.equal(calls.filter((op) => op === "stop").length, 1);
    assert.deepEqual(errors, []);
    console.log(
      "HM_HELP_OK modal, delayed hover, focus, live values, overflow, disabled actions and Escape Stop",
    );
  } finally {
    await page.close();
  }
}
