// Only reached when the native host explicitly runs --ui-self-test.
// Exercise the same upload, import, rendering and atomic CSV path as a user.
import { invoke } from "@tauri-apps/api/core";
import { saveCsv, saveFile } from "./bridge";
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
  await invoke("scale_report", { importMs });
}
