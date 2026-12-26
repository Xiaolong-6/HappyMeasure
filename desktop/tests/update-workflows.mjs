import assert from "node:assert/strict";

// Isolated command bridge. Exercise the exact UI contract with no network,
// no installation, no real instrument and no effect on the main workflow.
export async function inspectUpdates(browser, url, visual) {
  const page = await browser.newPage({
    viewport: { width: 1380, height: 900 },
  });
  if (visual) {
    await page.addInitScript((dark) => {
      // Set the theme only on first launch. Reload must retain the update
      // preference changed by the operator during this fixture.
      if (localStorage.getItem("hm:prefs") === null)
        localStorage.setItem("hm:prefs", JSON.stringify({ dark }));
    }, visual.dark);
  }
  page.setDefaultTimeout(7500);
  const model = "Linear resistor 10 kΩ",
    calls = [],
    errors = [];
  const release = {
    status: "available",
    installed: true,
    installable: true,
    version: "1.2.0-beta.25",
    notes: "Measurement improvements. <em>Plain text</em>",
  };
  let engineId = "original";
  let reply = release,
    pending = [],
    stopped = false,
    failCheck = false,
    rejectInstallation;
  const count = (cmd) => calls.filter((c) => c.cmd === cmd).length;
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(() => {
    window.isTauri = true;
    window.__TAURI_INTERNALS__ = {
      invoke: (cmd, args) => window.testUpdates(cmd, args),
    };
  });
  await page.exposeFunction("testUpdates", (cmd, args) => {
    calls.push({ cmd, args });
    if (cmd === "check_update") {
      if (failCheck) throw new Error("Offline");
      return reply;
    }
    if (cmd === "open_releases" || cmd === "open_project_link") return;
    if (cmd === "install_update")
      return new Promise((_, reject) => {
        rejectInstallation = reject;
      });
    errors.push(cmd);
  });
  await page.exposeFunction("__hmTestExchange", (q) => {
    const ok = (data) => ({ id: q.id, ok: true, data });
    switch (q.op) {
      case "hello":
        return ok({ engineId, version: "1.2b24", models: [model], ports: [] });
      case "preview":
        return ok({ min: 0, max: 1, last: 1, values: [0, 1], total: 2 });
      case "connect":
        return ok({ debug: true, label: model, fast: true });
      case "recovery_state":
        return ok({ engineId, pending, outputAlert: "" });
      case "start":
        return ok({ runId: "A", total: 2 });
      case "stop":
        stopped = true;
        return ok({});
      case "poll":
        return ok({
          runId: "A",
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
  const button = (name) => page.getByRole("button", { name, exact: true });
  // The update badge and the disconnected instrument label can move
  // Settings or About into More, even on a wide Windows desktop.
  async function openCommand(name) {
    const header = page.locator("header");
    const command = header.getByRole("button", { name, exact: true });
    if (!(await command.isVisible()))
      await header.getByRole("button", { name: "More", exact: true }).click();
    await command.click();
  }
  const ready = () => page.locator("footer .start:enabled").waitFor();
  const badge = button("Update available · " + release.version);
  const panel = page.locator("dialog .updateSection");
  const check = button("Check for updates");
  const review = button("Review update");
  const install = button("Install and restart");
  const close = () => page.keyboard.press("Escape");
  const links = [
    [
      "GitHub repository",
      "repository",
      "https://github.com/Xiaolong-6/HappyMeasure",
    ],
    [
      "User guide",
      "guide",
      "https://github.com/Xiaolong-6/HappyMeasure/blob/main/docs/REACT_DESKTOP.md",
    ],
    ["IV Fitter", "fitter", "https://xiaolong-6.github.io/HM-IV-Fitter/"],
    [
      "Map Reconstruction",
      "map",
      "https://xiaolong-6.github.io/HM-Map-Reconstruction/",
    ],
  ];
  try {
    await page.goto(url);
    await button("Use simulator").waitFor();
    await page.waitForTimeout(1700);
    assert.equal(
      calls.length,
      0,
      "Update request interrupted initial instrument selection",
    );
    await button("Use simulator").click();
    await ready();
    await badge.waitFor();
    assert.equal(count("check_update"), 1);
    assert.equal(count("install_update"), 0);
    assert.equal(await page.locator("dialog[open]").count(), 0);
    await page.setViewportSize({ width: 800, height: 600 });
    await button("More").click();
    await page.locator("header .menu").waitFor();
    assert.ok(
      await page
        .locator("header")
        .evaluate((h) => h.scrollWidth <= h.clientWidth + 1),
    );
    await close();
    await badge.click();
    const versions = panel.locator("dd");
    assert.equal(await versions.nth(0).innerText(), "1.2b24");
    assert.equal(await versions.nth(1).innerText(), "1.2b25");
    const lastCheck = panel.locator("dd time");
    const checkedAt = await lastCheck.getAttribute("datetime");
    assert.ok(Date.parse(checkedAt) > 0);
    assert.ok(await panel.evaluate((p) => p.scrollWidth <= p.clientWidth + 1));
    assert.equal(count("open_project_link"), 0);
    if (visual) await visual.capture(page, "Update-available");
    for (const [label] of links) await button(label).click();
    assert.deepEqual(
      calls.filter((c) => c.cmd === "open_project_link").map((c) => c.args),
      links.map(([, project]) => ({ project })),
    );
    assert.equal(page.url(), url);
    // Exercise the Vite-only fallback without opening any real sites.
    await page.evaluate(() => {
      window.isTauri = false;
      window.previewLinks = [];
      window.open = (...args) => window.previewLinks.push(args);
    });
    for (const [label] of links) await button(label).click();
    assert.deepEqual(
      await page.evaluate(() => window.previewLinks),
      links.map(([, , target]) => [target, "_blank", "noopener,noreferrer"]),
    );
    await page.evaluate(() => {
      window.isTauri = true;
    });
    assert.equal(count("open_project_link"), links.length);
    assert.equal(page.url(), url);
    await panel.getByText("Release notes").click();
    assert.match(await panel.innerText(), /<em>Plain text<\/em>/);
    await button("Later").click();
    await badge.waitFor({ state: "detached" });
    await page.setViewportSize({ width: 1380, height: 900 });
    await page.reload();
    await ready();
    await page.waitForTimeout(1850);
    assert.equal(
      count("check_update"),
      1,
      "Second startup within a day checked again",
    );
    await openCommand("About");
    // A cached result is history only, never an install offer.
    assert.equal(await review.count(), 0);
    assert.equal(await versions.nth(1).innerText(), "1.2b25");
    assert.equal(await lastCheck.getAttribute("datetime"), checkedAt);
    reply = { status: "unpublished", installed: true };
    await check.click();
    await panel.getByText(/update feed is unavailable/).waitFor();
    if (visual) await visual.capture(page, "Update-unavailable");
    assert.equal(await versions.nth(1).innerText(), "1.2b25");
    assert.equal(
      await panel.locator("small time").getAttribute("datetime"),
      checkedAt,
    );
    assert.ok(await button("Open GitHub Releases").isEnabled());
    reply = { status: "current", installed: true, version: "1.2.0-beta.23" };
    await check.click();
    await panel.getByText(/reports an older version/).waitFor();
    reply = { ...reply, version: "1.2.0-beta.24" };
    await check.click();
    await panel.getByText(/up to date/).waitFor();
    if (visual) await visual.capture(page, "Update-current");
    assert.equal(await versions.nth(1).innerText(), "1.2b24");
    assert.equal(await panel.locator("small time").count(), 0);
    reply = release;
    await check.click();
    await review.waitFor();
    failCheck = true;
    await check.click();
    await panel.getByText(/Offline/).waitFor();
    if (visual) await visual.capture(page, "Update-offline");
    assert.equal(await review.count(), 0);
    assert.equal(await badge.count(), 0);
    assert.equal(await versions.nth(1).innerText(), "1.2b25");
    await button("Open GitHub Releases").click();
    assert.equal(count("open_releases"), 1);
    const history = await page.evaluate(() =>
      JSON.parse(localStorage.getItem("hm:updateHistory")),
    );
    assert.equal(history.status, "failed");
    assert.deepEqual(Object.keys(history).sort(), [
      "checkedAt",
      "feed",
      "status",
    ]);
    assert.deepEqual(Object.keys(history.feed).sort(), ["seenAt", "version"]);
    failCheck = false;
    for (const [installed, installable] of [
      [false, false],
      [true, false],
      [true, undefined],
    ]) {
      reply = { ...release, installed, installable };
      await check.click();
      await panel
        .getByText(installed ? /requires a manual update/ : /portable copy/)
        .waitFor();
      assert.equal(await review.count(), 0);
      await button("Open GitHub Releases").click();
    }
    assert.equal(count("open_releases"), 4);
    reply = release;
    await check.click();
    await review.waitFor();
    await close();
    await page.locator("footer .start").click();
    await page.locator("footer .stop:enabled").waitFor();
    await openCommand("About");
    await page.setViewportSize({ width: 800, height: 600 });
    assert.ok(await review.isDisabled());
    if (visual) await visual.capture(page, "Update-live");
    assert.ok(
      await button("Stop measurement").evaluate((el) => {
        const rect = el.getBoundingClientRect();
        return rect.top >= 0 && rect.bottom <= innerHeight;
      }),
    );
    await button("Stop measurement").click();
    await ready();
    await review.click();
    await install.waitFor();
    if (visual) await visual.capture(page, "Update-review");
    assert.ok(
      await install.evaluate((el) => {
        const rect = el.getBoundingClientRect();
        return rect.top >= 0 && rect.bottom <= innerHeight;
      }),
    );
    await install.dispatchEvent("click", { detail: 2 });
    assert.equal(
      count("install_update"),
      0,
      "Review installed without confirmation",
    );
    await install.click();
    await panel.getByText(/Downloading and verifying/).waitFor();
    assert.ok(await page.locator("footer .start").isDisabled());
    await close();
    assert.ok(await panel.isVisible());
    assert.ok(await button("Close").isDisabled());
    for (const [label] of links) assert.ok(await button(label).isDisabled());
    await page.setViewportSize({ width: 1380, height: 900 });
    assert.deepEqual(
      calls.filter((c) => c.cmd === "install_update").map((c) => c.args),
      [{ version: release.version }],
    );
    rejectInstallation(new Error("Update verification failed."));
    await page
      .locator("dialog")
      .getByText(/Update verification failed/)
      .waitFor();
    await ready();
    await review.click();
    await install.waitFor();
    pending = [{ runId: "A", name: "Still in memory", error: "" }];
    await install.click();
    await page.locator('dialog[aria-label="Recovery"][open]').waitFor();
    assert.equal(
      count("install_update"),
      1,
      "Install ignored a new unsaved result",
    );
    await button("Cancel").click();
    const rows = page.locator(".trace-name");
    assert.equal(await rows.count(), 1);
    // A refused close keeps the engine alive. A failed installer launch
    // after shutdown replaces it, so no old trace may remain exportable.
    pending = [];
    await page.evaluate(() =>
      window.dispatchEvent(new Event("hm-close-blocked")),
    );
    await page.locator(".rescue").waitFor({ state: "hidden" });
    assert.equal(await rows.count(), 1);
    // Exercise overflow navigation deterministically, regardless of fonts.
    await page.setViewportSize({ width: 1024, height: 768 });
    engineId = "replacement";
    await page.evaluate(() =>
      window.dispatchEvent(new Event("hm-close-blocked")),
    );
    await rows.waitFor({ state: "detached" });
    await page
      .getByText(/Measurement engine restarted/)
      .first()
      .waitFor();
    assert.ok(await page.locator("footer .start").isDisabled());
    assert.ok(!(await button("Settings").isVisible()));
    await openCommand("Settings");
    await button("Updates").click();
    await page.getByLabel("Check GitHub for updates daily when idle").uncheck();
    await close();
    await page.evaluate(() => localStorage.removeItem("hm:lastUpdateCheck"));
    await page.setViewportSize({ width: 1380, height: 900 });
    const before = count("check_update");
    await page.reload();
    await ready();
    await page.waitForTimeout(1800);
    assert.equal(count("check_update"), before);
    await openCommand("Settings");
    await button("Updates").click();
    await page.getByLabel("Check GitHub for updates daily when idle").check();
    failCheck = true;
    await close();
    await page.waitForFunction(
      () => localStorage.getItem("hm:lastUpdateCheck") !== null,
    );
    await page.waitForTimeout(150);
    assert.equal(count("check_update"), before + 1);
    assert.equal(
      await page.locator('dialog[open],.toast[role="alert"]').count(),
      0,
    );
    assert.ok(await page.locator("footer .start").isEnabled());
    await openCommand("About");
    await panel.getByText(/Offline/).waitFor();
    await page.reload();
    await ready();
    await openCommand("About");
    await panel.getByText(/last check failed/).waitFor();
    assert.equal(count("check_update"), before + 1);
    assert.deepEqual(errors, []);
    console.log(
      "HM_UPDATE_OK fixed project links, daily reminder, offline, Later, manual-only builds, confirmation, active Stop, pending data and failed install",
    );
  } catch (error) {
    // Identify the failing action without exposing local paths or page data.
    const line = error.stack?.match(/update-workflows\.mjs:(\d+):/);
    if (line) console.error("HM_UPDATE_FAILED line " + line[1]);
    throw error;
  } finally {
    await page.close();
  }
}
