import assert from "node:assert/strict";

// An isolated engine fixture can lose either direction of a message. The
// native package and acquisition tests separately cover real simulator data.
export async function inspectControl(browser, url) {
  for (const mode of ["lost-start", "cancel-start", "lost-stop", "hung-poll"]) {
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
          if (mode === "cancel-start") return new Promise(() => {});
          return ok(run);
        case "abort_start":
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
          });
        default:
          errors.push(q.op);
          return ok({});
      }
    });
    try {
      await page.goto(url);
      await page.locator("footer .start:enabled").click();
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
    "HM_CONTROL_OK damaged preferences, lost Start, early Stop, dropped Stop, hung poll",
  );
}
