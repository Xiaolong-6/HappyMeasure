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
  for (const name of ["Presets", "Restore", "Log", "Settings", "About"]) {
    await open(name);
    if (name === "Restore") await dialog.locator(".backupDetail").waitFor();
    await inspectDialog(name);
    if (name === "Presets") {
      // Only a private, fresh Playwright context can use this workflow.
      const key = "hm:presets";
      assert.equal(
        await page.evaluate((k) => localStorage.getItem(k), key),
        null,
      );
      try {
        await dialog.getByLabel("Preset name").fill("Diode test");
        await control("Save current setup").click();
        await dialog.locator(".presetPlan").waitFor();
        await inspectDialog("Preset-details");
        await control("Delete preset").click();
        await inspectDialog("Preset-review", [".presetForm button.danger"]);
        await control("Cancel").click();
      } finally {
        await page.evaluate((k) => localStorage.removeItem(k), key);
      }
    }
    if (name === "Log") {
      await dialog.locator(".eventRow summary").first().click();
      await inspectDialog("Log-detail");
      await control("Clear").click();
      await control("Confirm clear").waitFor();
      await inspectDialog("Log-review");
      await control("Cancel").click();
    }
    if (name === "Settings") {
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
    if (name === "Restore") {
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

  // Verify keyboard return at every width where the bar overflows.
  if (await button("More").isVisible()) {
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
  // Check an existing simulator backup and cancel at the duplicate review.
  const rows = page.locator(".trace-table tbody tr");
  const count = await rows.count();
  await open("Restore");
  await dialog.locator(".backupEntry input").first().check();
  await control("Restore selected (1)").click();
  await control("Skip duplicates").waitFor();
  await inspectDialog("Import-review", ["dialog[open] .primary"]);
  await control("Cancel").click();
  await dialog.waitFor({ state: "hidden" });
  assert.equal(await rows.count(), count);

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
    if (name === "Trace-actions") {
      await control("Remove trace").click();
      await control("Confirm removal from session").waitFor();
      await inspectDialog("Trace-removal", ["dialog[open] button.danger"]);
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
  const plot = page.locator(".plotArea").first();
  await plot.getByRole("button", { name: "Axis limits", exact: true }).click();
  await plot.locator(".boundsEditor").waitFor();
  await capture("Axis-limits", [".boundsEditor", "footer .start"]);
  await page.keyboard.press("Escape");
  await plot.locator(".boundsEditor").waitFor({ state: "hidden" });
  await page.locator(".plotFocus").click();
  await page.locator(".legendToggle").click();
  await page.locator(".fullLegend").waitFor();
  await capture("Focus-legend", [".fullLegend", "footer .start"]);
  await page.keyboard.press("Escape");
  await page.locator(".fullLegend").waitFor({ state: "hidden" });
  await page.locator(".plotFocus").click();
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
  const ranges = page.locator(".editor details.options summary").first();
  await ranges.click();
  const rangeFields = page.locator(".editor .rangeFields");
  await rangeFields.scrollIntoViewIfNeeded();
  await capture("Ranges", [".editor .rangeFields", "footer .start"]);
  await ranges.click();
  const modes = page.locator(".editor .modes");
  for (const mode of ["Adaptive", "Time", "Step"]) {
    await modes.getByRole("button", { name: mode, exact: true }).click();
    await page.locator("footer .start:enabled").waitFor();
    if (mode !== "Step")
      await capture("Setup-" + mode, [".editor .modes", "footer .start"]);
    if (mode === "Time" && width === 800) {
      const labels = page.locator(".setupBody .runLabels input");
      assert.ok(
        await labels.evaluateAll(
          (fields) =>
            fields.length === 2 &&
            fields.every((field) => {
              const area = field.closest(".setupBody").getBoundingClientRect();
              const r = field.getBoundingClientRect();
              return (
                r.top >= area.top - 1 &&
                r.bottom <= area.bottom + 1 &&
                field ===
                  document.elementFromPoint(
                    r.left + r.width / 2,
                    r.top + r.height / 2,
                  )
              );
            }),
        ),
        "Time setup hides Device or Comment at 800 × 600",
      );
    }
  }
}
