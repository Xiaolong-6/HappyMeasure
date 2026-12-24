import assert from "node:assert/strict";

// Isolated command bridge. Exercise the exact UI contract with no network,
// no installation, no real instrument and no effect on the main workflow.
export async function inspectUpdates(browser, url) {
  const page = await browser.newPage({
    viewport: { width: 1380, height: 900 },
  });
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
    if (cmd === "open_releases") return;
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
        return ok({ version: "fixture", models: [model], ports: [] });
      case "preview":
        return ok({ min: 0, max: 1, last: 1, values: [0, 1], total: 2 });
      case "connect":
        return ok({ debug: true, label: model, fast: true });
      case "recovery_state":
        return ok({ pending, outputAlert: "" });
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
  const ready = () => page.locator("footer .start:enabled").waitFor();
  const badge = button("Update available · " + release.version);
  const panel = page.locator("dialog .updateSection");
  const check = button("Check for updates");
  const review = button("Review update");
  const install = button("Install and restart");
  const close = () => page.keyboard.press("Escape");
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
    await button("About").click();
    reply = { status: "unpublished", installed: true };
    await check.click();
    await panel.getByText(/No update has been published/).waitFor();
    failCheck = true;
    await check.click();
    await panel.getByText(/Offline/).waitFor();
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
    assert.equal(count("open_releases"), 3);
    reply = release;
    await check.click();
    await review.waitFor();
    await close();
    await page.locator("footer .start").click();
    await page.locator("footer .stop:enabled").waitFor();
    await button("About").click();
    assert.ok(await review.isDisabled());
    await button("Stop measurement").click();
    await ready();
    await review.click();
    await install.waitFor();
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
    await button("Settings").click();
    await page.getByLabel("Check GitHub for updates daily when idle").uncheck();
    await close();
    await page.evaluate(() => localStorage.removeItem("hm:lastUpdateCheck"));
    const before = count("check_update");
    await page.reload();
    await ready();
    await page.waitForTimeout(1800);
    assert.equal(count("check_update"), before);
    await button("Settings").click();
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
    assert.deepEqual(errors, []);
    console.log(
      "HM_UPDATE_OK daily reminder, offline, Later, manual-only builds, confirmation, active Stop, pending data and failed install",
    );
  } finally {
    await page.close();
  }
}
