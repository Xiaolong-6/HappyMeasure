import assert from "node:assert/strict";

export async function checkAnalysis(page, resize, snapshot, theme) {
  const dialog = page.locator("dialog[open]");
  const command = (name) =>
    page.locator("header").getByRole("button", { name, exact: true });
  const click = (name) =>
    dialog.getByRole("button", { name, exact: true }).click();
  const button = dialog.getByRole("button", {
    name: "Summary CSV…",
    exact: true,
  });
  const checks = dialog.getByRole("checkbox", { name: /^Include trace/ });
  const wide = [1440, 900, 1],
    compact = [800, 600, 1];
  await resize(wide);
  if (!(await command("Analysis").isVisible())) await command("More").click();
  await command("Analysis").click();
  await dialog.getByLabel("Timing trace").waitFor();
  const locate = dialog.getByRole("button", { name: /^Locate #/ }).first();
  await locate.waitFor();
  for (const size of [wide, compact]) {
    await resize(size);
    await snapshot(theme + "-Analysis-" + size[0], [
      ".analysisMetrics",
      ".analysisTable button",
    ]);
  }
  await click("Batch summary");
  await checks.first().waitFor();
  assert.ok((await checks.count()) >= 2);
  for (const size of [compact, wide]) {
    await resize(size);
    await snapshot(theme + "-Batch-" + size[0], [
      ".batchTable .check",
      "dialog[open] .primary",
    ]);
  }
  await click("None");
  assert.ok(await button.isDisabled());
  await checks.nth(1).check();
  const id = (await checks.nth(1).getAttribute("aria-label")).split(" ").at(-1);
  const row = await saveSummary(page, dialog, button);
  assert.ok(row.startsWith('"' + id + '",'));
  await click("Time intervals");
  await locate.click();
  await dialog.waitFor({ state: "hidden" });
  await page
    .locator(".resumeFit")
    .filter({ hasText: "Time held" })
    .first()
    .waitFor();
  console.log(
    "HM_ANALYSIS_OK " +
      theme +
      " · worker, summary scope, unchanged save status and interval location",
  );
}

async function saveSummary(page, dialog, button) {
  const handle = await page.evaluateHandle(() => {
    const save = window.__hmTestSave;
    const exchange = window.__hmTestExchange;
    const calls = [];
    let csv;
    window.__hmTestSave = async (name, bytes) => {
      csv = { name, text: new TextDecoder().decode(new Uint8Array(bytes)) };
      return name;
    };
    window.__hmTestExchange = (req) => {
      calls.push(req.op);
      return exchange(req);
    };
    return {
      finish() {
        window.__hmTestSave = save;
        window.__hmTestExchange = exchange;
        return { csv, calls };
      },
    };
  });
  let result;
  try {
    await button.click();
    await dialog.getByText(/^Summary saved/).waitFor();
  } finally {
    result = await handle.evaluate((h) => h.finish());
    await handle.dispose();
  }
  assert.equal(result.csv.name, "HappyMeasure-summary.csv");
  const lines = result.csv.text.trimEnd().split("\r\n");
  assert.equal(lines.length, 2);
  assert.match(lines[0], /Population_SD.*Median_gap_s/);

  assert.ok(
    !result.calls.some((op) =>
      ["start", "connect", "export", "export_saved"].includes(op),
    ),
  );
  return lines[1];
}

// Run after the mapped two-point Keysight fixture, while it is still selected.
export async function checkImportedAnalysis(page) {
  const cmd = (name) =>
    page.locator("header").getByRole("button", { name, exact: true });
  if (!(await cmd("Analysis").isVisible())) await cmd("More").click();
  await cmd("Analysis").click();
  const dialog = page.locator("dialog[open]");
  const button = (name) => dialog.getByRole("button", { name, exact: true });
  await dialog.getByText("8.0 Sa/s", { exact: true }).waitFor();
  assert.equal(await dialog.locator(".analysisTable tbody tr").count(), 1);
  await button("Batch summary").click();
  await button("None").click();
  const first = dialog.locator(".batchTable tbody tr").first();
  assert.deepEqual((await first.locator("td").allTextContents()).slice(2), [
    "2",
    "625 mV",
    "125 mV",
    "500 mV",
    "750 mV",
  ]);
  await first.getByRole("checkbox").check();
  const row = await saveSummary(page, dialog, button("Summary CSV…"));
  assert.match(row, /"TIME","unknown","V",2,0.625,0.125,0.5,0.75,/);
  assert.match(row, /,0.125,8,0.125,0.125,0.125,0.125,0.125,0,0,0,/);
  await button("Close").click();
  await dialog.waitFor({ state: "hidden" });
  console.log(
    "HM_IMPORTED_ANALYSIS_OK measured volts, SI timing, unknown status, summary CSV",
  );
}
