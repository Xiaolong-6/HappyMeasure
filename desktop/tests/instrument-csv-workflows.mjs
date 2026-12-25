import assert from "node:assert/strict";

export async function checkInstrumentCsv(page, snapshot = async () => {}) {
  const size = page.viewportSize();
  const dialog = page.locator("dialog[open]");
  const button = (name) => dialog.getByRole("button", { name, exact: true });
  const choose = (label, value) =>
    dialog.getByRole("combobox", { name: label }).selectOption(value);
  const rows = page.locator(".trace-table tbody tr");
  const count = await rows.count();
  const prior = await page.evaluate(() =>
    localStorage.getItem("hm:instrument"),
  );
  await page.setViewportSize({ width: 1440, height: 900 });
  await page
    .locator("header")
    .getByRole("button", { name: "Restore", exact: true })
    .click();
  await button("Instrument CSV").waitFor();
  await snapshot("Restore");
  await button("Instrument CSV").click();
  await button("Back to backups").click();
  await button("Instrument CSV").click();
  await snapshot("CSV-open");
  const picker = dialog.locator("input[type=file]");
  const add = button("Add trace");
  assert.equal(await add.count(), 0);
  await picker.setInputFiles({
    name: "empty-first.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("Source (V),Reading (µA),Status\n0.1,,missing\n"),
  });
  await choose("Source direction", "VOLT");
  await dialog.getByText(/empty first value/).waitFor();
  assert.ok(await add.isDisabled());
  await picker.setInputFiles({
    name: "cross-channel.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      "Voltage(1) [V],Current(2) [mA],Time(2) [s]\n0.1,2,1\n0.2,3,2\n",
    ),
  });
  await choose("Source direction", "VOLT");
  await dialog.getByText(/same SMU channel/).waitFor();
  assert.ok(await add.isDisabled());
  assert.equal(await rows.count(), count);
  await picker.setInputFiles({
    name: "sample-B2900A.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      "Point,Voltage(1),Voltage(2),Current(1),Current(2),Time(1),Time(2)\r\n1,0,500,0,-0.5,0,125\r\n2,0,750,0,0.25,1,250\r\n",
    ),
  });
  await dialog.locator(".csvPicker").getByText("sample-B2900A.csv").waitFor();
  await add.waitFor();
  assert.ok(await add.isDisabled());
  await dialog.getByRole("textbox", { name: /Device/ }).fill("PD · 02");
  await choose("Instrument label", "Keysight B2900A");
  await choose("Source direction", "CURR");
  await choose("Trace type", "TIME");
  await choose("Voltage column", "2");
  await choose("Voltage unit", "mV");
  await choose("Current column", "4");
  await choose("Current unit", "µA");
  await choose("Elapsed time column", "5");
  await choose("Elapsed time unit", "ms");
  await dialog.getByText(/same SMU channel/).waitFor();
  assert.ok(await add.isDisabled());
  await snapshot("CSV-channels");
  await choose("Elapsed time column", "6");
  await choose("Elapsed time unit", "ms");
  assert.ok(await add.isEnabled());
  await snapshot("CSV-review");
  await page.setViewportSize({ width: 800, height: 600 });
  assert.ok(
    await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
  );
  assert.ok((await add.boundingBox()).y < 570);
  await add.click();
  await dialog.waitFor({ state: "hidden" });
  await page.setViewportSize(size);
  assert.equal(await rows.count(), count + 1);
  assert.equal(
    await page.evaluate(() => localStorage.getItem("hm:instrument")),
    prior,
  );
  await page.locator('[data-tip="View data"]').first().click();
  const sample = dialog.locator(".dataTable tbody tr").first();
  const cells = await sample.locator("td").allTextContents();
  assert.deepEqual(cells.map(Number), [1, 0.125, -5e-7, 0.5]);
  await button("Close").click();
  await page.locator('[data-tip="Trace actions"]').first().click();
  assert.ok(
    await dialog
      .getByRole("button", { name: /Copy settings to next run/ })
      .isDisabled(),
  );
  await button("Close").click();
  const { checkImportedAnalysis } = await import("./analysis-workflows.mjs");
  await checkImportedAnalysis(page);
  console.log(
    "HM_INSTRUMENT_CSV_OK channel checks, source, SI conversion, time, read-only",
  );
}
