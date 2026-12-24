import assert from "node:assert/strict";

export async function checkSourcePreview(page, capture, fill) {
  const canvas = page.locator(".planView canvas");
  const key = page.locator(".planKey b");
  const click = (name) =>
    page.locator(".editor").getByRole("button", { name, exact: true }).click();
  const ready = () => page.locator("button.start:enabled").waitFor();
  await canvas.waitFor();
  await page.mouse.move(1, 1);
  await capture("Source-Preview");
  await canvas.press("End");
  assert.match(await key.innerText(), /Point 86 .*650 mV/);
  await canvas.press("Home");
  assert.match(await key.innerText(), /Point 1 .*-200 mV/);
  await page.locator('[data-tip="Show plot controls"]').click();
  await page.locator('[data-tip="Show source preview"]').click();
  await click("Time");
  await fill(/Duration/, "0.2 s");
  await ready();
  assert.match(await key.innerText(), /One sample at 0 s/);
  assert.match(
    await page.locator(".editor .preview").innerText(),
    /One sample at start/,
  );
  // A single scheduled read shows a marker only. Check both the marker
  // and absence of a full-width line at the source's y coordinate.
  const extent = await canvas.evaluate((el) => {
    const { width, height } = el;
    const rgba = el.getContext("2d").getImageData(0, 0, width, height).data;
    let left = width,
      right = -1;
    for (let i = 0; i < rgba.length; i += 4) {
      if (rgba[i + 1] - rgba[i] > 60 && rgba[i + 3] > 100) {
        const x = (i / 4) % width;
        left = Math.min(left, x);
        right = Math.max(right, x);
      }
    }
    return (right - left) / width;
  });
  assert.ok(
    extent > 0 && extent < 0.1,
    "Single-sample marker missing or drawn as a hold",
  );
  await fill(/Duration/, "1.25 s");
  await ready();
  assert.match(await key.innerText(), /Last sample at 1 s$/);
  // More than one scheduled sample still draws the constant bias.
  assert.ok(
    await canvas.evaluate((el) => {
      const col = el
        .getContext("2d")
        .getImageData(Math.floor(el.width / 2), 0, 1, el.height).data;
      for (let i = 0; i < col.length; i += 4)
        if (col[i + 1] - col[i] > 60 && col[i + 3] > 100) return true;
      return false;
    }),
    "Scheduled bias line missing",
  );
  await click("Discard");
  await ready();
  await click("Adaptive");
  await ready();
  await page.mouse.move(1, 1);
  await capture("Adaptive-Setup");
  await click("Discard");
  await ready();
}

// Run against the initial voltage simulator draft. Only the engine supplies
// point counts and decides whether edits form a valid source program.
export async function checkSequenceEditor(page) {
  const editor = page.locator(".editor");
  const click = (name) =>
    editor.getByRole("button", { name, exact: true }).click();
  const cell = (name, i) =>
    editor.getByLabel(name + " row " + i, { exact: true });
  const ready = () => page.locator("button.start:enabled").waitFor();
  const field = (name) => editor.getByLabel(name, { exact: true });
  const focus = async (control) =>
    assert.ok(await control.evaluate((el) => el === document.activeElement));
  await field("Start").fill("-0.125");
  assert.equal(
    await editor
      .locator(".sweepFields .unitInput")
      .first()
      .getAttribute("data-unit"),
    "V",
  );
  await field("Start").press("Enter");
  await focus(field("Stop"));
  await field("Stop").press("Shift+Enter");
  await focus(field("Start"));
  assert.equal(await field("Start").inputValue(), "-125 mV");
  await click("Swap start and stop");
  await ready();
  assert.equal(await field("Start").inputValue(), "650 mV");
  assert.equal(await field("Stop").inputValue(), "-125 mV");
  await field("Stop").fill("5 mA");
  assert.ok(
    await editor
      .getByRole("button", { name: "Swap start and stop" })
      .isDisabled(),
  );
  assert.ok(await page.locator("button.start").isDisabled());
  await field("Device").fill("DUT 009");
  await click("Increment device number");
  assert.equal(await field("Device").inputValue(), "DUT 010");
  await field("Source → Measure").selectOption("CURR");
  assert.equal(await field("Compliance").inputValue(), "1 V");
  await click("Time");
  await field("Run until stopped").check();
  await field("Bias").press("Enter");
  await focus(field("Interval"));
  await click("Discard");
  await ready();

  await click("Adaptive");
  const paste = async (data) =>
    cell("Start", 1).evaluate((el, text) => {
      el.focus();
      const clipboardData = new DataTransfer();
      clipboardData.setData("text/plain", text);
      el.dispatchEvent(
        new ClipboardEvent("paste", {
          bubbles: true,
          cancelable: true,
          clipboardData,
        }),
      );
    }, data);
  await paste("0\t0.2\t0.1\r\n0.2\t0.4\t0.05\r\n");
  await ready();
  assert.equal(await cell("Step", 2).inputValue(), "0.05");
  await focus(cell("Step", 2));
  await cell("Step", 2).press("Alt+ArrowUp");
  await focus(cell("Step", 1));
  assert.equal(await cell("Start", 1).inputValue(), "0.2");
  await cell("Step", 1).press("Alt+ArrowDown");
  await cell("Step", 2).press("ArrowUp");
  await focus(cell("Step", 1));
  await cell("Step", 1).press("Enter");
  await focus(cell("Start", 2));
  await paste("0\t1\n1\t2");
  await editor.getByText(/No rows changed/).waitFor();
  assert.equal(await cell("Step", 2).inputValue(), "0.05");
  await click("Text");
  const raw = "0,0.2,0.1\n0.2,0.4,0.05";
  const text = editor.locator("textarea");
  assert.equal(await text.inputValue(), raw);
  await text.fill(raw);
  await click("Rows");
  await ready();
  assert.match(await editor.locator(".preview").innerText(), /7 pts/);
  await click("Select row 2");
  await click("Move row 2 up");
  assert.equal(await cell("Start", 1).inputValue(), "0.2");
  await click("Duplicate row 1");
  assert.equal(await cell("Step", 2).inputValue(), "0.05");
  await cell("Step", 2).fill("0.001");
  assert.equal(await cell("Step", 1).inputValue(), "0.05");
  await click("Remove row 2");
  await click("Select row 1");
  await click("Move row 1 down");
  await click("Add segment");
  assert.equal(await cell("Start", 3).inputValue(), "0.4");
  await editor.getByRole("alert").waitFor();
  assert.ok(await page.locator("button.start").isDisabled());
  await click("Remove row 3");
  await click("Text");
  await ready();
  assert.equal(await text.inputValue(), raw);
  const commented = raw + " # hold this comment";
  await text.fill(commented);
  assert.ok(await editor.getByRole("button", { name: "Rows" }).isDisabled());
  await click("Logic");
  await editor.getByLabel("Remove adjacent duplicates").check();
  for (const expression of [
    "values = [0, True, 0]",
    "values = linspace(0, 0.2, 3.8)",
  ]) {
    await text.fill(expression);
    await editor.getByRole("alert").waitFor();
    assert.ok(await page.locator("button.start").isDisabled());
  }
  await text.fill("values = [0, 1, 1, 0]");
  await ready();
  assert.match(await editor.locator(".preview").innerText(), /3 pts/);
  await click("Text");
  assert.equal(await text.inputValue(), commented);
  await click("Discard");
  await ready();
  console.log(
    "HM_SEQUENCE_OK reorder, duplicate, edit, invalid row, comments, discard",
  );
}
