import assert from "node:assert/strict";

// The trace list, Details, and comparison must agree on what was actually
// saved in a file, even when today's profile would apply different values.
export async function checkRecordedSettings(page) {
  const dialog = page.locator("dialog");
  if (await dialog.isVisible()) await page.keyboard.press("Escape");
  const chosen = page.locator(".trace-table .chosen");
  async function load(name, meta, current) {
    const header = JSON.stringify({
      sweep_kind: "TIME",
      fast_acquisition: true,
      device_name: name,
      ...meta,
    }).replaceAll('"', '""');
    await page
      .locator(".traceBar input[type=file]")
      .first()
      .setInputFiles({
        name: name + ".csv",
        mimeType: "text/csv",
        buffer: Buffer.from(
          [
            '# metadata,"' + header + '"',
            "Elapsed_s,Voltage_V,Current_A",
            ...[0, 60, 120].map((t) => [t, 3, current].join(",")),
            "",
          ].join("\n"),
        ),
      });
    await chosen.filter({ hasText: name }).waitFor();
  }
  async function details() {
    await page.locator('.meter [aria-label="Details"]').click();
    const text = await dialog.locator(".detailList").innerText();
    await page.keyboard.press("Escape");
    return text;
  }
  await load(
    "Legacy timing",
    {
      nplc: 5,
      delay_s: 0.2,
      operator: "Legacy initials",
      terminal: "invalid",
      sense_mode: "invalid",
    },
    0.000301,
  );
  assert.equal(
    await chosen.locator("[data-column=Source]").innerText(),
    "Unknown",
  );
  const legacy = await details();
  assert.match(legacy, /Comment\s+Legacy initials/);
  assert.match(legacy, /Terminals\s+Unknown/);
  assert.match(legacy, /Integration\s+5 NPLC/);
  assert.match(legacy, /Delay\s+200 ms/);
  assert.match(legacy, /Actual integration and delay unverified/);
  assert.match(await page.locator(".plotCount").innerText(), /0\.0167 Sa\/s/);

  await load(
    "Recorded timing",
    {
      nplc: 0.1,
      delay_s: 0,
      constant_value: 3,
    },
    0.000302,
  );
  assert.equal(await chosen.locator("[data-column=Source]").innerText(), "3 V");
  assert.match(await details(), /Integration\s+0\.1 NPLC/);
  await page.locator('[data-tip="Compare settings"]').click();
  await dialog.getByLabel("Reference trace").selectOption({ index: 1 });
  await dialog.getByLabel("Compare trace").selectOption({ index: 0 });
  const changes = await dialog.locator(".settingsTable").innerText();
  assert.match(changes, /NPLC\s+5\s+0\.1/);
  assert.match(changes, /Delay\s+200 ms\s+0 s/);
  await page.keyboard.press("Escape");
  await load(
    "Archived pulse",
    { sweep_kind: "MANUAL_OUTPUT", fast_acquisition: false },
    0.000303,
  );
  const archived = await details();
  assert.match(archived, /Manual output \(read-only\)/);
  assert.doesNotMatch(archived, /Direction|Custom sequence|undefined/);
  assert.ok(
    await page.locator('.traceBar [aria-label="Reuse setup"]').isDisabled(),
  );
  console.log(
    "HM_RECORDED_OK partial metadata, Fast timing and slow sample rate",
  );
}
