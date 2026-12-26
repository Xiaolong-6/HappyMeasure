import assert from "node:assert/strict";

// Isolate the simulated close refusal from the shared measurement session.
// No ports, real devices, native dialogs, or writes to the filesystem.
export async function inspectUnsaved(browser, url, visual) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
  });
  const page = await context.newPage();
  if (visual) {
    await page.addInitScript(
      (dark) => localStorage.setItem("hm:prefs", JSON.stringify({ dark })),
      visual.dark,
    );
  }
  page.setDefaultTimeout(10000);
  const model = "Linear resistor 10 kΩ";
  const runId = "completed-without-backup";
  const calls = [];
  const unexpected = [];
  const failure = {
    runId: "write-failure",
    name: "Blocked backup",
    error: "Disk full",
  };
  let pending = [];
  page.on("pageerror", (e) => unexpected.push(e.message));
  await page.exposeFunction("__hmTestExchange", (req) => {
    calls.push(req);
    const ok = (data) => ({ id: req.id, ok: true, data });
    switch (req.op) {
      case "hello":
        return ok({ version: "fixture", models: [model], ports: [] });
      case "preview":
        return ok({ total: 2, values: [0, 0.1], min: 0, max: 0.1, last: 0.1 });
      case "connect":
        if (req.config.debug)
          return ok({ label: model, debug: true, fast: true });
        break;
      case "start":
        if (req.config.debug && req.autoBackup === false)
          return ok({ runId, total: 2 });
        break;
      case "poll":
        pending = [{ runId, name: "Device 01", error: "" }, failure];
        return ok({
          runId,
          offset: 0,
          count: 2,
          total: 2,
          state: "completed",
          output: false,
          points: [
            [0, 0, 0.02],
            [0.1, 1e-5, 0.1],
          ],
          backupSaved: false,
        });
      case "recovery_state":
        return ok({ pending, outputAlert: "" });
      case "export":
        return ok({ csv: "fixture" });
      case "discard_unsaved":
        if (req.runId === runId && req.confirmed === true) {
          pending = [failure];
          return ok({});
        }
    }
    unexpected.push(req.op);
    return { id: req.id, ok: false, error: "Unexpected fixture request" };
  });
  let cancelled = 0;
  await page.exposeFunction("__hmTestSave", () => {
    cancelled++;
    return "";
  });
  const dialog = page.locator('dialog[aria-label="Recovery"][open]');
  const row = dialog.locator(".pendingTrace").filter({ hasText: "Device 01" });
  const failed = dialog
    .locator(".pendingTrace")
    .filter({ hasText: "Blocked backup" });
  const button = (el, name) => el.getByRole("button", { name, exact: true });
  const writes = () =>
    calls.filter((req) =>
      ["discard_unsaved", "backup", "export_saved", "remove"].includes(req.op),
    );
  try {
    await page.goto(url);
    await button(page, "Use simulator").click();
    await page.locator("footer .start:enabled").waitFor();
    await button(page, "Settings").click();
    await button(page, "Data & recovery").click();
    await page.getByLabel("Back up completed measurements").uncheck();
    await page.keyboard.press("Escape");
    await page.locator("footer .start").click();
    await page.locator(".trace-table").getByText("In memory").waitFor();
    await page.evaluate(() =>
      window.dispatchEvent(new Event("hm-close-blocked")),
    );
    await row.waitFor();
    assert.match(await row.innerText(), /Automatic backup was off/);
    assert.match(await failed.innerText(), /Backup failed.*Disk full/);
    assert.equal(await button(failed, "Discard…").count(), 0);
    if (visual) await visual.capture(page, "Recovery");
    await button(row, "Save CSV as…").click();
    await button(row, "Discard…").click();
    assert.equal(cancelled, 1);
    await button(row, "Keep readings").click();
    await button(dialog, "Cancel").click();
    await dialog.waitFor({ state: "hidden" });
    assert.deepEqual(writes(), []);
    await page
      .locator(".rescue")
      .filter({ hasText: "Unsaved measurements" })
      .click();
    await button(row, "Discard…").click();
    assert.match(await row.getByRole("alert").innerText(), /Device 01/);
    if (visual) await visual.capture(page, "Discard-review");
    assert.deepEqual(writes(), []);
    await button(row, "Confirm discard").click();
    await row.waitFor({ state: "detached" });
    assert.deepEqual(
      writes().map(({ op, runId, confirmed }) => ({ op, runId, confirmed })),
      [{ op: "discard_unsaved", runId, confirmed: true }],
    );
    assert.ok(await failed.isVisible());
    assert.deepEqual(unexpected, []);
    console.log(
      "HM_UNSAVED_OK save cancellation, keep, close refusal, per-trace discard, backup failure guard",
    );
  } finally {
    await context.close();
  }
}
