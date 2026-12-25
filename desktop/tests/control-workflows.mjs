import assert from "node:assert/strict";

// An isolated engine fixture can lose either direction of a message. The
// native package and acquisition tests separately cover real simulator data.
export async function inspectControl(browser, url) {
  for (const mode of [
    "overflow",
    "lost-start",
    "cancel-start",
    "lost-stop",
    "hung-poll",
    "launch",
    "live",
  ]) {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
    });
    page.setDefaultTimeout(10000);
    const model = "Linear resistor 10 kΩ";
    const ops = [],
      errors = [];
    let launch,
      stopped = false,
      dropped = false;
    const fault = ["launch", "live"].includes(mode);
    let pending = true;
    const run = { runId: "1", total: null };
    page.on("pageerror", (e) => errors.push(e.message));
    await page.addInitScript((model) => {
      localStorage.setItem(
        "hm:instrument",
        JSON.stringify({
          version: 1,
          debug: true,
          debug_model: model,
          port: "",
          baud_rate: 57600,
          terminal: "FRON",
          sense_mode: "2W",
          autoVerify: true,
        }),
      );
      localStorage.setItem(
        "hm:prefs",
        JSON.stringify({ columns: {}, refresh: "bad", dark: [], scale: 0 }),
      );
      localStorage.setItem("hm:log", "{}");
    }, model);
    await page.exposeFunction("__hmTestExchange", (q) => {
      const ok = (data) => ({ id: q.id, ok: true, data });
      ops.push(q.op);
      switch (q.op) {
        case "hello":
          return ok({ version: "fixture", models: [model], ports: [] });
        case "connect":
          return ok({ debug: true, label: model, fast: true });
        case "preview":
          return ok({ total: 2, values: [0, 1], min: 0, max: 1, last: 1 });
        case "start":
          launch = q.launchId;
          if (mode === "lost-start") throw Error("Lost start response");
          if (mode === "cancel-start" || mode === "launch")
            return new Promise(() => {});
          return ok(run);
        case "recovery_state":
          return ok({
            outputAlert: "",
            pending: pending
              ? [{ runId: "1", name: "Test", error: "Disk full" }]
              : [],
          });
        case "backup":
          assert.equal(q.runId, "1");
          pending = false;
          return ok({});
        case "abort_start":
          if (mode === "live" && !dropped) {
            dropped = true;
            throw Error("Lost emergency Stop");
          }
          if (!launch || q.launchId !== launch)
            errors.push("wrong launch token");
          stopped = true;
          return ok(run);
        case "stop":
          if (mode === "lost-stop" && !dropped) {
            dropped = true;
            throw Error("Stop not delivered");
          }
          stopped = true;
          return ok({});
        case "poll":
          if (mode === "hung-poll" && q.offset && !stopped)
            return new Promise(() => {});
          return ok({
            ...run,
            state: stopped ? "stopped" : "running",
            output: !stopped,
            count: 1,
            offset: q.offset,
            points: q.offset ? [] : [[0.1, 0.00001, 0.1]],
            backupSaved: stopped,
            readings:
              mode === "overflow" && !stopped
                ? {
                    overflow: 120,
                    invalid: 0,
                    consecutiveSkipped: 120,
                    lastValidAgeS: 4.4,
                  }
                : undefined,
          });
        default:
          errors.push(q.op);
          return ok({});
      }
    });
    try {
      await page.goto(url);
      if (fault)
        await page.evaluate((mode) => {
          window.failRender = mode;
        }, mode);
      await page.locator("footer .start:enabled").click();
      if (fault) {
        await page
          .getByText("HappyMeasure could not display this window.")
          .waitFor();
        await page.getByText(/Measurement ended/).waitFor();
        assert.ok(stopped);
        assert.equal(ops.filter((op) => op === "start").length, 1);
        assert.deepEqual(errors, []);
        if (mode === "live") {
          const first = ops.indexOf("abort_start");
          assert.deepEqual(ops.slice(first, first + 2), [
            "abort_start",
            "abort_start",
          ]);
        }
        await page.getByRole("button", { name: "Retry backup" }).click();
        await page.getByText(/Unsaved trace/).waitFor({ state: "detached" });
        assert.equal(pending, false);
        const count = ops.length;
        await page.waitForTimeout(500);
        assert.equal(ops.length, count);
        continue;
      }
      if (mode === "overflow") {
        await page
          .locator(".readingNote")
          .filter({ hasText: /Overflow.*120.*4.4 s ago/ })
          .waitFor();
        assert.match(
          await page.locator(".meter .measured label").innerText(),
          /Last/i,
        );
        const [panel] = await Promise.all([
          page.waitForEvent("popup"),
          page.getByRole("button", { name: "Open in separate window" }).click(),
        ]);
        try {
          await panel
            .locator(".readingNote")
            .filter({ hasText: /Overflow.*120/ })
            .waitFor();
          assert.match(
            await panel.locator(".remoteDigits label").last().innerText(),
            /Last/i,
          );
          await panel
            .getByRole("button", { name: "Stop", exact: true })
            .click();
          await page.locator("footer .start:enabled").waitFor();
          assert.ok(stopped);
          assert.deepEqual(errors, []);
        } finally {
          await panel.close();
        }
        continue;
      }
      if (mode === "cancel-start") {
        await page.locator("header .output.unknown").waitFor();
        await page.locator("footer .stop:enabled").click();
      }
      if (mode === "lost-stop" || mode === "hung-poll") {
        await page.locator("header .output.on").waitFor();
        if (mode === "lost-stop")
          await page.locator("footer .stop:enabled").click();
      }
      await page.locator(".meter em").filter({ hasText: "Stopped" }).waitFor();
      assert.equal(ops.filter((op) => op === "start").length, 1);
      assert.ok(stopped);
      assert.deepEqual(errors, []);
      if (mode === "lost-stop")
        assert.deepEqual(
          ops.slice(ops.indexOf("stop"), ops.indexOf("stop") + 2),
          ["stop", "stop"],
        );
      if (mode.endsWith("start"))
        assert.equal(ops[ops.indexOf("start") + 1], "abort_start");
      assert.ok(await page.locator("footer .start").isDisabled());
    } finally {
      await page.close();
    }
  }
  console.log(
    "HM_CONTROL_OK damaged preferences, lost Start, early Stop, dropped Stop, hung poll, render recovery",
  );
}
