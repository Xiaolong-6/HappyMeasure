import assert from "node:assert/strict";

// Exercise the native entry points without opening an OS utility or a site.
async function inspectFirstConnection(page, setup, button, capture) {
  const guide = button("First-time setup");
  const manager = button("Open Device Manager");
  const links = [
    ["FTDI", "ftdi"],
    ["Prolific PL2303", "prolific"],
    ["WCH CH340/CH341", "wch"],
    ["Silicon Labs CP210x", "silabs"],
  ];
  await page.evaluate(() => {
    window.isTauri = true;
    window.setupCalls = [];
    window.open = (...args) => window.setupCalls.push(["window.open", args]);
    window.__TAURI_INTERNALS__ = {
      async invoke(cmd, args) {
        window.setupCalls.push([cmd, args]);
        if (cmd === "open_device_manager" || args.project === "ftdi")
          throw Error("Launch blocked");
      },
    };
  });
  assert.equal(await guide.getAttribute("aria-expanded"), "false");
  assert.ok(await manager.isHidden());
  const previous = page.viewportSize();
  await page.setViewportSize({ width: 800, height: 600 });
  await guide.press("Enter");
  await manager.waitFor();
  assert.equal(await guide.getAttribute("aria-expanded"), "true");
  assert.ok(
    await setup.locator(".firstConnection").evaluate((el) => {
      const box = el.getBoundingClientRect();
      const dialog = el.closest("dialog");
      const header = dialog
        .querySelector(".dialogHead")
        .getBoundingClientRect();
      const actions = dialog
        .querySelector(".verifyActions")
        .getBoundingClientRect();
      return box.top >= header.bottom && box.bottom <= actions.top;
    }),
    "First-time setup is covered by the fixed title or actions at 800×600",
  );
  const text = await setup.innerText();
  for (const hint of [/RS-232/i, /NI-VISA/i, /COM & LPT/i, /baud/i])
    assert.match(text, hint);
  assert.deepEqual(await page.evaluate(() => window.setupCalls), []);
  await page.mouse.move(1, 1);
  await capture(page, "First-connection");
  const alert = setup.locator(".firstConnection").getByRole("alert");
  for (const [label, project] of links) {
    await button(label).click();
    if (project === "ftdi")
      await alert
        .filter({ hasText: /could not open the driver page/i })
        .waitFor();
    else await alert.waitFor({ state: "hidden" });
  }
  await manager.click();
  await alert.filter({ hasText: /Win\s*\+\s*X/i }).waitFor();
  assert.deepEqual(await page.evaluate(() => window.setupCalls), [
    ...links.map(([, project]) => ["open_project_link", { project }]),
    ["open_device_manager", {}],
  ]);
  await page.evaluate(() => {
    window.isTauri = false;
  });
  await guide.click();
  assert.ok(await manager.isHidden());
  await page.setViewportSize(previous);
  await button("Simulator").click();
  assert.ok(await guide.isHidden());
  await button("Serial instrument").click();
}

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
  let portDescriptions = { COM8: "USB-SERIAL CH340" };
  let failure = "";
  let outputAlert = "";
  let key = identity;
  let serialModel = "2401";
  page.on("pageerror", (e) => unexpected.push(e.message));
  await page.exposeFunction("__hmTestExchange", (req) => {
    requests.push(req);
    const ok = (data) => ({ id: req.id, ok: true, data });
    const error = (error) => ({ id: req.id, ok: false, error });
    switch (req.op) {
      case "hello":
        return ok({
          version: "fixture",
          models: [model],
          ports,
          portDescriptions,
        });
      case "ports":
        return ok({ ports, portDescriptions });
      case "preview": {
        const c = req.config;
        const fixed = !c.debug && !c.auto_measure_range;
        if (fixed && serialModel === "2425" && c.measure_range === 1e-6)
          return error("Keithley 2425 fixed measure range unavailable.");
        const values =
          c.mode === "CURR"
            ? Array.from({ length: 51 }, (_, i) => i / 1e6)
            : Array.from({ length: 86 }, (_, i) => (i - 20) / 100);
        return ok({
          total: values.length,
          values,
          min: values[0],
          max: values.at(-1),
          last: values.at(-1),
          ...(fixed && c.measure_range === 1e-4
            ? { rangeCompliance: 105e-6 }
            : {}),
        });
      }
      case "connect":
        if (req.config.debug)
          return ok({ label: model, debug: true, fast: true });
        if (failure) return error(failure);
        return ok({
          label: "Keithley " + serialModel + " · COM3",
          model: serialModel,
          debug: false,
          fast: serialModel === "2401",
          ...(serialModel === "2425" && {
            currentRangesA: [1e-5, 1e-4, 1e-3, 0.01, 0.1, 1, 3],
            voltageRangesV: [0.2, 2, 20, 100],
          }),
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
  const foundPorts = () =>
    port.evaluate((select) =>
      Array.from(select.options, ({ value, label }) => [value, label]).filter(
        ([value]) => value,
      ),
    );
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
    assert.deepEqual(await foundPorts(), [["COM8", "COM8 — USB-SERIAL CH340"]]);
    ports = [];
    portDescriptions = undefined;
    await button("Detect COM").click();
    await setup
      .locator(".portHint")
      .filter({ hasText: /driver/i })
      .waitFor();
    assert.deepEqual(await foundPorts(), []);
    assert.ok(await verify.isDisabled());
    await inspectFirstConnection(page, setup, button, capture);
    assert.ok(
      requests.every(({ op }) =>
        ["hello", "preview", "ports", "recovery_state"].includes(op),
      ),
      "Setup help sent an instrument command",
    );
    assert.equal(await saved(), null);
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    assert.ok(await start.isDisabled());
    await instrument.click();
    await unverified();
    ports = ["COM8", "COM3"];
    portDescriptions = { COM3: "USB Serial Port (FTDI)" };
    await button("Detect COM").click();
    await port.selectOption("COM3");
    assert.deepEqual(await foundPorts(), [
      ["COM8", "COM8"],
      ["COM3", "COM3 — USB Serial Port (FTDI)"],
    ]);
    await baud.selectOption("38400");
    await setup.getByText("Front", { exact: true }).click();
    await setup.getByText("4-wire", { exact: true }).click();
    assert.ok(requests.some((r) => r.op === "ports"));
    assert.deepEqual(attempts(), [], "Setup or detection opened a port");
    await automatic.check();
    await page.mouse.move(1, 1);
    await capture(page, "Instrument-Setup");
    for (const message of [
      "Could not open COM3. Close other apps using this port, check the adapter and try Detect COM again.",
      "No valid instrument reply on COM3. Check the cable, RS-232 mode, baud rate and LF or CR+LF terminator.",
      "Detected Keithley 2450. Select a supported Keithley model (2400, 2400-LV, 2401, 2410, 2420, 2425, 2430, 2440).",
    ]) {
      failure = message;
      requests.length = 0;
      await verify.click();
      await setup
        .locator(".connectionError")
        .filter({ hasText: message })
        .waitFor();
      await unverified();
      assert.equal(attempts().length, 1);
      assert.equal(
        await saved(),
        null,
        "A failed first attempt granted consent",
      );
    }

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
    assert.doesNotMatch(profile, /FTDI|USB Serial Port|portDescriptions/);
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
    assert.match(await dialog.innerText(), /Keithley 2401.*Voltage → Current/);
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
    await setup
      .locator(".connectionError.portHint")
      .filter({ hasText: /COM3.*reconnect.*Detect COM/i })
      .waitFor();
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

    // Same port, new meter. Only manual verification can authorize startup.
    // The preview and capability hints must follow the verified connection.
    serialModel = "2425";
    key = "ef".repeat(32);
    await automatic.check();
    await verify.click();
    await ready();
    assert.doesNotMatch(await saved(), /currentRangesA|voltageRangesV|2425/);
    await restart();
    assert.equal((await ready()).expectedIdentity, key);
    assert.ok(
      requests.findLastIndex((r) => r.op === "preview") >
        requests.findLastIndex((r) => r.op === "connect"),
      "Automatic verification reused an offline preview",
    );
    assert.match(await instrument.innerText(), /2425.*COM3/);
    await instrument.click();
    await dialog.getByText(/Standard only/).waitFor();
    if (visual) await capture(page, "Standard-Only");
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    const editor = page.locator(".editor");
    const mode = (name) => editor.getByRole("button", { name, exact: true });
    await mode("Time").click();
    assert.ok(await mode("Fast").isDisabled());
    assert.ok(await mode("Custom").isDisabled());
    assert.ok(await mode("Standard").isEnabled());
    await mode("Step").click();
    await editor.getByLabel("Source → Measure").selectOption("CURR");
    await start.click();
    await button("Enable output and start").waitFor();
    assert.match(await dialog.innerText(), /Keithley 2425.*Current → Voltage/);
    await button("Cancel").click();
    await editor.getByLabel("Source → Measure").selectOption("VOLT");
    await editor.locator("summary").filter({ hasText: "Ranges" }).click();
    await editor.getByLabel("Auto measure", { exact: true }).uncheck();
    const readRange = editor.getByLabel("Measure range", { exact: true });
    await readRange.fill("1 µA");
    await editor.getByText(/2425 fixed measure range unavailable/).waitFor();
    assert.ok(await start.isDisabled());
    await readRange.fill("100 µA");
    await page.locator("footer .start:enabled").waitFor();
    await page.mouse.move(1, 1);
    await readRange.hover();
    await page
      .getByRole("tooltip")
      .filter({ hasText: "10 µA, 100 µA" })
      .waitFor();
    await start.click();
    await button("Enable output and start").waitFor();
    const confirmation = await dialog.innerText();
    assert.match(confirmation, /Keithley 2425.*Voltage → Current/);
    assert.match(confirmation, /effective compliance to 105 µA/);
    assert.match(confirmation, /Set compliance\s+1 mA/);
    if (visual) await capture(page, "Review-output-2425");
    await button("Cancel").click();
    assert.ok(!requests.some((r) => r.op === "start"));
    await instrument.click();
    await button("Disconnect").click();
    await button("Disconnect").waitFor({ state: "hidden" });
    await restart();
    await unverified();
    await button(/Use simulator/i).click();
    assert.ok((await ready()).config.debug);
    await restart();
    assert.ok((await ready()).config.debug);
    assert.match(await instrument.innerText(), /Simulator/i);
    assert.deepEqual(unexpected, []);
    console.log(
      "HM_CONNECTIONS_OK first use, driver links, port descriptions, verification errors, consent, identity, missing port, output review, 2425 limits, disconnect and simulator",
    );
  } finally {
    await context.close();
  }
}
