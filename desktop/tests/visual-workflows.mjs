import { inspectUpdates } from "./update-workflows.mjs";
import { inspectUnsaved } from "./recovery-workflows.mjs";
import { inspectConnections } from "./connection-workflows.mjs";
import { visualAudit } from "./visual-audit.mjs";
import { reviewTools } from "./visual-tools.mjs";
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
  const captures = [];
  const audit = visualAudit(dir);
  async function snapshot(
    name,
    selectors,
    { hint = false, stable = false } = {},
  ) {
    if (!hint) await page.mouse.move(1, 1);
    await page.evaluate(() => document.fonts.ready.then(() => true));
    if (stable && !hint) {
      await page.evaluate(
        () =>
          new Promise((resolve) =>
            requestAnimationFrame(() =>
              requestAnimationFrame(() => resolve(true)),
            ),
          ),
      );
    } else await page.waitForTimeout(300);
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
    captures.push({ name, width: w, height: h, deviceScaleFactor: dpr });
    await audit.record(page, name);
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
  // Use only the isolated fake transport for serial review and failure states.
  // Never send a physical Start request through the simulator test engine.
  for (const theme of ["Light", "Dark"]) {
    const dark = theme === "Dark";
    async function capture(view, state) {
      const previous = view.viewportSize();
      await view.mouse.move(1, 1);
      await view.evaluate(() => document.fonts.ready.then(() => true));
      assert.equal(
        await view
          .locator(".app")
          .evaluate((el) => el.classList.contains("dark")),
        dark,
      );
      for (const [width, height] of sizes) {
        await view.setViewportSize({ width, height });
        // Wait for the responsive header's ResizeObserver and React commit.
        await view.waitForFunction(() => {
          const commands = document.querySelector("header .commands");
          if (!commands) return false;
          const rect = commands.getBoundingClientRect();
          return Array.from(commands.querySelectorAll(":scope > button")).every(
            (button) => {
              const bounds = button.getBoundingClientRect();
              return (
                bounds.left >= rect.left - 1 && bounds.right <= rect.right + 1
              );
            },
          );
        });
        if (state.startsWith("Review-output")) {
          const area = await view
            .locator("dialog[open] .content")
            .boundingBox();
          const action = await view
            .getByRole("button", { name: "Enable output and start" })
            .boundingBox();
          assert.ok(
            action.y >= area.y &&
              action.y + action.height <= area.y + area.height + 1,
            "Output review does not fit the fixture at " + width,
          );
        }
        const name = `${theme}-Fixture-${state}-${width}`;
        await view.screenshot({
          path: join(dir, name + ".png"),
          animations: "disabled",
        });
        captures.push({ name, width, height, deviceScaleFactor: 1 });
        await audit.record(view, name);
      }
      await view.setViewportSize(previous);
    }
    const browser = page.context().browser();
    await inspectUnsaved(browser, page.url(), { dark, capture });
    await inspectUpdates(browser, page.url(), { dark, capture });
    await inspectConnections(browser, page.url(), capture, {
      dark,
    });
  }
  await applyTheme("Light");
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
  for (const theme of ["Light", "Dark"]) {
    if (theme === "Dark") {
      // The first inspection dismisses the notice. It must still be
      // possible to inspect the untouched file through Restore.
      await close();
      await applyTheme(theme);
      await open("Restore");
      await dialog.getByLabel("Search backups").fill("Interrupted");
      await dialog
        .getByRole("img", { name: "Current vs time preview" })
        .waitFor();
    }
    for (const size of sizes) {
      await resize(size);
      await snapshot(
        theme + "-Interrupted-" + size[0],
        [
          ".interruptionNote",
          'dialog[open] [aria-label="Close"]',
          ".backupFooter .primary",
        ],
        { stable: true },
      );
    }
  }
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
      await reviewTools({ page, theme, width: size[0], open, close, snapshot });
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
        for (const size of sizes) {
          await resize(size);
          if (name === "Sweep-Both") {
            assert.ok(
              await page.locator(".probeLine.delta span").evaluateAll(
                (spans) =>
                  spans.length === 2 &&
                  spans.every((span) => {
                    const range = document.createRange();
                    range.selectNodeContents(span);
                    return (
                      range.getClientRects().length === 1 &&
                      span.parentElement.scrollWidth <=
                        span.parentElement.clientWidth + 1
                    );
                  }),
              ),
              "A signed difference or its unit wrapped or overflowed",
            );
          }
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
    for (const size of sizes) {
      await resize(size);
      await snapshot(theme + "-Time-" + size[0], [
        ...controls,
        ".diskProgress",
        "footer .stop",
      ]);
    }
    // Scrolling long recorded settings must leave live Stop accessible.
    await page.locator('.meter [aria-label="Details"]').click();
    await dialog.locator(".detailList").waitFor();
    for (const size of sizes) {
      await resize(size);
      await dialog.locator(".content").evaluate((el) => {
        el.scrollTop = el.scrollHeight;
      });
      await snapshot(theme + "-Live-details-" + size[0], [
        ".dialogStop button",
        '.dialogHead [aria-label="Close"]',
      ]);
      assert.ok(await dialog.locator(".dialogStop button").isEnabled());
    }
    await close();
    // Exercise a confirmed pause between two original samples. Wait for
    // both acknowledgement and a post-resume reading before stopping.
    await page.locator("footer .pause").click();
    const resume = page
      .locator("footer")
      .getByRole("button", { name: "Resume" });
    await resume.waitFor();
    const count = await page.locator(".sampleSummary b").first().innerText();
    for (const size of sizes) {
      await resize(size);
      await snapshot(
        theme + "-Paused-" + size[0],
        [...controls, "footer .pause", "footer .stop"],
        { stable: true },
      );
    }
    await resume.click();
    await page.waitForFunction(
      (previous) =>
        document.querySelector(".sampleSummary b")?.innerText !== previous,
      count,
    );
    await checkQuickCommands(page, true);
    await page.locator("footer .stop").click();
    await finished("stopped");
    await checkIntervalStats(page, theme, resize, snapshot, sizes);
    await button("A/B cursors").click();
    const chips = page.locator(".cursorChips button");
    await chips.first().press("ArrowRight");
    await chips.last().press("ArrowRight");
    await button("Interval statistics").click();
    await page.locator(".intervalSummary").waitFor();
    const compare = button("Compare traces");
    const help = page.locator(".intervalPanel [role=tooltip]");
    for (const size of sizes) {
      await resize(size);
      await compare.hover();
      await help.waitFor();
      await snapshot(
        theme + "-Compare-hint-" + size[0],
        [".intervalPanel [role=tooltip]", "footer .start"],
        { hint: true },
      );
      await page.mouse.move(1, 1);
      await help.waitFor({ state: "hidden" });
    }
    await compare.click();
    await dialog.locator("table tbody tr").first().waitFor();
    for (const size of sizes) {
      await resize(size);
      await snapshot(
        theme + "-Batch-intervals-" + size[0],
        ['dialog[aria-label="Batch intervals"] thead'],
        { stable: true },
      );
      await dialog.getByRole("button", { name: "Timing", exact: true }).click();
      await snapshot(
        theme + "-Batch-timing-" + size[0],
        [".intervalTable thead", ".intervalMode button.active"],
        { stable: true },
      );
      await dialog.getByRole("button", { name: "Signal", exact: true }).click();
    }
    await close();
    await resize(sizes.at(-1));
    if (await page.locator(".intervalPanel").isVisible())
      await button("Close statistics").click();
    await button("A/B cursors").click();
    await checkQuickCommands(page, false, resize, snapshot, theme, sizes);
    await checkAnalysis(page, resize, snapshot, theme, sizes);
  }
  for (const theme of ["Light", "Dark"]) {
    await applyTheme(theme);
    await checkExperiment(page, resize, snapshot, theme, sizes);
  }
  await audit.save();
  // More is conditional on the actual command bar width. All other states
  // must be reviewable at every target size in both color schemes.
  const names = new Set(captures.map((c) => c.name));
  assert.equal(names.size, captures.length, "Duplicate visual state");
  for (const name of names) {
    const state = name.replace(/^(Light|Dark)-/, "").replace(/-\d+$/, "");
    if (state === "More") continue;
    for (const theme of ["Light", "Dark"])
      for (const [width] of sizes)
        assert.ok(
          names.has(theme + "-" + state + "-" + width),
          "Missing " + state + " at " + width + " in " + theme,
        );
  }
  await writeFile(
    join(dir, "visual-matrix.json"),
    JSON.stringify(
      {
        renderer: "Playwright Chromium, emulated DPR only",
        captures,
      },
      null,
      2,
    ),
  );
  console.log(
    "HM_VISUAL_OK interrupted recovery, both themes, stop access, 6 viewport sizes",
    captures.length,
    "captures",
  );
}
