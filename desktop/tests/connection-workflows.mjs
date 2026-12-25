import assert from "node:assert/strict";

// Isolate the serial UI from the engine completely. This fixture has no
// transport and cannot contact a port, enable output or acquire a reading.
export async function inspectConnections(browser, url, capture, visual) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  if (visual) {
    await page.addInitScript(
      (dark) => localStorage.setItem("hm:prefs", JSON.stringify({ dark })),
      visual.dark,
    );
  }
  const model = "Linear resistor 10 kΩ";
  const identity = "ab".repeat(32);
  const mismatch =
    "Instrument identity does not match the saved device. Check the port and verify manually.";
  const requests = [];
  const unexpected = [];
  let ports = ["COM8"];
  let failure = "";
  let outputAlert = "";
  let key = identity;
  page.on("pageerror", (e) => unexpected.push(e.message));
  await page.exposeFunction("__hmTestExchange", (req) => {
    requests.push(req);
    const ok = (data) => ({ id: req.id, ok: true, data });
    const error = (error) => ({ id: req.id, ok: false, error });
    switch (req.op) {
      case "hello":
        return ok({ version: "fixture", models: [model], ports });
      case "ports":
        return ok({ ports });
      case "preview": {
        const values = Array.from({ length: 86 }, (_, i) => (i - 20) / 100);
        return ok({
          total: values.length,
          values,
          min: -0.2,
          max: 0.65,
          last: 0.65,
        });
      }
      case "connect":
        if (req.config.debug)
          return ok({ label: model, debug: true, fast: true });
        if (failure) return error(failure);
        return ok({
          label: "Keithley 2401 · COM3",
          debug: false,
          fast: true,
          identityKey: key,
        });
      case "start":
        if (!req.confirmHardware || !req.launchId || req.config.debug) {
          unexpected.push("Invalid physical start request");
        }
        if (outputAlert)
          return {
            ...error("Instrument verification failed. Readback unavailable."),
            outputAlert,
          };
        return error(
          "Instrument verification failed. Instrument identity changed.",
        );
      case "disconnect":
        return ok({});
      case "recovery_state":
        return ok({ pending: [], outputAlert });
      default:
        unexpected.push(req.op);
        return error("Unexpected fixture request");
    }
  });
  const attempts = () => requests.filter((r) => r.op === "connect");
  const setup = page.locator(".instrumentSetup");
  const dialog = page.locator("dialog[open]");
  const button = (name) => dialog.getByRole("button", { name, exact: true });
  const port = setup.getByLabel("Serial port");
  const baud = setup.getByLabel("Baud rate");
  const automatic = setup.getByRole("checkbox", {
    name: /Verify automatically on startup/i,
  });
  const verify = button(/Verify & continue/i);
  const instrument = page.locator("header .hardware");
  const start = page.locator("footer .start");
  const saved = () =>
    page.evaluate(() => localStorage.getItem("hm:instrument"));
  const restart = async (profile) => {
    if (profile !== undefined)
      await page.evaluate(
        (p) => localStorage.setItem("hm:instrument", p),
        profile,
      );
    requests.length = 0;
    await page.reload();
  };
  const unverified = async () => {
    await setup.waitFor();
    await page.locator("header .hardware:enabled").waitFor();
    assert.ok(await start.isDisabled(), "Unverified instrument enabled Start");
  };
  const ready = async () => {
    await dialog.waitFor({ state: "hidden" });
    await page.locator("footer .start:enabled").waitFor();
    assert.equal(attempts().length, 1, "Expected exactly one verification");
    return attempts()[0];
  };
  try {
    await page.goto(url);
    await unverified();
    assert.equal(await automatic.isChecked(), false);
    assert.ok(await verify.isDisabled());
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    assert.ok(await start.isDisabled());
    await instrument.click();
    await unverified();
    ports = ["COM8", "COM3"];
    await button("Detect COM").click();
    await port.selectOption("COM3");
    await baud.selectOption("38400");
    await setup.getByText("Front", { exact: true }).click();
    await setup.getByText("4-wire", { exact: true }).click();
    assert.ok(requests.some((r) => r.op === "ports"));
    assert.deepEqual(attempts(), [], "Setup or detection opened a port");
    await automatic.check();
    await page.mouse.move(1, 1);
    await capture(page, "Instrument-Setup");
    failure = "No response. Check the port and baud rate.";
    await verify.click();
    await page.locator(".connectionError").waitFor();
    await unverified();
    assert.equal(attempts().length, 1);
    assert.equal(await saved(), null, "A failed first attempt granted consent");

    requests.length = 0;
    failure = "";
    await automatic.check();
    await verify.click();
    const first = await ready();
    assert.equal(first.config.debug, false);
    assert.equal(first.config.port, "COM3");
    assert.equal(first.config.baud_rate, 38400);
    assert.equal(first.config.terminal, "FRON");
    assert.equal(first.config.sense_mode, "4W");
    assert.ok(!first.autoVerify && !first.expectedIdentity);
    const profile = await saved();
    assert.ok(profile?.includes(identity));
    assert.ok(!("start" in JSON.parse(profile)), "Saved a measurement program");

    // The operator permitted one remembered target, never a scan or an
    // automatic measurement. Start must still stop at output review.
    await restart();
    const auto = await ready();
    assert.equal(auto.autoVerify, true);
    assert.equal(auto.expectedIdentity, identity);
    assert.deepEqual(auto.config, first.config);
    assert.match(await instrument.innerText(), /2401.*COM3/);
    assert.match(
      await page.locator("header .output").innerText(),
      /off.*verified/i,
    );
    await page.mouse.move(1, 1);
    await capture(page, "Instrument-Verified");
    await start.click();
    await button("Enable output and start").waitFor();
    assert.match(await dialog.innerText(), /COM3.*38400/);
    assert.match(await dialog.innerText(), /Front.*4-wire/);
    if (visual) await capture(page, "Review-output");
    await button("Cancel").click();
    assert.deepEqual(unexpected, []);

    // An adapter may stay open while its downstream target changes.
    assert.equal(requests.filter((r) => r.op === "start").length, 0);
    await start.click();
    await button("Enable output and start").click();
    await unverified();
    await page.locator(".connectionError").waitFor();
    assert.match(await dialog.innerText(), /Instrument identity changed/);
    assert.ok(!JSON.parse(await saved()).autoVerify);
    assert.match(await page.locator("header .output").innerText(), /unknown/i);
    assert.equal(requests.filter((r) => r.op === "start").length, 1);
    assert.equal(requests.filter((r) => r.op === "abort_start").length, 0);
    await restart();
    await unverified();
    assert.deepEqual(attempts(), []);

    await restart(profile);
    await ready();
    outputAlert = "Output OFF unconfirmed. Verify physical output.";
    await start.click();
    await button("Enable output and start").click();
    await page.locator('dialog[aria-label="Recovery"][open]').waitFor();
    if (visual) await capture(page, "Output-alert");
    await button("Done").click();
    await page.locator("footer .reviewAction").waitFor();
    assert.equal(await start.count(), 0);
    outputAlert = "";
    await restart(profile.replace(identity, "invalid"));
    await unverified();
    assert.deepEqual(
      attempts(),
      [],
      "Malformed identity attempted a connection",
    );

    ports = ["COM8"];
    await restart(profile);
    await unverified();
    await page.locator(".connectionError").waitFor();
    assert.deepEqual(attempts(), [], "Missing port must not trigger a scan");
    assert.ok(await verify.isDisabled());

    ports = ["COM8", "COM3"];
    failure = mismatch;
    await restart(profile);
    await unverified();
    await page.locator(".connectionError").waitFor();
    assert.equal(
      attempts().length,
      1,
      "Failure must not retry or silently select simulation",
    );
    assert.equal(attempts()[0].expectedIdentity, identity);
    assert.match(await dialog.innerText(), /identity does not match/i);
    await page.mouse.move(1, 1);
    await capture(page, "Instrument-Changed");
    await restart();
    await unverified();
    assert.deepEqual(attempts(), [], "Identity failure left permission armed");

    // Fail closed on an inconsistent success response too, even if a stale
    // engine claimed the replacement instrument was the expected one.
    failure = "";
    key = "cd".repeat(32);
    await restart(profile);
    await unverified();
    assert.equal(attempts()[0].expectedIdentity, identity);
    assert.ok(requests.some((r) => r.op === "disconnect"));

    // Explicitly verify again without granting startup permission.
    key = identity;
    requests.length = 0;
    await automatic.uncheck();
    await verify.click();
    const manual = await ready();
    assert.ok(!manual.autoVerify && !manual.expectedIdentity);
    await restart();
    await unverified();
    assert.equal(await port.inputValue(), "COM3");
    assert.equal(await baud.inputValue(), "38400");
    assert.equal(await automatic.isChecked(), false);
    assert.deepEqual(attempts(), []);

    // A verified instrument without a stable identity is manual-only.
    key = undefined;
    await automatic.check();
    await verify.click();
    await ready();
    await restart();
    await unverified();
    assert.deepEqual(attempts(), []);

    key = identity;
    await restart(profile);
    await ready();
    await instrument.click();
    await button("Disconnect").click();
    await button("Disconnect").waitFor({ state: "hidden" });
    await unverified();
    assert.ok(requests.some((r) => r.op === "disconnect"));
    await restart();
    await unverified();
    assert.deepEqual(attempts(), []);
    await button(/Use simulator/i).click();
    assert.ok((await ready()).config.debug);
    await restart();
    assert.ok((await ready()).config.debug);
    assert.match(await instrument.innerText(), /Simulator/i);
    assert.deepEqual(unexpected, []);
    console.log(
      "HM_CONNECTIONS_OK first use, consent, identity, missing port, output review, disconnect and simulator",
    );
  } finally {
    await context.close();
  }
}
