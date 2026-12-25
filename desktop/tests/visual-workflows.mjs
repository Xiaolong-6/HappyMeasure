import { checkAnalysis } from "./analysis-workflows.mjs";
import { checkIntervalStats } from "./interval-stats-workflows.mjs";
import { inspectSweeps } from "./sweep-workflows.mjs";
import { checkExperiment } from "./experiment-workflows.mjs";
import { checkQuickCommands } from "./quick-workflows.mjs";
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";

// Isolate this matrix from packaging evidence. DPR emulates Chromium pixel
// density only. Windows still needs a WebView2 and native scaling check.
const sizes = [
  [800, 600, 1],
  [1024, 768, 1],
  [1280, 720, 1.5],
  [1366, 768, 1],
  [1536, 864, 1.25],
  [1920, 1080, 1],
];

export async function reviewDesktop({
  page,
  dir,
  connect,
  timingModel,
  start,
  finished,
  fill,
  ready,
}) {
  const cdp = await page.context().newCDPSession(page);
  const dialog = page.locator("dialog[open]");
  const close = () => dialog.getByLabel("Close", { exact: true }).click();
  const command = (name) =>
    page.locator("header").getByRole("button", { name, exact: true });
  const button = (name) => page.getByRole("button", { name, exact: true });
  async function open(name) {
    if (!(await command(name).isVisible())) await command("More").click();
    await command(name).click();
    await dialog.waitFor();
  }
  async function resize([width, height, deviceScaleFactor]) {
    await page.setViewportSize({ width, height });
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor,
      mobile: false,
    });
    await page.mouse.move(1, 1);
    await page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() =>
            requestAnimationFrame(() => resolve(true)),
          ),
        ),
    );
    assert.deepEqual(
      await page.evaluate(() => [innerWidth, innerHeight, devicePixelRatio]),
      [width, height, deviceScaleFactor],
    );
  }
  async function snapshot(name, selectors) {
    await page.mouse.move(1, 1);
    await page.evaluate(() => document.fonts.ready.then(() => true));
    await page.waitForTimeout(300);
    const [w, h, dpr] = await page.evaluate(() => [
      innerWidth,
      innerHeight,
      devicePixelRatio,
    ]);
    const png = Buffer.from(
      (await cdp.send("Page.captureScreenshot", { format: "png" })).data,
      "base64",
    );
    assert.deepEqual(
      [png.readUInt32BE(16), png.readUInt32BE(20)],
      [Math.round(w * dpr), Math.round(h * dpr)],
      name + " image size",
    );
    await writeFile(join(dir, name + ".png"), png);
    for (const selector of selectors) {
      const ok = await page
        .locator(selector)
        .first()
        .evaluate((el) => {
          const r = el.getBoundingClientRect();
          const hit = document.elementFromPoint(
            r.left + r.width / 2,
            r.top + r.height / 2,
          );
          return (
            r.width > 0 &&
            r.height > 0 &&
            r.left >= -1 &&
            r.top >= -1 &&
            r.right <= innerWidth + 1 &&
            r.bottom <= innerHeight + 1 &&
            el.contains(hit)
          );
        });
      assert.ok(ok, name + " clipped or covered " + selector);
    }
  }
  await button("Review backups").click();
  assert.equal(
    await dialog.getByLabel("Search backups").inputValue(),
    "Interrupted",
  );
  await dialog.getByRole("img", { name: "Current vs time preview" }).waitFor();
  assert.match(
    await dialog.locator(".backupDetail").innerText(),
    /Interrupted/,
  );
  await snapshot("Interrupted", ["dialog[open] .primary"]);
  await button("Restore trace").click();
  await dialog.waitFor({ state: "hidden" });
  await page.locator(".trace-table tbody tr").first().waitFor();
  await ready();
  assert.ok(await page.locator("footer .stop").isDisabled());
  assert.equal(await button("Review backups").count(), 0);
  await connect("Diode-like nonlinear");
  await fill(/Device/i, "Diode 03");
  await fill(/^Comment$/, "Room temperature");
  await start();
  await finished();
  await page.locator(".toast").waitFor({ state: "hidden" });
  const controls = [".meter", "header .output"];
  async function applyTheme(theme) {
    await resize(sizes.at(-1));
    await open("Settings");
    await dialog
      .locator(".themeChoices button")
      .filter({ hasText: theme })
      .click();
    await close();
  }
  for (const theme of ["Light", "Dark"]) {
    await applyTheme(theme);
    for (const size of sizes) {
      await resize(size);
      await snapshot(theme + "-Sweep-" + size[0], [
        ...controls,
        "footer .start",
      ]);
      if (size[0] === 800 || size[0] === 1920) {
        for (const name of ["Presets", "Restore", "Log", "Settings", "About"]) {
          await open(name);
          await snapshot(theme + "-" + name + "-" + size[0], [
            'dialog[open] [aria-label="Close"]',
          ]);
          await close();
        }
      }
    }
  }
  // Starting a Step sweep automatically hides the recovered Time trace.
  await page
    .locator(".trace-table tbody tr")
    .last()
    .locator('[data-tip="Show trace"]')
    .waitFor({ state: "attached" });
  await inspectSweeps({
    page,
    start,
    finished,
    fill,
    capture: async (name) => {
      for (const theme of ["Light", "Dark"]) {
        await applyTheme(theme);
        for (const size of [sizes[0], sizes[3]]) {
          await resize(size);
          await snapshot(theme + "-" + name + "-" + size[0], [
            ".probeHead",
            "footer .start",
          ]);
        }
      }
      await resize(sizes.at(-1));
    },
  });
  await connect(timingModel);
  for (const theme of ["Light", "Dark"]) {
    await applyTheme(theme);
    await page.locator(".modes").getByText("Time", { exact: true }).click();
    await button("Fast").click();
    await fill(/Device/i, "Test 01");
    await page
      .locator(".editor label")
      .filter({ hasText: "Run until stopped" })
      .locator("input")
      .check();
    await start();
    await page
      .locator(".diskProgress b")
      .first()
      .filter({ hasText: /[1-9]/ })
      .waitFor();
    for (const size of [sizes[0], sizes[3], sizes[5]]) {
      await resize(size);
      await snapshot(theme + "-Time-" + size[0], [
        ...controls,
        ".diskProgress",
        "footer .stop",
      ]);
    }
    await checkQuickCommands(page, true);
    await page.locator("footer .stop").click();
    await finished("stopped");
    await checkIntervalStats(page, theme, resize, snapshot);
    await checkQuickCommands(page, false, resize, snapshot, theme);
    await checkAnalysis(page, resize, snapshot, theme);
  }
  for (const theme of ["Light", "Dark"]) {
    await applyTheme(theme);
    await checkExperiment(page, resize, snapshot, theme);
  }
  console.log(
    "HM_VISUAL_OK interrupted recovery, both themes, stop access, 6 viewport sizes",
  );
}
