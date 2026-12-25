import assert from "node:assert/strict";

// Walk the actual selected trace without changing its visibility, its data,
// the active simulator or the next program. Never submit an import or export.
export async function reviewTools({
  page,
  theme,
  width,
  open,
  close,
  snapshot,
}) {
  const dialog = page.locator("dialog[open]");
  const button = (name) => page.getByRole("button", { name, exact: true });
  const control = (name) => dialog.getByRole("button", { name, exact: true });
  const capture = (name, selectors = [], hint = false) =>
    snapshot(`${theme}-${name}-${width}`, selectors, { hint, stable: true });
  const inspectDialog = async (name, extra = []) => {
    await dialog.waitFor();
    await capture(name, ['dialog[open] [aria-label="Close"]', ...extra]);
    assert.ok(
      await dialog
        .locator(".content")
        .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      name + " requires horizontal scrolling outside its data regions",
    );
  };
  const full = width === 800 || width === 1920;
  for (const name of ["Presets", "Restore", "Log", "Settings", "About"]) {
    await open(name);
    if (name === "Restore") await dialog.locator(".backupDetail").waitFor();
    await inspectDialog(name);
    if (full && name === "Log") {
      await dialog.locator(".eventRow summary").first().click();
      await inspectDialog("Log-detail");
      await control("Clear").click();
      await control("Confirm clear").waitFor();
      await inspectDialog("Log-review");
      await control("Cancel").click();
    }
    if (full && name === "Settings") {
      const categories = dialog.getByLabel("Settings categories");
      for (const title of [
        "General",
        "Plot",
        "Data & recovery",
        "Updates",
        "Import",
      ]) {
        await categories
          .getByRole("button", { name: title, exact: true })
          .click();
        await dialog
          .getByRole("heading", { name: title, exact: true })
          .waitFor();
        await inspectDialog("Settings-" + title.replace(" & ", "-"), [
          ".settingGroup h3",
        ]);
      }
      await dialog.getByRole("button", { name: /^Import classic/ }).click();
      await dialog.getByLabel("Classic JSON").waitFor({ state: "attached" });
      await inspectDialog("Classic-import");
    }
    if (full && name === "Restore") {
      await control("Instrument CSV").click();
      await dialog.locator('.instrumentCsv input[type="file"]').setInputFiles({
        name: "simulated.csv",
        mimeType: "text/csv",
        buffer: Buffer.from(
          "Voltage (V),Current (µA),Time (s)\n0.1,2,0\n0.2,3,1\n",
        ),
      });
      await dialog
        .getByRole("combobox", { name: "Source direction" })
        .selectOption("VOLT");
      await inspectDialog("Instrument-CSV", [".csvPicker"]);
      await control("Back to backups").click();
      await control("Workspace").click();
      await dialog.locator(".experimentSummary").waitFor();
      await inspectDialog("Workspace", [".experimentSummary"]);
    }
    await close();
    if (name === "About" && width === 800) {
      await page.waitForFunction(() =>
        document.activeElement?.matches(
          "header .commands > button[aria-expanded=false]",
        ),
      );
    }
  }
  if (!full) return;

  // Verify keyboard return from the second command row at minimum width.
  if (width === 800) {
    await button("More").click();
    await capture("More", ["header .menu button", ".meter", "footer .start"]);
    const commands = page.locator("header .menu button:enabled");
    const focused = (locator) =>
      locator.evaluate((el) => document.activeElement === el);
    await page.keyboard.press("ArrowDown");
    assert.ok(await focused(commands.first()));
    await page.keyboard.press("ArrowLeft");
    assert.ok(await focused(commands.last()));
    await page.keyboard.press("Escape");
    await page.locator("header .menu").waitFor({ state: "detached" });
    assert.ok(
      await button("More").evaluate((el) => document.activeElement === el),
    );
  }
  for (const [name, trigger] of [
    ["Instrument", page.locator("header .hardware")],
    ["Wiring", page.locator("header .output")],
    ["Details", page.locator('.meter [aria-label="Details"]')],
    ["Plot-options", button("Plot options")],
    ["Columns", button("Columns")],
    ["Compare-settings", button("Compare settings")],
    ["View-data", button("View data")],
    [
      "Trace-actions",
      page.locator('.trace-table tr.chosen [data-tip="Trace actions"]'),
    ],
  ]) {
    await trigger.click();
    await inspectDialog(name);
    if (name === "Instrument") {
      // Switch the draft tab only, never detect ports or connect.
      await control("Serial instrument").click();
      await control("Detect COM").hover();
      await dialog
        .getByRole("tooltip")
        .filter({ hasText: /without opening/ })
        .waitFor();
      await capture("Serial-hint", ["dialog [role=tooltip]"], true);
    }
    if (name === "View-data") {
      assert.equal(
        await dialog
          .locator("tbody td")
          .first()
          .evaluate((el) => getComputedStyle(el).textAlign),
        "right",
      );
    }
    await close();
  }
  for (const [name, trigger, selector] of [
    ["Trace-search", "Find trace", ".findBar input"],
    ["CSV-scope", "Export options", ".exportOptions button"],
    ["Plot-formats", "Save plot", ".plotFormats button"],
  ]) {
    await button(trigger).click();
    await page.locator(selector).first().waitFor();
    await capture(name, [selector]);
    await page.keyboard.press("Escape");
    await page.locator(selector).first().waitFor({ state: "hidden" });
  }
  await page.getByLabel("Compliance", { exact: true }).hover();
  await page
    .getByRole("tooltip")
    .filter({ hasText: /Current compliance/ })
    .waitFor();
  await capture("Compliance-hint", ["[role=tooltip]", "footer .start"], true);
  await page.mouse.move(1, 1);
  await page.getByRole("tooltip").waitFor({ state: "hidden" });
  const command = (name) =>
    page.locator("header").getByRole("button", { name, exact: true });
  await command("Plot").click();
  await page.locator(".editor").waitFor({ state: "hidden" });
  await capture("Plot", [".meter", ".plotArea", "footer .start"]);
  await command("Setup").click();
  const modes = page.locator(".editor .modes");
  for (const mode of ["Adaptive", "Time", "Step"]) {
    await modes.getByRole("button", { name: mode, exact: true }).click();
    await page.locator("footer .start:enabled").waitFor();
    if (mode !== "Step")
      await capture("Setup-" + mode, [".editor .modes", "footer .start"]);
  }
}
