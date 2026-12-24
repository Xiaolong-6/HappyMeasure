import assert from "node:assert/strict";

// Isolate the destructive log actions, clipboard and download from the main
// simulator session. Two runs deliberately reuse the same displayed number.
export async function checkMenuPages(page) {
  const view = await page
    .context()
    .browser()
    .newPage({
      viewport: { width: 1280, height: 720 },
    });
  const errors = [];
  const first = {
    at: "2026-03-15T13:14:15.135Z",
    category: "Backup",
    level: "Error",
    trace: { key: "first", no: "01", name: "Diode" },
    message: "Disk full · retry required",
  };
  const earlier = "09:37:42   Earlier error text";
  const logs = [
    first,
    {
      ...first,
      trace: { ...first.trace, key: "second" },
      message: "Folder unavailable",
    },
    { ...first, level: "Warning", message: "Interrupted backup" },
    { ...first, level: "Info", category: "Measurement", message: "Acquiring" },
    earlier,
  ];
  const expected =
    "2026-03-15T13:14:15.135Z   Error   Backup   #01 Diode   Disk full · retry required";
  const dialog = view.locator("dialog[open]");
  const button = (name) => dialog.getByRole("button", { name, exact: true });
  const search = dialog.getByLabel("Search events");
  const category = dialog.getByLabel("Event category");
  const trace = dialog.getByLabel("Trace filter");
  const level = (label) =>
    dialog
      .getByRole("group", { name: "Event severity" })
      .getByRole("button", { name: new RegExp("^" + label) });
  const rows = dialog.locator(".eventRow");
  const exports = [];
  view.setDefaultTimeout(10000);
  try {
    view.on("pageerror", (e) => errors.push(e.message));
    await view.addInitScript((events) => {
      localStorage.setItem("hm:log", JSON.stringify(events));
      Object.defineProperty(navigator, "clipboard", {
        value: {
          writeText: async (text) => {
            window.copiedEvent = text;
          },
        },
      });
    }, logs);
    await view.exposeFunction("__hmTestExchange", ({ id, op }) => {
      if (op === "hello")
        return {
          id,
          ok: true,
          data: {
            version: "fixture",
            models: ["Linear resistor 10 kΩ"],
            ports: [],
          },
        };
      if (op === "preview")
        return {
          id,
          ok: true,
          data: { total: 2, values: [0, 1], min: 0, max: 1, last: 1 },
        };
      errors.push(op);
      return { id, ok: false, error: "Unexpected command" };
    });
    await view.exposeFunction("__hmTestSave", (name, bytes) => {
      exports.push({ name, text: Buffer.from(bytes).toString("utf8") });
      return name;
    });
    await view.goto(page.url());
    await button("Close").click();
    await view
      .locator("header")
      .getByRole("button", { name: "Log", exact: true })
      .click();
    await dialog.getByText("5 of 5 events").waitFor();
    await search.fill("dIoDe");
    assert.equal(await rows.count(), 4);
    await category.selectOption("Backup");
    assert.equal(await rows.count(), 3);
    await level("Error").click();
    assert.equal(await rows.count(), 2);
    await trace.selectOption("first");
    await dialog.getByText("1 of 5 events").waitFor();
    await rows.locator("summary").click();
    await rows.getByText(/Retry the backup/).waitFor();
    assert.equal(await rows.locator("pre").textContent(), first.message);
    await button("Copy event").click();
    await rows.getByText("Copied", { exact: true }).waitFor();
    assert.equal(await view.evaluate(() => window.copiedEvent), expected);
    await button("Save log").click();
    await dialog.getByText("1 of 6 events").waitFor();
    assert.equal(exports.length, 1);
    assert.equal(exports[0].name, "HappyMeasure-log.txt");
    const lines = exports[0].text.split("\n");
    assert.equal(lines.length, 5);
    assert.equal(lines[0], expected);
    assert.match(lines[1], /Folder unavailable/);
    assert.match(lines[2], /Warning.*Interrupted backup/);
    assert.match(lines[3], /Measurement.*Acquiring/);
    assert.equal(lines[4], earlier);

    await search.fill("no matching message");
    await dialog.getByText("No matching events").waitFor();
    await button("Reset filters").click();
    assert.equal(await search.inputValue(), "");
    assert.equal(await category.inputValue(), "");
    assert.equal(await trace.inputValue(), "");
    assert.equal(await level("All").getAttribute("aria-pressed"), "true");
    assert.equal(await rows.count(), 6);
    await level("Warning").click();
    await dialog.getByText("1 of 6 events").waitFor();
    await button("Clear").click();
    await dialog.getByText("Clear 6 logged events?").waitFor();
    await button("Cancel").click();
    await dialog.getByText("1 of 6 events").waitFor();
    await button("Clear").click();
    await button("Confirm clear").click();
    await dialog.getByText("No events recorded").waitFor();
    await view.waitForFunction(() => localStorage.getItem("hm:log") === "[]");
    assert.ok(await button("Save log").isDisabled());
    assert.ok(await button("Clear").isDisabled());
    await view.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    assert.deepEqual(errors, []);
    console.log(
      "HM_MENU_OK severity, trace identity, event detail, copy, complete export, filter reset and clear review",
    );
  } finally {
    await view.close();
  }
}
