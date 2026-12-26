import { checkInstrumentCsv } from "./instrument-csv-workflows.mjs";
import { checkBatchIntervals } from "./batch-intervals-workflows.mjs";
import { checkRestore } from "./restore-workflows.mjs";
import { checkMenuPages } from "./menu-workflows.mjs";
import { checkPresets } from "./preset-workflows.mjs";
import { inspectUpdates } from "./update-workflows.mjs";
import { inspectTooltips } from "./tooltip-workflows.mjs";
import { inspectUnsaved } from "./recovery-workflows.mjs";
import { inspectControl } from "./control-workflows.mjs";
import { checkClassicReview } from "./migration-workflows.mjs";
import { checkRecordedSettings } from "./recorded-workflows.mjs";
/**
 * Run via npm test from desktop after installing Playwright Chromium.
 * Exercise React with the real stdio sidecar. No serial hardware is used.
 */
import { spawn, spawnSync } from "node:child_process";
import {
  mkdtemp,
  mkdir,
  writeFile,
  readdir,
  rm,
  rename,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { createServer } from "vite";
import {
  checkSourcePreview,
  checkSequenceEditor,
} from "./sequence-workflows.mjs";
import { inspectConnections } from "./connection-workflows.mjs";
import { checkCompactSetup } from "./setup-workflows.mjs";
import {
  inspectTraces,
  inspectLive,
  inspectReloadGuard,
  inspectLiveRange,
} from "./bench-workflows.mjs";
import { checkPlotWorkflows } from "./plot-workflows.mjs";

const desktop = fileURLToPath(new URL("../", import.meta.url));
const src = fileURLToPath(new URL("../../src/", import.meta.url));
const visual = process.argv.includes("--visual");
const dir = join(desktop, "test-results", visual ? "visual" : "screenshots");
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
let droppedPolls = 0,
  droppedStops = 0;
let stage = "starting";
let modelSelected = null;
let page, browser, server, run, saved, failure;
let closing = false,
  cancelOnce = false,
  imageHeight = 0,
  imageWidth = 0;
const documents = new Map();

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

let previewCalls = 0;
async function exchange(request) {
  if (request.op === "preview") previewCalls++;
  // A test that inadvertently opts out of simulation must never reach a meter.
  if (
    ["start", "connect"].includes(request.op) &&
    request.config?.debug !== true
  ) {
    failure = new Error("Test attempted a non-simulator operation");
    throw failure;
  }
  if (request.op === "poll" && droppedPolls) {
    droppedPolls--;
    throw Error("Dropped poll for recovery test");
  }
  if (request.op === "stop" && droppedStops) {
    droppedStops--;
    throw Error("Dropped stop for recovery test");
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
      run = {
        id: data.runId,
        config: request.config,
        points: [],
        polls: 0,
        rangeRequests: [],
      };
    } else if (request.op === "range") {
      check(request.runId === run.id, "Range requested on another trace");
      run.rangeRequests.push(request.action);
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
      run.range = data.range;
      run.output = data.output;
    }
    return reply;
  } catch (error) {
    failure = error;
    throw error;
  }
}

