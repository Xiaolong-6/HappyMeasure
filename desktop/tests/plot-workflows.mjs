import assert from "node:assert/strict";

export async function checkPlotWorkflows(page) {
  const editor = page.locator(".editor");
  const button = (root, name) =>
    root.getByRole("button", { name, exact: true });
  const edit = (name) => button(editor, name).click();
  const header = (name) => button(page.locator("header"), name).click();
  const ready = () => page.locator("button.start:enabled").waitFor();
  const source = (mode) => editor.locator("select").first().selectOption(mode);
  const text = editor.locator("textarea").first();
  const removeDuplicates = editor.getByLabel("Remove duplicate points");
  const segment = "0, 0.020, 0.001";
  const current = "0, 0.000003, 0.000001";

  await source("VOLT");
  await edit("Adaptive");
  await edit("Text");
  await text.fill(segment);
  await ready();
  await edit("Logic");
  await header("Plot");
  await header("Setup");
  await edit("Text");
  await ready();
  assert.equal(await text.inputValue(), segment);
  assert.match(await editor.locator(".preview").innerText(), /21 pts/);

  await edit("Logic");
  const adjacent = editor.getByLabel("Remove adjacent duplicates");
  await adjacent.uncheck();
  await source("CURR");
  assert.ok(await adjacent.isChecked());
  await edit("Text");
  await text.fill(current);
  await edit("Logic");
  await edit("Step");
  await edit("Adaptive");
  await source("VOLT");
  await edit("Text");
  assert.equal(await text.inputValue(), segment);
  assert.ok(!(await removeDuplicates.isChecked()));
  await source("CURR");
  await edit("Text");
  await ready();
  assert.equal(await text.inputValue(), current);
  assert.match(await editor.locator(".preview").innerText(), /4 pts/);
  await edit("Discard");
  await ready();

  const rows = page.locator(".trace-table tbody tr");
  const hide = page.locator('button[data-tip="Hide trace"]');
  const status = page.locator(".plotStatus span").last();
  const load = async (data) => {
    const n = await rows.count();
    await page
      .locator(".traceBar input[type=file]")
      .first()
      .setInputFiles({
        name: "timing.csv",
        mimeType: "text/csv",
        buffer: Buffer.from(
          ["Elapsed_s,Voltage_V,Current_A", ...data, ""].join("\n"),
        ),
      });
    await rows.nth(n).waitFor();
  };
  await load([
    "0,0.01,0.000001",
    "1,0.02,0.000002",
    "2,0.03,0.000003",
    "3,0.04,0.000004",
    "4,0.05,0.000005",
  ]);
  const no = await rows.first().locator(".trace-name span").innerText();
  await load(["0,1,1e-6", "10,2,2e-6", "20,3,3e-6"]);
  assert.match(await status.innerText(), /3 pts · 0.1 Sa\/s/);
  await hide.first().click();
  assert.equal(await status.innerText(), "Trace " + no + " · 5 pts · 1.0 Sa/s");
  await load(["0,1,1e-6", "1,2,2e-6", "2,3,3e-6", "0.001,4,4e-6"]);
  await button(page.locator(".plotBar"), "Time").click();
  assert.match(await status.innerText(), /4 pts · Time reversed/);
  const count = await hide.count();
  for (let i = 0; i < count; i++) await hide.first().click();
  assert.equal(await status.innerText(), "No visible traces");
}
