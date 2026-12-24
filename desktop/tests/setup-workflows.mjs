import assert from "node:assert/strict";

// Inspect geometry before interacting with an input. A Playwright click or
// fill would scroll a clipped record field back into view and hide the bug.
export async function checkCompactSetup(page) {
  const viewport = page.viewportSize();
  const header = page.locator("header");
  const command = (name) => header.getByRole("button", { name, exact: true });
  const dialog = page.locator("dialog[open]");
  const editor = page.locator(".editor");
  async function scale(value) {
    await command("More").click();
    await command("Settings").click();
    await dialog.getByLabel("Text size").selectOption(value);
    await dialog.getByRole("button", { name: "Close", exact: true }).click();
  }
  async function inspect() {
    assert.equal(await editor.locator(".runLabels input").count(), 2);
    assert.equal(await editor.locator(".sweepFields input").count(), 3);
    const heading = editor.locator(".sectionTitle strong");
    assert.equal(await heading.innerText(), "Next run");
    assert.ok(
      (await heading.boundingBox()).width > 30,
      "Draft heading clipped",
    );
    const clipped = await editor.evaluate((panel) => {
      const body = panel.querySelector(".setupBody");
      const area = body.getBoundingClientRect();
      return Array.from(
        body.querySelectorAll(
          ".electrical input, .sweepFields input, .runLabels input",
        ),
      )
        .filter((input) => {
          const box = input.getBoundingClientRect();
          return (
            !box.width ||
            !box.height ||
            box.top < area.top ||
            box.bottom > area.bottom ||
            box.left < area.left ||
            box.right > area.right
          );
        })
        .map((input) => input.closest("label").innerText);
    });
    assert.deepEqual(clipped, [], "Compact Step inputs clipped");
  }
  await page.setViewportSize({ width: 800, height: 600 });
  await editor.locator(".draftChanges").waitFor();
  await inspect();
  await scale("125");
  await inspect();
  await command("More").click();
  await inspect();
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 1366, height: 768 });
  await inspect();
  await page.setViewportSize({ width: 800, height: 600 });
  await scale("100");
  await page.setViewportSize(viewport);
  console.log("HM_COMPACT_SETUP_OK Step, Device and Comment at 800×600");
}