async function save(name, bytes) {
  if (cancelOnce) {
    cancelOnce = false;
    return null;
  }
  if (name.endsWith(".svg") || name.endsWith(".pdf")) {
    documents.set(name, Buffer.from(bytes).toString("utf8"));
    return name;
  }
  if (name.endsWith(".png")) {
    imageHeight = Buffer.from(bytes).readUInt32BE(20);
    imageWidth = Buffer.from(bytes).readUInt32BE(16);
    return "plot.png";
  }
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

async function finished(
  state = "completed",
  timeout = 35_000,
  disconnected = false,
) {
  await until(
    async () => run.status === state && (await status(state)),
    state,
    timeout,
  );
  if (disconnected) {
    await ui("header .hardware:enabled").waitFor();
    check(
      await ui(".start").isDisabled(),
      "Interrupted session allowed Start without verification",
    );
    check(
      (await ui("header .hardware").innerText()).includes("Set up instrument"),
      "Missing setup action after recovery",
    );
  } else await ready();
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

async function capture(name, target = page) {
  await target.evaluate(() => document.fonts.ready.then(() => true));
  await sleep(400);
  await target.screenshot({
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
    await inspectLive(page);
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
  // Follow the measured interval across the acknowledged pause. Polling
  // continues with the chart held on the two original acquisition indices.
  const locate = page.getByRole("button", {
    name: /^Locate longest interval .*Pause$/,
  });
  await locate.click({ timeout: 5000 });
  const pins = page.locator(".cursorChips .pinIndex");
  await page.locator(".cursorDeltas").waitFor({ timeout: 3000 });
  await page.locator(".resumeFit").waitFor({ timeout: 3000 });
  const verifyPair = async () => {
    const labels = await pins.allTextContents();
    check(
      labels.join(",") === "#" + paused + ",#" + (paused + 1),
      "Wrong interval pair " + labels,
    );
  };
  await verifyPair();
  const heldAt = run.points.length;
  await until(() => run.points.length > heldAt, "polls during interval review");
  check(await ui(".stop").isEnabled(), "Stop unavailable on a held chart");
  await verifyPair();
  const stoppedAt = performance.now();
  await ui(".stop").click();
  await finished("stopped");
  summary.controls.stopToReadyMs = Math.round(performance.now() - stoppedAt);
  await ui(".resumeFit").click();
  await ui("button[aria-label='A/B cursors']").click();
  await ui(".plot-toggle").click();
  await ui(".meter button[aria-label='Details']").click();
  await locate.click({ timeout: 5000 });
  await page.locator(".cursorDeltas").waitFor({ timeout: 3000 });
  await verifyPair();
  await ui(".resumeFit").click();
  await ui("button[aria-label='A/B cursors']").click();
  console.log("HM_GAP_OK live and recorded pause, held A/B, Stop, hidden plot");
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
  const close = () => ui("dialog[open] [aria-label=Close]").click();
  const rows = () => page.locator(".trace-table tbody tr").count();
  const checkRows = (n) =>
    until(async () => (await rows()) === n, "row count " + n);
  stage = "Integration time help";
  const ranges = page
    .locator(".editor details summary")
    .filter({ hasText: "Ranges" });
  await ranges.click();
  await field(/^NPLC$/).hover();
  await page.getByRole("tooltip").filter({ hasText: "50 Hz" }).waitFor();
  await capture("Help-NPLC");
  await page.mouse.move(1, 1);
  await ranges.click();
  stage = "Source preview";
  await checkSourcePreview(page, capture, fill);
  stage = "Adaptive sequence controls";
  await checkSequenceEditor(page);
  stage = "Step SI / safety";
  await fill(/^Step$/, "0");
  await sleep(350);
  check(await ui(".start").isDisabled(), "Zero step enabled");
  await ui(".planView [role=status]").waitFor();
  check(
    !(await ui(".planKey b").innerText()),
    "Invalid draft retained the old program",
  );
  await fill(/^Start$/, "-100 mV");
  await fill(/^Stop$/, "100 mV");
  await fill(/^Step$/, "10 mV");
  await fill(/Device/i, "R3 · Standard");
  await fill(/^Comment$/, "23 °C, before anneal");
  await start();
  await finished();
  check(run.count === 21, "SI point count");
  await exportAndCompare();
  await until(
    async () =>
      (await ui(".trace-table tbody .storage").innerText()) === "Exported",
    "saved marker",
  );
  stage = "Import CSV";
  await ui(".traceBar input[type=file]").setInputFiles(saved);
  await button("dialog", /Skip duplicates/).click();
  await ui("dialog").waitFor({ state: "hidden" });
  await checkRows(1);
  await ui(".traceBar input[type=file]").setInputFiles(saved);
  await button("dialog", /Keep copies/).click();
  await checkRows(2);
  check((await count()) === 21, "Wrong import count");
  check(
    (await ui(".trace-table tbody .storage").innerText()) === "Imported",
    "Missing import source",
  );
  stage = "Backup browser";
  await checkRestore(page);
  stage = "Restore backup";
  await nav("Restore");
  await page
    .getByRole("button", { name: "Restore trace", exact: true })
    .click();
  await button("dialog", /Keep copies/).click();
  await checkRows(3);
  check((await count()) === 21, "Wrong restore count");
  check(
    (await ui(".trace-table tbody .storage").innerText()) === "Restored",
    "Missing restore source",
  );
  stage = "Presets";
  await page.evaluate(() => localStorage.setItem("hm:presets", "{}"));
  await nav("Presets");
  await page.getByText(/Some presets could not be read/).waitFor();
  await page.getByLabel("Preset name", { exact: true }).fill("Short sweep");
  await button("dialog", /Save current/).click();
  await close();
  await fill(/^Step$/, "5 mV");
  await fill(/^Comment$/, "");
  const setWiring = async (terminal, sense) => {
    await ui("header .hardware").click();
    const setup = page.locator(".instrumentSetup");
    await setup.getByText(terminal, { exact: true }).click();
    await setup.getByText(sense, { exact: true }).click();
    await setup.locator(".connect").click();
    await setup.waitFor({ state: "hidden" });
    await ready();
  };
  await setWiring("Front", "4-wire");
  await nav("Presets");
  await button("dialog", /Load/).click();
  await ready();
  check((await field(/^Step$/).inputValue()) === "10 mV", "Preset round trip");
  check(
    (await field(/^Comment$/).inputValue()) === "23 °C, before anneal",
    "Preset lost comment",
  );
  stage = "Preset manager";
  await checkPresets(page);
  stage = "Current source / dark";
  await ui(".editor select").selectOption("CURR");
  await button(".modes", /^Adaptive$/).click();
  await button(".editor .seg", /^Logic$/).click();
  await ui(".editor textarea").fill("");
  await button(".modes", /^Step$/).click();
  await fill(/^Stop$/, "8 µA");
  await fill(/^Step$/, "1 µA");
  await fill(/Device/i, "I1 · Current source");
  await nav("Settings");
  await button("dialog", /Dark/).click();
  await close();
  await start();
  await finished();
  check(run.count === 9 && run.config.mode === "CURR", "Current source");
  check(
    run.config.terminal === "FRON" && run.config.sense_mode === "4W",
    "Preset changed wiring",
  );
  await exportAndCompare();
  await ui(".toast").waitFor({ state: "hidden" });
  await page.mouse.move(2, 2);
  await capture("Dark-Current");
  await ui("header .hardware").click();
  await button("dialog", /4-wire/).click();
  await capture("Dark-Hardware");
  await page.mouse.move(1, 1);
  await button("dialog", /4-wire/).hover();
  await page.getByRole("tooltip").filter({ hasText: "sense leads" }).waitFor();
  await capture("Help-Sensing");
  await page.mouse.move(1, 1);
  await close();
  stage = "Inactive current program stays empty after restore";
  await setWiring("Rear", "2-wire");
  const beforeCopy = await rows();
  await nav("Restore");
  await page
    .getByRole("button", { name: "Restore trace", exact: true })
    .click();
  await button("dialog", /Keep copies/).click();
  await checkRows(beforeCopy + 1);
  await ui('[data-tip="Trace actions"]').click();
  await button("dialog", /Copy settings to next run/).click();
  await ready();
  check((await count()) === 9, "Restored wrong current trace");
  await ui("header .output").click();
  check(
    /Rear.*2-wire.*Next run/.test(await ui("dialog").innerText()),
    "Restored trace changed wiring",
  );
  await close();
  await button(".modes", /^Adaptive$/).click();
  check(
    (await ui(".editor textarea").inputValue()) === "",
    "Invented Adaptive logic",
  );
  await sleep(350);
  check(await ui(".start").isDisabled(), "Blank Adaptive program can start");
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
  for (const width of [800, 940, 1024, 1200, 1280, 1366, 1440, 1600, 3840]) {
    await page.setViewportSize({
      width,
      height:
        width < 1050 ? 640 : width === 1366 ? 768 : width === 3840 ? 2160 : 860,
    });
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
  await page.setViewportSize(viewport);
  stage = "Classic settings review";
  await nav("Settings");
  await button("dialog", /^Import$/).click();
  await button("dialog", /Import classic/).click();
  await ui('dialog input[type="file"]').setInputFiles(
    join(desktop, "..", "tests", "fixtures", "classic-settings.json"),
  );
  await button("dialog", /Add to presets/).click();
  await page.getByText("Classic defaults", { exact: true }).waitFor();
  await close();
  check(
    (await ui(".editor select").inputValue()) === "CURR",
    "Migration changed setup",
  );
  stage = "Mixed preset review";
  await nav("Settings");
  await button("dialog", /^Import$/).click();
  await button("dialog", /Import classic/).click();
  await checkClassicReview(page);
  await close();
  check(
    (await ui(".editor select").inputValue()) === "CURR",
    "Mixed import changed the source",
  );
  stage = "Source drafts";
  const src = (m) => ui(".editor select").selectOption(m);
  const mode = (s) => button(".modes", s).click();
  await src("VOLT");
  await mode(/^Step$/);
  await fill(/^Stop$/, "20 mV");
  await fill(/Compliance/, "5 µA");
  await ready();
  await src("CURR");
  await nav("Plot");
  await nav("Setup");
  await src("VOLT");
  await ready();
  check(
    (await field(/^Stop$/).inputValue()) === "20 mV" &&
      (await field(/Compliance/).inputValue()) === "5 µA",
    "Source draft lost",
  );
  stage = "Hidden field / actual endpoint";
  await field(/^Step$/).fill("");
  await mode(/Time/);
  await ready();
  await mode(/^Step$/);
  await fill(/^Start$/, "0 V");
  await fill(/^Stop$/, "1 V");
  await fill(/^Step$/, "0.3 V");
  await fill(/Compliance/, "1 mA");
  await start();
  await finished();
  check(
    Math.abs(run.points.at(-1)[0] - 0.9) < 1e-10 &&
      (await ui("footer .summary").innerText()).includes("900 mV"),
    "Last point mismatch",
  );
  stage = "Five plots at minimum size";
  await page.setViewportSize({ width: 800, height: 600 });
  for (const v of ["Log", "V/I", "dV/dI", "Time"])
    await button(".plotBar .viewButtons", new RegExp("^" + v + "$")).click();
  await sleep(500);
  const plots = await page
    .locator(".plotArea canvas:first-of-type")
    .evaluateAll((nodes) =>
      nodes.map((c) => {
        const pixels = c
          .getContext("2d")
          .getImageData(0, 0, c.width, c.height).data;
        const different = pixels.some((p, i) => i % 4 === 0 && p !== pixels[0]);
        return c.clientHeight >= 200 && different;
      }),
    );
  check(
    plots.length === 5 && plots.every(Boolean),
    "Blank or undersized plots",
  );
  await ui("[data-tip='Save plot']").click();
  await ui('[aria-label="Save PNG"]').click();
  await until(() => imageHeight >= 1000, "full stacked PNG");
  for (const format of ["svg", "pdf"]) {
    await ui("[data-tip='Save plot']").click();
    await ui('[aria-label="Save ' + format.toUpperCase() + '"]').click();
    const name = "HappyMeasure-plot." + format;
    await until(() => documents.has(name), "full stacked " + format);
    const file = documents.get(name);
    if (format === "svg") {
      const ok = await page.evaluate((source) => {
        const doc = new DOMParser().parseFromString(source, "image/svg+xml");
        return (
          doc.documentElement.nodeName === "svg" &&
          !doc.querySelector("script,image,parsererror") &&
          doc.querySelectorAll("path").length > 5 &&
          doc.querySelectorAll("clipPath").length >= 5 &&
          doc.documentElement.height.baseVal.value >= 1000
        );
      }, file);
      check(ok, "Invalid or incomplete stacked vector SVG");
    } else {
      const offset = Number(file.match(/startxref\s+(\d+)/)?.[1]);
      check(
        file.startsWith("%PDF-1.4") &&
          file.slice(offset).startsWith("xref") &&
          !file.includes("/Image") &&
          file.includes(" W n") &&
          file.includes(" Tj"),
        "Invalid or flattened PDF",
      );
    }
  }
  console.log("HM_VECTOR_OK stacked PNG, SVG and PDF");
  await page.setViewportSize(viewport);
  stage = "Stop with zero points";
  await ui(".editor details summary").click();
  await fill(/^Delay$/, "2 s");
  const filesBefore = await readdir(join(temp, "backups"));
  await start();
  await ui("footer .stop").click();
  await until(() => status("stopped"), "stop");
  await ready();
  check(
    !run.count &&
      (await ui(".toast").textContent()).includes("no readings") &&
      (await readdir(join(temp, "backups"))).length === filesBefore.length,
    "Incorrect zero point message or backup",
  );
  await fill(/^Delay$/, "0 s");
  await connect(timingModel);
  stage = "Meter and independent panel";
  check(
    !(await page
      .locator("header .commands button")
      .filter({ hasText: /^Front panel$/i })
      .count()),
    "Duplicate front panel command",
  );
  await ui("header .output").click();
  await page.getByRole("dialog", { name: "Output & wiring" }).waitFor();
  await close();
  await inspectReloadGuard(field(/Device/i), true);
  await fill(/Device/i, "R2 · Time response");
  await mode(/Time/);
  await button(".editor .seg", /^Fast$/).click();
  await fill(/Duration/, "90 s");
  await start();
  await until(() => run.points.length > 10, "some points");
  await page.setViewportSize({ width: 800, height: 600 });
  const detach = page
    .locator(".meterActions")
    .getByRole("button", { name: "Open in separate window" });
  const [panel] = await Promise.all([
    page.waitForEvent("popup", { timeout: 8000 }),
    detach.click(),
  ]);
  await panel.locator(".remoteDigits").waitFor({ timeout: 8000 });
  await inspectReloadGuard(page.locator(".meter"));
  await inspectReloadGuard(panel.locator(".remoteDigits"));
  await panel.setViewportSize({ width: 640, height: 434 });
  await panel.evaluate(() => document.fonts.ready.then(() => true));
  await panel.screenshot({ path: join(dir, "Front-Panel.png") });
  stage = "Live current range";
  await inspectLiveRange(page, panel, run, until);
  stage = "More + Escape and independent panel";
  await nav(/^More$/);
  await ui("header .menu").waitFor({ state: "visible" });
  await page.keyboard.press("Escape");
  const prior = run.points.length;
  await until(
    () => run.points.length > prior && run.status === "running",
    "live after Escape",
  );
  check(!(await ui("header .menu").isVisible()), "Menu still open");
  await panel.getByRole("button", { name: "Pause", exact: true }).hover();
  await panel
    .getByRole("tooltip")
    .filter({ hasText: "Bias can remain on" })
    .waitFor();
  await panel.getByRole("button", { name: "Pause", exact: true }).click();
  await until(() => status("paused"), "remote pause");
  await panel.getByRole("button", { name: "Resume", exact: true }).click();
  await until(() => status("running"), "remote resume");
  await panel.getByRole("button", { name: "Stop", exact: true }).click();
  await finished("stopped");
  check(
    !(await page.locator(".meter .rangeTrigger").count()),
    "Stopped trace had live range controls",
  );
  await panel.getByLabel("Fixed current range").waitFor({ state: "hidden" });
  await panel.close();
  await page.setViewportSize(viewport);
  stage = "Stopped record and header-only source detection";
  const n = await rows(),
    stopped = run.count;
  await nav("Restore");
  await page
    .getByRole("button", { name: "Restore trace", exact: true })
    .click();
  await button("dialog", /Keep copies/).click();
  await checkRows(n + 1);
  check(
    (await status("stopped")) && (await count()) === stopped,
    "Stop lost during restore",
  );
  await ui(".traceBar input[type=file]").setInputFiles({
    name: "I-driven.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      "Elapsed_s,Current_A,Voltage_V\n0,0.001,1\n1,0.002,2\n",
    ),
  });
  await checkRows(n + 2);
  await ui("[data-tip='View data']").click();
  check(
    (await ui("dialog").innerText()).includes("Source (A)") &&
      (await ui("dialog").innerText()).includes("Read (V)"),
    "Reversed source and measure",
  );
  await close();
  stage = "Missing instrument settings";
  await ui('.meter [aria-label="Details"]').click();
  const details = await ui("dialog .detailList").innerText();
  check(
    ["Compliance", "Terminals", "Integration", "Instrument"].every((key) =>
      new RegExp(key + "\\s*Unknown").test(details),
    ),
    "Imported columns invented instrument settings",
  );
  await close();
  await ui('[data-tip="Trace actions"]').click();
  check(
    await button("dialog", /Copy settings to next run/).isDisabled(),
    "Data-only record allowed setup copy",
  );
  await close();
  stage = "Adaptive drafts and plot accuracy";
  await checkPlotWorkflows(page);
  for (const manual of [false, true]) {
    stage = "Interrupted transport and final drain";
    await start();
    await until(() => run.points.length > 10, "data before interrupted polls");
    const prefix = run.points.length;
    droppedStops = manual ? 3 : 0;
    droppedPolls = 3;
    if (manual) {
      const retry = button(".app", /Retry stop and recover/);
      await retry.waitFor();
      check(
        !droppedStops && !droppedPolls,
        "Did not exercise stop retry limit",
      );
      await retry.click();
    }
    await finished("stopped", 35_000, true);
    check(run.count > prefix, "No new points during poll outage");
    await exportAndCompare();
    await connect(timingModel);
  }
  stage = "Recorded settings";
  await checkRecordedSettings(page);
  stage = "Instrument CSV import";
  await checkInstrumentCsv(page);
  stage = "Batch interval comparison";
  await checkBatchIntervals(page);
  stage = "Recovery after failed close";
  await rename(join(temp, "backups"), join(temp, "earlier"));
  await writeFile(join(temp, "backups"), "blocked");
  await start();
  await until(() => run.points.length > 10, "points before close");
  const denied = await send({ op: "shutdown" });
  check(
    !denied.ok && denied.error.includes("Backup failed"),
    "Unsafe close reply",
  );
  await page.evaluate(() =>
    window.dispatchEvent(new Event("hm-close-blocked")),
  );
  await until(
    () => run.status === "stopped" && run.points.length === run.count,
    "drained after close refusal",
  );
  const alternate = button("dialog", /Save CSV as/);
  cancelOnce = true;
  saved = null;
  await alternate.click();
  await until(() => !cancelOnce, "canceled save");
  check(
    !saved && (await send({ op: "recovery_state" })).data.pending.length === 1,
    "Cancel marked trace as saved",
  );
  await alternate.click();
  await until(() => saved, "alternate CSV");
  check(verifyFile(saved) === run.count, "Recovery lost rows");
  await until(
    async () => !(await send({ op: "recovery_state" })).data.pending.length,
    "recovery resolved",
  );
  if (failure) throw failure;
  await checkMenuPages(page);
  console.log(
    "HM_WORKFLOWS_OK interrupted polls, stop retry, adaptive drafts, plot integrity, panel, drafts, migration, five plots, Escape, zero stop, failed close, Save As, duplicate review, SI units, presets, import, recovery, current source, Custom, resize",
  );
}

async function exercise() {
  stage = "boot";
  await mkdir(dir, { recursive: true });
  server = await createServer({
    root: desktop,
    // Render fault injection is confined to this Vite test server.
    plugins: [
      {
        name: "test-display-failure",
        enforce: "pre",
        transform(code, id) {
          if (!id.endsWith("/src/main.tsx")) return;
          const marker = "const b = useBench();";
          check(code.includes(marker), "Missing bench render hook");
          return code.replace(
            marker,
            marker +
              ' if ((window.failRender === "launch" && b.starting) || (window.failRender === "live" && b.active && b.updated)) throw Error("Injected display failure");',
          );
        },
      },
    ],
    logLevel: "error",
    server: {
      host: "127.0.0.1",
      port: 0,
      open: false,
      watch: null,
      hmr: false,
    },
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
  const url = "http://127.0.0.1:" + server.httpServer.address().port + "/";
  if (process.argv.includes("--workflows")) {
    stage = "Desktop updates";
    await inspectUpdates(browser, url);
    stage = "Contextual help";
    await inspectTooltips(browser, url);
    stage = "Control acknowledgements";
    await inspectControl(browser, url);
    stage = "Unsaved close review";
    await inspectUnsaved(browser, url);
    stage = "Instrument setup";
    await inspectConnections(browser, url, (target, name) =>
      capture(name, target),
    );
  }
  if (visual) {
    stage = "Stage interrupted simulator recording";
    const staged = spawnSync(
      python,
      [
        "-c",
        'import pathlib, runpy, sys; runpy.run_path("../tests/happymeasure/test_time_crash.py")["interrupt_simulator"](pathlib.Path(sys.argv[1]))',
        temp,
      ],
      { cwd: desktop, env, timeout: 30000, windowsHide: true },
    );
    check(staged.status === 0, "Could not stage interrupted simulator trace");
  }
  stage = "First launch";
  await page.goto(url);
  await page.locator("dialog .instrumentSetup").waitFor();
  check(
    !modelSelected && (await ui(".start").isDisabled()),
    "First launch chose a device",
  );
  // The two CI suites contribute disjoint files to the same evidence folder.
  if (!process.argv.includes("--workflows")) await capture("First-Launch");
  await page
    .getByRole("button", { name: "Use simulator", exact: true })
    .click();
  await until(
    () => summary.version && modelSelected,
    "simulator startup",
    30_000,
  );
  await ready();

  if (modelSelected !== "Linear resistor 10 kΩ")
    await connect("Linear resistor 10 kΩ");
  if (visual) {
    stage = "Visual review";
    const { reviewDesktop } = await import("./visual-workflows.mjs");
    await reviewDesktop({
      page,
      dir,
      connect,
      timingModel,
      start,
      finished,
      fill,
      ready,
    });
    if (failure) throw failure;
    return;
  }
  if (process.argv.includes("--workflows")) return workflows();
  stage = "Step resistor";
  await button(".modes", /^\s*Step\s*$/i).click();
  await ready();
  stage = "Stable run labels";
  const priorChecks = previewCalls;
  const planCanvas = await ui(".planView canvas").elementHandle();
  const startButton = ui(".start");
  await startButton.evaluate((start) => {
    start.dataset.locks = "0";
    new MutationObserver((changes) => {
      start.dataset.locks = String(+start.dataset.locks + changes.length);
    }).observe(start, { attributes: true, attributeFilter: ["disabled"] });
  });
  for (const [label, text] of [
    [/^Device$/, "R00"],
    [/^Comment$/, "abc"],
  ]) {
    const input = field(label);
    await input.fill("");
    await input.pressSequentially(text, { delay: 75 });
    check(await startButton.isEnabled(), "Run labels disabled Start");
  }
  await ui(".deviceLabel button").click();
  check(
    (await field(/^Device$/).inputValue()) === "R01",
    "Device increment failed",
  );
  await fill(/Device/i, "R1 · 10 kΩ");
  const note = "Room temperature · 23 °C";
  await fill(/^Comment$/, note);
  await sleep(220);
  check(previewCalls === priorChecks, "Run labels requested a new preview");
  check(
    (await startButton.getAttribute("data-locks")) === "0",
    "Start flickered",
  );
  check(
    await planCanvas.evaluate((c) => c.isConnected),
    "Plan remounted during label edits",
  );
  check(
    (await ui(".meter .tagLine em").innerText()).toLowerCase() === "ready",
    "Lost ready state",
  );
  console.log(
    "HM_LABELS_OK Device, increment and Comment kept the validated plan and Start",
  );
  const deviceBox = await field(/^Device$/).boundingBox();
  const commentBox = await field(/^Comment$/).boundingBox();
  check(
    deviceBox &&
      commentBox &&
      deviceBox.x === commentBox.x &&
      deviceBox.width === commentBox.width &&
      deviceBox.y + deviceBox.height <= commentBox.y,
    "Device and Comment must occupy separate aligned rows",
  );
  check((await ui(".nextComment").innerText()) === note, "Next run comment");
  await start();
  await finished();
  check(
    run.config.operator === note && run.config.device_name === "R1 · 10 kΩ",
    "Run labels lost in metadata",
  );
  await connect("Diode-like nonlinear");
  stage = "Step diode comparison";
  await fill(/Device/i, "D1 · Diode");
  await start();
  await finished();
  check(
    (await page.locator(".trace-table tbody tr").count()) >= 2,
    "Missing comparison trace",
  );
  stage = "Linked trace review";
  await inspectTraces(page, capture);
  await checkCompactSetup(page);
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
  await page.setViewportSize({ width: 800, height: 760 });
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
  await ready();
  await ui(".nextPreview").click();
  await ui(".planPane .planView canvas").waitFor();
  await page.mouse.move(2, 2);
  await capture("Plan-Split");
  const measured = await ui(".plotGrid canvas").evaluate(
    (canvas) => canvas.width,
  );
  imageWidth = 0;
  await ui("[data-tip='Save plot']").click();
  await ui('[aria-label="Save PNG"]').click();
  await until(() => imageWidth > 0, "measured plot export");
  check(imageWidth === measured, "Plan included in measured export");
  await start();
  await ui(".planPane").waitFor({ state: "detached" });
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
