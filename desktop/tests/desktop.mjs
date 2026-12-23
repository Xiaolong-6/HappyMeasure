/**
 * Run via npm test from desktop after installing Playwright Chromium.
 * Exercise React with the real stdio sidecar. No serial hardware is used.
 */
import { spawn, spawnSync } from "node:child_process";
import { mkdtemp, mkdir, writeFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { createServer } from "vite";

const desktop = fileURLToPath(new URL("../", import.meta.url));
const src = fileURLToPath(new URL("../../src/", import.meta.url));
const dir = join(desktop, "test-results", "screenshots");
const temp = await mkdtemp(join(tmpdir(), "hm-desktop-"));
const python =
  process.env.PYTHON || (process.platform === "win32" ? "python" : "python3");
const env = {
  ...process.env,
  HAPPYMEASURE_DATA_DIR: temp,
  PYTHONPATH: [src, process.env.PYTHONPATH].filter(Boolean).join(delimiter),
};
const timingModel = "TIME Fast timing (simulated serial)";
const viewport = { width: 1440, height: 900 };
const summary = { version: null, runs: [], controls: {} };
let stage = "starting";
let modelSelected = null;
let page, browser, server, run, saved, failure;
let closing = false;

function check(condition, message) {
  if (!condition) throw new Error(message);
}

async function until(predicate, description, timeout = 15_000) {
  const end = performance.now() + timeout;
  do {
    if (failure) throw failure;
    if (await predicate()) return;
    await sleep(40);
  } while (performance.now() < end);
  throw new Error("Timed out waiting for " + description);
}

// Keep the Python process outside the renderer event loop. Rewriting request
// IDs allows two independent read-only probes to bracket the JS stall.
const child = spawn(python, ["-u", "-m", "happymeasure.engine"], {
  cwd: desktop,
  env,
  stdio: ["pipe", "pipe", "ignore"],
  windowsHide: true,
});
const pending = new Map();
let sequence = 0;
const exited = new Promise((resolve) => {
  child.once("close", (code) => {
    if (!closing)
      failure = new Error("Engine exited unexpectedly (" + code + ")");
    for (const { reject } of pending.values())
      reject(new Error("Engine exited"));
    pending.clear();
    resolve(code);
  });
});
child.on("error", () => {
  failure = new Error("Cannot start Python engine");
});
child.stdin.on("error", () => {
  if (!closing) failure = new Error("Engine input closed");
});
createInterface({ input: child.stdout, crlfDelay: Infinity }).on(
  "line",
  (line) => {
    try {
      const reply = JSON.parse(line);
      const request = pending.get(reply.id);
      check(request, "Unmatched engine reply");
      pending.delete(reply.id);
      request.resolve({ ...reply, id: request.id });
    } catch {
      failure = new Error("Invalid engine response");
    }
  },
);

function send(request) {
  return new Promise((resolve, reject) => {
    check(!closing && !failure, "Engine channel is closed");
    const id = "test-" + ++sequence;
    pending.set(id, { resolve, reject, id: request.id });
    child.stdin.write(JSON.stringify({ ...request, id }) + "\n");
  });
}

async function exchange(request) {
  // A test that inadvertently opts out of simulation must never reach a meter.
  if (
    ["start", "connect"].includes(request.op) &&
    request.config?.debug !== true
  ) {
    failure = new Error("Test attempted a non-simulator operation");
    throw failure;
  }
  const reply = await send(request);
  try {
    const data = reply.data;
    if (!reply.ok) {
      // Invalid drafts can be previewed between edits.
      check(request.op === "preview", "Engine rejected " + request.op);
    } else if (request.op === "hello") {
      summary.version = data.version;
    } else if (request.op === "connect") {
      modelSelected = data.label;
    } else if (request.op === "start") {
      run = { id: data.runId, config: request.config, points: [], polls: 0 };
    } else if (request.op === "poll" && run && data.runId === run.id) {
      check(data.state !== "error", "Acquisition ended in error");
      check(
        data.offset === (request.offset ?? 0) &&
          data.offset <= run.points.length,
        "Poll offset gap",
      );
      check(data.points.length <= 2048, "Oversized poll");
      check(
        data.count >= data.offset + data.points.length,
        "Poll exceeds acquired count",
      );
      for (let i = 0; i < data.points.length; i++) {
        const point = data.points[i];
        check(
          point.length === 3 && point.every(Number.isFinite),
          "Non-finite reading",
        );
        const index = data.offset + i;
        if (index < run.points.length) {
          check(
            point.every((v, j) => v === run.points[index][j]),
            "Changed replayed point",
          );
        } else {
          run.points.push(point);
        }
      }
      run.polls++;
      run.status = data.state;
      run.count = data.count;
      run.output = data.output;
    }
    return reply;
  } catch (error) {
    failure = error;
    throw error;
  }
}

async function save(name, bytes) {
  check(/\.csv$/i.test(name), "Expected a CSV export");
  const path = join(temp, "export.csv");
  await writeFile(path, Buffer.from(bytes));
  saved = path;
  return "export.csv";
}

// Compare *the actual saved bytes* to the UI's poll stream. Use Python for
// identical ties-to-even formatting at the exporter's 12/17-digit precision.
// No individual reading, serial number or local path goes to CI logs.
const compare = String.raw`
import csv, json, sys
points = json.load(sys.stdin)
with open(sys.argv[1], encoding="utf-8-sig", newline="") as stream:
    reader = csv.reader(stream)
    for row in reader:
        if row and row[0] == "Elapsed_s":
            break
    else:
        sys.exit("Missing CSV header")
    n = 0
    for n, row in enumerate(reader, 1):
        if n > len(points) and sys.argv[2] == "prefix":
            continue
        if n > len(points):
            sys.exit("Extra row")
        x, y, t = points[n-1]
        if row != [format(t, ".17g"), format(x, ".12g"), format(y, ".12g")]:
            sys.exit("Mismatch at row " + str(n))
    if n < len(points):
        sys.exit("Missing rows")
    print(n)
`;

function verifyFile(file, prefix = false) {
  const result = spawnSync(
    python,
    ["-X", "utf8", "-c", compare, file, prefix ? "prefix" : "all"],
    {
      env,
      input: JSON.stringify(run.points),
      encoding: "utf8",
      timeout: 30_000,
      windowsHide: true,
    },
  );
  const info = result.stderr?.trim();
  const safe =
    /^(Mismatch at row \d+|Extra row|Missing rows|Missing CSV header)$/.test(
      info,
    );
  check(result.status === 0, safe ? info : "CSV verification failed");
  return Number(result.stdout.trim());
}

const selector = ".trace-table tbody tr:first-child [data-count]";
const ui = (css) => page.locator(css).first();
const button = (parent, name) =>
  page
    .locator(parent + " button")
    .filter({ hasText: name })
    .first();
const field = (pattern) =>
  page
    .locator(".editor label")
    .filter({ hasText: pattern })
    .locator("input")
    .or(page.locator(".editor").getByLabel(pattern))
    .first();
const count = async () => Number(await ui(selector).getAttribute("data-count"));
const status = (state) => ui(".meter em." + state).isVisible();
const ready = () => until(() => ui(".start").isEnabled(), "Start enabled");

async function fill(pattern, value) {
  const input = field(pattern);
  await input.fill(String(value));
  await input.press("Tab");
}

async function connect(model) {
  stage = "connect simulator " + model;
  await ui("header .hardware").click();
  const select = ui('select[aria-label="Simulator model"]');
  await select.selectOption({ label: model });
  await ui("dialog .connect").click();
  await select.waitFor({ state: "hidden" });
  await ready();
}

async function start() {
  const previous = run;
  stage += " start";
  await ready();
  await ui(".start").click();
  await until(() => run && run !== previous, "new run");
  stage = stage.slice(0, -6);
}

async function finished(state = "completed", timeout = 35_000) {
  await until(
    async () => run.status === state && (await status(state)),
    state,
    timeout,
  );
  await ready();
  check(run.output === false, "Engine did not report output off");
  check(
    run.points.length === run.count && run.count > 0,
    "Undrained terminal reply",
  );
  await until(
    async () => (await count()) === run.count,
    "full trace count in React",
  );
}

async function exportAndCompare() {
  saved = null;
  stage += " CSV export";
  await ui(".export-selected").click();
  await until(() => saved, "CSV save");
  const rows = verifyFile(saved);
  check(rows === run.count, "Export length mismatch");
  return rows;
}

async function capture(name) {
  await page.evaluate(() => document.fonts.ready.then(() => true));
  await sleep(400);
  await page.screenshot({
    path: join(dir, name + ".png"),
    animations: "disabled",
  });
}

function stats(points) {
  const gaps = [];
  for (let i = 1; i < points.length; i++) {
    const gap = (points[i][2] - points[i - 1][2]) * 1000;
    check(gap > 0, "Elapsed time did not increase at point " + (i + 1));
    gaps.push(gap);
  }
  gaps.sort((a, b) => a - b);
  const n = gaps.length;
  const ms = (x) => Math.round(x * 1000) / 1000;
  return {
    medianMs: ms((gaps[Math.floor((n - 1) / 2)] + gaps[Math.floor(n / 2)]) / 2),
    p99Ms: ms(gaps[Math.ceil(n * 0.99) - 1]),
    maxMs: ms(gaps.at(-1)),
    over25ms: gaps.filter((g) => g > 25).length,
    over50ms: gaps.filter((g) => g > 50).length,
    over100ms: gaps.filter((g) => g > 100).length,
  };
}

async function stall() {
  // The probes do not advance the React cursor. Their count difference
  // brackets the busy loop and includes a small transport overhead.
  const snapshot = async () => {
    const reply = await send({
      op: "poll",
      runId: run.id,
      offset: run.points.length,
    });
    check(
      reply.ok && reply.data.state === "running",
      "Probe outside live acquisition",
    );
    return reply.data.count;
  };
  const t0 = performance.now();
  const before = await snapshot();
  const blockedMs = await page.evaluate(() => {
    const start = performance.now();
    while (performance.now() - start < 2000) {
      /* deliberately stall rendering */
    }
    return performance.now() - start;
  });
  const after = await snapshot();
  check(after > before, "No samples during renderer blockage");
  return {
    blockedMs: Math.round(blockedMs),
    probeWindowMs: Math.round(performance.now() - t0),
    samplesBetweenProbes: after - before,
  };
}

async function timed(kind, seconds) {
  stage = "TIME Fast " + kind;
  await fill(/Duration/i, seconds);
  await start();
  check(
    run.config.fast_acquisition && run.config.sweep_kind === "TIME",
    "Wrong profile",
  );
  check(run.config.debug_model === timingModel, "Wrong timing model");
  check(
    !run.config.continuous_time && run.config.duration_s === seconds,
    "Wrong duration",
  );
  await until(
    async () => run.points.length >= 10 && (await status("running")),
    "live samples",
  );
  const plot = ui(".plotArea:visible canvas");
  await plot.waitFor({ state: "visible" });
  if (kind === "hidden") {
    await ui(".plot-toggle").click();
    await plot.waitFor({ state: "hidden" });
  }
  if (kind === "visible") {
    await until(
      () => run.points.length >= 5001,
      "over 5,000 live points",
      95_000,
    );
    check(await status("running"), "Expected a live Time view");
    await capture("Time-Fast");
  }
  const blockage = kind === "stall" ? await stall() : {};
  await finished("completed", (seconds + 25) * 1000);
  check(run.points.at(-1)[2] >= seconds, "Fast acquisition ended early");
  if (seconds === 90)
    check(run.count > 5000, "Did not exceed the 5,000 point viewport");
  if (kind === "hidden") {
    await ui(".plot-toggle").click();
    await plot.waitFor({ state: "visible" });
  }
  const metrics = {
    kind,
    seconds,
    acquired: run.count,
    react: await count(),
    csv: await exportAndCompare(),
    ...stats(run.points),
    ...blockage,
  };
  summary.runs.push(metrics);
  console.log("HM_TIMING " + JSON.stringify(metrics));
}

async function controls() {
  stage = "continuous control check";
  const checkbox = field(/Run until stopped/i);
  if (!(await checkbox.isChecked())) {
    await page
      .locator(".editor label")
      .filter({ hasText: /Run until stopped/i })
      .first()
      .click();
  }
  await start();
  check(run.config.continuous_time, "Expected continuous measurement");
  await until(
    async () => run.points.length >= 25 && (await status("running")),
    "continuous data",
  );
  await ui(".pause").click();
  await until(
    async () => run.status === "paused" && (await status("paused")),
    "pause",
  );
  await sleep(350); // allow the outstanding read and its poll to finish
  const paused = run.points.length;
  const polls = run.polls;
  await until(() => run.polls >= polls + 2, "polls during pause");
  check(run.points.length === paused, "Unexpected samples during pause");
  const resumedAt = performance.now();
  await ui(".pause").click();
  await until(
    async () => run.points.length > paused && (await status("running")),
    "resume",
  );
  summary.controls.resumeToDataMs = Math.round(performance.now() - resumedAt);
  const stoppedAt = performance.now();
  await ui(".stop").click();
  await finished("stopped");
  summary.controls.stopToReadyMs = Math.round(performance.now() - stoppedAt);
  summary.controls.stoppedRows = await exportAndCompare();

  stage = "restart and close";
  const prior = new Set(await readdir(join(temp, "backups")));
  await start();
  await until(
    async () => run.points.length >= 25 && (await status("running")),
    "restart",
  );
  await page.close();
  closing = true;
  child.stdin.end();
  await until(() => child.exitCode !== null, "engine shutdown on EOF");
  check((await exited) === 0, "Engine failed during close");
  const files = (await readdir(join(temp, "backups"))).filter(
    (f) => !prior.has(f) && f.endsWith(".csv"),
  );
  check(files.length === 1, "Missing close backup");
  summary.controls.receivedAtClose = run.points.length;
  summary.controls.backupRows = verifyFile(
    join(temp, "backups", files[0]),
    true,
  );
}

async function workflows() {
  const nav = (s) =>
    page
      .locator("header .commands > button")
      .filter({ hasText: s })
      .first()
      .click();
  const close = () => ui("dialog[open] [title=Close]").click();
  const rows = () => page.locator(".trace-table tbody tr").count();
  const checkRows = (n) =>
    until(async () => (await rows()) === n, "row count " + n);
  stage = "Step SI / safety";
  await fill(/^Step$/, "0");
  await sleep(350);
  check(await ui(".start").isDisabled(), "Zero step enabled");
  await fill(/^Start$/, "-100 mV");
  await fill(/^Stop$/, "100 mV");
  await fill(/^Step$/, "10 mV");
  await fill(/Device/i, "R3 · Standard");
  await start();
  await finished();
  check(run.count === 21, "SI point count");
  await exportAndCompare();
  stage = "Import CSV";
  await ui(".traceBar input[type=file]").setInputFiles(saved);
  await checkRows(2);
  check((await count()) === 21, "Wrong import count");
  stage = "Restore backup";
  await nav("Restore");
  await ui("dialog[open] button.listItem").click();
  await checkRows(3);
  check((await count()) === 21, "Wrong restore count");
  stage = "Presets";
  await nav("Presets");
  await ui("dialog input").fill("Short sweep");
  await button("dialog", /Save current/).click();
  await close();
  await fill(/^Step$/, "5 mV");
  await nav("Presets");
  await button("dialog", /Load/).click();
  await ready();
  check((await field(/^Step$/).inputValue()) === "10 mV", "Preset round trip");
  stage = "Current source / dark";
  await ui(".editor select").selectOption("CURR");
  await fill(/^Stop$/, "8 µA");
  await fill(/^Step$/, "1 µA");
  await fill(/Device/i, "I1 · Current source");
  await nav("Settings");
  await button("dialog", /Dark/).click();
  await close();
  await start();
  await finished();
  check(run.count === 9 && run.config.mode === "CURR", "Current source");
  await exportAndCompare();
  await ui(".toast").waitFor({ state: "hidden" });
  await page.mouse.move(2, 2);
  await capture("Dark-Current");
  await ui("header .hardware").click();
  await button("dialog", /4-wire/).click();
  await capture("Dark-Hardware");
  await close();
  stage = "Custom timing";
  await button(".modes", /Time/).click();
  await button(".editor .seg", /Custom/).click();
  await fill(/Duration/, "1 s");
  await fill(/Interval/, "250 ms");
  await start();
  await finished();
  check(
    run.config.custom_acquisition && run.count === 5,
    "Custom timing count",
  );
  await exportAndCompare();
  await ui(".toast").waitFor({ state: "hidden" });
  stage = "Resize";
  for (const width of [800, 940, 1024, 1200, 1280, 1440, 1600]) {
    await page.setViewportSize({ width, height: width < 1050 ? 640 : 860 });
    await sleep(100);
    const result = await page.evaluate(() =>
      ["header", ".plotBar", "footer", ".commands", ".meter", ".workspace"].map(
        (k) => [
          k,
          document.querySelector(k).scrollWidth -
            document.querySelector(k).clientWidth,
        ],
      ),
    );
    check(
      result.every(([, overflow]) => overflow <= 1),
      "Overflow at " + width + " pixels: " + JSON.stringify(result),
    );
    if (width === 800) await capture("Compact");
  }
  if (failure) throw failure;
  console.log(
    "HM_WORKFLOWS_OK SI units, presets, import, recovery, current source, Custom, resize",
  );
}

async function exercise() {
  stage = "boot";
  await mkdir(dir, { recursive: true });
  server = await createServer({
    root: desktop,
    logLevel: "error",
    server: { host: "127.0.0.1", port: 0, open: false },
  });
  await server.listen();
  browser = await chromium.launch({
    headless: true,
    executablePath: process.env.CHROMIUM_PATH || undefined,
  });
  page = await browser.newPage({
    viewport,
    deviceScaleFactor: 1,
    colorScheme: "light",
  });
  page.setDefaultTimeout(25_000);
  page.on("pageerror", (error) => {
    failure = new Error("Uncaught renderer exception: " + error.name);
  });
  await page.exposeFunction("__hmTestExchange", exchange);
  await page.exposeFunction("__hmTestSave", save);
  await page.goto("http://127.0.0.1:" + server.httpServer.address().port + "/");
  await until(
    () => summary.version && modelSelected,
    "simulator startup",
    30_000,
  );
  await ready();

  if (modelSelected !== "Linear resistor 10 kΩ")
    await connect("Linear resistor 10 kΩ");
  if (process.argv.includes("--workflows")) return workflows();
  stage = "Step resistor";
  await button(".modes", /^\s*Step\s*$/i).click();
  await fill(/Device/i, "R1 · 10 kΩ");
  if (await field(/Operator/i).isVisible()) await fill(/Operator/i, "Lab A");
  await start();
  await finished();
  await connect("Diode-like nonlinear");
  stage = "Step diode comparison";
  await fill(/Device/i, "D1 · Diode");
  await start();
  await finished();
  check(
    (await page.locator(".trace-table tbody tr").count()) >= 2,
    "Missing comparison trace",
  );
  await ui(".view-log").click();
  await capture("Step-Comparison");
  const frame = await ui(".plotArea canvas").boundingBox();
  check(frame && frame.width > 200 && frame.height > 100, "No room for chart");
  await page.mouse.move(
    frame.x + frame.width * 0.81,
    frame.y + frame.height * 0.55,
  );
  await capture("Cursor");
  await page.mouse.move(2, 2);
  await sleep(100);

  stage = "compact commands";
  await page.setViewportSize({ width: 940, height: 760 });
  await page
    .locator("header .commands > button")
    .filter({ hasText: /More/i })
    .click();
  await capture("More");
  const [menu, strip] = await Promise.all([
    ui("header .menu").boundingBox(),
    ui(".meter").boundingBox(),
  ]);
  check(
    menu && strip && menu.y + menu.height <= strip.y + 1,
    "Commands obscured readings",
  );
  await page.keyboard.press("Escape");
  await page.setViewportSize(viewport);
  await ui(".view-log").click();

  stage = "Adaptive";
  await button(".modes", /^\s*Adaptive\s*$/i).click();
  await fill(/Device/i, "D1 · Adaptive");
  await start();
  await finished();
  await capture("Adaptive");

  await connect(timingModel);
  stage = "Time setup";
  await button(".modes", /^\s*Time\s*$/i).click();
  await button(".editor .seg", /^\s*Fast\s*$/i).click();
  await fill(/Device/i, "R2 · Stability");
  await timed("visible", 90);
  await timed("hidden", 90);
  await timed("stall", 10);
  await controls();
  if (failure) throw failure;
  await writeFile(
    join(dir, "timing.json"),
    JSON.stringify(summary, null, 2) + "\n",
  );
  console.log("HM_DESKTOP_OK " + JSON.stringify(summary));
}

try {
  await exercise();
} catch (error) {
  const name =
    error.name === "TimeoutError"
      ? "Playwright timeout"
      : error.message.split("\n")[0];
  const reason = /[\\/]/.test(name)
    ? "Local execution error"
    : name.slice(0, 120);
  const location = error.message?.match(
    /waiting for (locator\([^)\n]+\))/,
  )?.[1];
  const detail = {
    location,
    stage,
    reason,
    engine: failure?.message,
    state: run?.status,
    received: run?.points.length,
    count: run?.count,
    completed: summary.runs,
  };
  console.error("HM_DESKTOP_FAILED " + JSON.stringify(detail));
  if (page && !page.isClosed()) {
    await page
      .screenshot({ path: join(dir, "Failure.png"), timeout: 5000 })
      .catch(() => {});
  }
  process.exitCode = 1;
} finally {
  if (!closing) {
    closing = true;
    child.stdin.end();
  }
  await browser?.close();
  await server?.close();
  await exited;
  await rm(temp, { recursive: true, force: true });
}
