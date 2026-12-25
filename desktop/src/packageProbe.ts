// Only reached when the native host explicitly runs --ui-self-test.
// Exercise the same upload, import, rendering and atomic CSV path as a user.
import { invoke } from "@tauri-apps/api/core";
import {
  call,
  type Imported,
  saveCsv,
  saveExperiment,
  saveFile,
} from "./bridge";
import { inspectExperiment, type Layout } from "./experimentFile";
import { Samples } from "./samples";
import { loadTraces, upload } from "./transfers";
import { plotImage } from "./plotExport";
import type { Trace } from "./model";

const rows = 1_000_000;
function current(i: number) {
  return Math.abs(i) === 200000 ? Math.sign(i) * 0.00007 : i / 1e10;
}

export function fixture() {
  const parts: BlobPart[] = ["Elapsed_s,Voltage_V,Current_A\n"];
  for (let base = 0; base < rows; base += 10000) {
    const block: string[] = [];
    for (let k = base; k < base + 10000; k++) {
      const i = k - rows / 2;
      block.push([k / 1000, i / 1e6, current(i)].join(",") + "\n");
    }
    parts.push(block.join(""));
  }
  return new File(parts, "synthetic.csv", { type: "text/csv" });
}

export async function inspectImport(trace: Trace, started: number) {
  // TracePlot paints on the next animation frame. Wait for the following one.
  await new Promise<void>((done) =>
    requestAnimationFrame(() => requestAnimationFrame(() => done())),
  );
  const importMs = Math.round(performance.now() - started);
  const canvas = document.querySelector<HTMLCanvasElement>(".plotArea canvas");
  if (
    !canvas?.getAttribute("aria-label")?.includes(rows + " points") ||
    !canvas.width ||
    trace.points.length !== rows
  )
    throw Error("Incomplete large trace display.");
  // Check real WebView2 layout at the current monitor DPI before export.
  // Never infer a native DPI pass from browser emulation.
  const ratio = window.devicePixelRatio;
  if (
    Math.abs(canvas.width - canvas.clientWidth * ratio) > 1 ||
    Math.abs(canvas.height - canvas.clientHeight * ratio) > 1
  )
    throw Error("Incorrect canvas pixel density.");
  for (const selector of [
    "footer .start",
    "footer .pause",
    "footer .stop",
    "header .output",
  ]) {
    const element = document.querySelector(selector);
    const rect = element?.getBoundingClientRect();
    if (
      !element ||
      !rect ||
      rect.width <= 0 ||
      rect.height <= 0 ||
      rect.left < -1 ||
      rect.top < -1 ||
      rect.right > innerWidth + 1 ||
      rect.bottom > innerHeight + 1
    )
      throw Error("Unavailable control at current display scale: " + selector);
  }
  const { source, measured, elapsed } = trace.points;
  for (let k = 0; k < rows; k++) {
    const i = k - rows / 2;
    if (
      source[k] !== i / 1e6 ||
      measured[k] !== current(i) ||
      elapsed[k] !== k / 1000
    )
      throw Error("Changed sample in large trace.");
  }
  if (!(await saveCsv("HappyMeasure-scale.csv", [trace.id])))
    throw Error("Missing large trace export.");
  const grid = canvas.closest<HTMLElement>(".plotGrid");
  if (!grid) throw Error("Missing measured plot.");
  for (const format of ["svg", "pdf"] as const) {
    const data = await plotImage(grid, [trace], false, format);
    if (!(await saveFile("HappyMeasure-scale." + format, data)))
      throw Error("Missing " + format + " export.");
  }
  await inspectWorkspace(importMs);
}

// Read back a separate, small native file. Exercise the exact UTF-8 bytes
// and checksum through both the Tauri save dialog adapter and the sidecar.
async function inspectWorkspace(importMs: number) {
  const csv =
    "Elapsed_s,Voltage_V,Current_A\n0,0,0\n0.1,-0.5,1.2345678901234567e-6\n";
  const {
    runs: [original],
  } = await call<Imported>("import", { csv });
  const layout: Layout = {
    traces: [
      { name: "Synthetic Ω", count: 2, color: "#007d78", visible: true },
    ],
    selected: 0,
    reference: -1,
    views: ["Linear"],
    markers: false,
    plot: true,
    setup: true,
    lastN: 0,
    draft: null,
  };
  const name = "HappyMeasure-scale.hmwork";
  if (!(await saveExperiment(name, [original.runId], layout)))
    throw Error("Missing experiment workspace export.");
  const text = await invoke<string>("scale_report", {
    importMs,
    webScale: window.devicePixelRatio,
    cssWidth: window.innerWidth,
    cssHeight: window.innerHeight,
  });
  const { file, layout: saved } = await inspectExperiment(
    new File([text], name),
  );
  const { runs } = await upload(file, () => {}, saved);
  if (
    saved.traces[0].name !== layout.traces[0].name ||
    runs.length !== 1 ||
    runs[0].runId === original.runId ||
    !runs[0].configIssue
  )
    throw Error("Changed workspace metadata.");
  const points = new Samples();
  await loadTraces(
    runs,
    () => points,
    () => {},
  );
  if (
    points.length !== 2 ||
    points.source[1] !== -0.5 ||
    points.measured[1] !== 1.2345678901234567e-6 ||
    points.elapsed[1] !== 0.1
  )
    throw Error("Changed workspace readings.");
  for (const { runId } of [original, ...runs]) await call("remove", { runId });
}
