import assert from "node:assert/strict";

// The mapped current-source record has two readings at 125 and 250 ms.
// Other records in the same fixture include sweeps and voltage-source Time.
export async function checkBatchIntervals(page) {
  const button = (name) => page.getByRole("button", { name, exact: true });
  const cursor = button("A/B cursors");
  if ((await cursor.getAttribute("aria-pressed")) === "true")
    await cursor.click();
  await cursor.click();
  const chips = page.locator(".cursorChips button");
  await chips.first().press("ArrowRight");
  await chips.last().press("ArrowRight");
  await button("Interval statistics").click();
  await button("Compare traces").click();
  const dialog = page.getByRole("dialog", { name: "Batch intervals" });
  const table = dialog.getByRole("table", {
    name: "Batch interval statistics",
  });
  const first = table.locator("tbody tr").first();
  const check = first.getByRole("checkbox");
  await check.waitFor();
  assert.deepEqual((await first.locator("td").allTextContents()).slice(1), [
    "2",
    "625 mV",
    "125 mV",
    "250 mV",
    "500 mV",
    "750 mV",
  ]);
  assert.ok(
    !(await check.isChecked()),
    "Changing source needs explicit review",
  );
  await button("Timing").click();
  const actual = (await first.locator("td").allTextContents()).slice(1);
  assert.deepEqual(actual.slice(0, 4), ["2", "125 ms", "250 ms", "125 ms"]);
  assert.match(actual[4], /^8 Sa\/s$/);
  assert.equal(actual[5], "2 V/s");
  await button("None").click();
  const saveButton = button("Interval CSV…");
  assert.ok(await saveButton.isDisabled());
  await check.check();
  if (await button("Next page").isVisible()) {
    await button("Next page").click();
    await button("Previous page").click();
    assert.ok(await check.isChecked());
  }
  const h = await page.evaluateHandle(() => {
    const save = window.__hmTestSave,
      exchange = window.__hmTestExchange;
    let csv,
      cancel = true;
    const calls = [];
    window.__hmTestSave = async (name, bytes) => {
      if (cancel) {
        cancel = false;
        return null;
      }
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
    await saveButton.click();
    assert.equal(await dialog.getByText(/^Saved 1 interval$/).count(), 0);
    await saveButton.click();
    await dialog.getByText("Saved 1 interval", { exact: true }).waitFor();
  } finally {
    result = await h.evaluate((object) => object.finish());
    await h.dispose();
  }
  assert.equal(result.csv.name, "HappyMeasure-intervals.csv");
  const lines = result.csv.text.trimEnd().split("\r\n");
  assert.equal(lines.length, 2);
  assert.match(
    lines[1],
    /,"V",1,2,0.125,0.25,2,0.125,0.625,0.125,0.25,0.5,0.75,2,8,/,
  );
  assert.ok(
    !result.calls.some((op) =>
      ["connect", "start", "export", "export_saved"].includes(op),
    ),
  );
  await button("Close").click();
  await dialog.waitFor({ state: "hidden" });
  await cursor.click();
  console.log(
    "HM_BATCH_INTERVALS_OK original current-source readings, signal and timing, selection, cancel and CSV",
  );
}
