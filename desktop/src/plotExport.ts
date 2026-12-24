import { vectorFigure, svgFigure } from "./plotVector";
import { pdfFigure } from "./plotPdf";
import type { Trace } from "./model";
import { legendLines, plotColor } from "./plotLegend";

export type PlotFormat = "png" | "svg" | "pdf";

const font = '550 12px "Inter Variable", sans-serif';
const failed = "Unable to render the chart image.";

// Export all measured views, including rows outside the scrolling viewport.
// The second canvas in each cell holds transient pointer feedback only.
export async function plotImage(
  grid: HTMLElement,
  series: Trace[],
  dark: boolean,
  format: PlotFormat = "png",
): Promise<Blob> {
  const charts = Array.from(
    grid.querySelectorAll<HTMLCanvasElement>(".plotArea canvas:first-of-type"),
  );
  if (
    !charts.length ||
    charts.some((c) => !c.width || !c.height || !c.clientWidth)
  )
    throw Error(failed);
  const width = Math.max(...charts.map((c) => c.width));
  const height = Math.max(...charts.map((c) => c.height));
  const columns =
    charts.length > 1 &&
    charts[1].getBoundingClientRect().left !==
      charts[0].getBoundingClientRect().left
      ? 2
      : 1;
  const ratio = charts[0].width / charts[0].clientWidth;
  const dest = document.createElement("canvas");
  const ctx = dest.getContext("2d");
  if (!ctx) throw Error(failed);
  const body = Math.ceil(charts.length / columns) * height;
  const logicalWidth = (columns * width) / ratio;
  ctx.font = font;
  const measure = (s: string) => ctx.measureText(s).width;
  const labels = series.map((t) => t.no + "   " + t.name);
  const desired = labels.reduce(
    (size, label) => Math.max(size, measure(label.slice(0, 128)) + 56),
    180,
  );
  const cells = Math.max(1, Math.floor(logicalWidth / Math.min(desired, 420)));
  const cell = logicalWidth / cells;
  const heights: number[] = [];
  const names = labels.map((label, i) => {
    const row = Math.floor(i / cells);
    const lines = legendLines(label, cell - 56, measure);
    heights[row] = Math.max(heights[row] ?? 0, lines.length * 16 + 9);
    return lines;
  });
  const rows: number[] = [];
  let y = body / ratio + 20;
  for (const size of heights) {
    rows.push(y);
    y += size;
  }
  function drawLabels(ctx: CanvasRenderingContext2D) {
    ctx.font = font;
    names.forEach((lines, i) => {
      const x = (i % cells) * cell + 17;
      const top = rows[Math.floor(i / cells)];
      ctx.fillStyle = plotColor(series[i], dark);
      ctx.fillRect(x, top - 5, 20, 3);
      ctx.fillStyle = dark ? "#edf4fa" : "#243947";
      lines.forEach((line, n) => ctx.fillText(line, x + 28, top + n * 16));
    });
  }
  if (format !== "png") {
    const layout = charts.map((canvas, i) => ({
      canvas,
      x: ((i % columns) * width) / ratio,
      y: (Math.floor(i / columns) * height) / ratio,
    }));
    const figure = vectorFigure(
      logicalWidth,
      series.length ? y - 6 : body / ratio,
      dark,
      layout,
      drawLabels,
    );
    const bodyText =
      format === "svg" ? svgFigure(figure) : pdfFigure(figure, ctx);
    const blob = new Blob([bodyText], {
      type: format === "svg" ? "image/svg+xml" : "application/pdf",
    });
    if (blob.size > 8 * 1024 * 1024)
      throw Error("Vector file too large. Show fewer traces or save a PNG.");
    return blob;
  }
  dest.width = columns * width;
  dest.height = series.length ? Math.ceil((y - 6) * ratio) : body;
  ctx.fillStyle = dark ? "#16232e" : "#ffffff";
  ctx.fillRect(0, 0, dest.width, dest.height);
  charts.forEach((canvas, i) =>
    ctx.drawImage(
      canvas,
      (i % columns) * width,
      Math.floor(i / columns) * height,
    ),
  );
  ctx.scale(ratio, ratio);
  drawLabels(ctx);
  return new Promise((resolve, reject) =>
    dest.toBlob((blob) => (blob ? resolve(blob) : reject(Error(failed)))),
  );
}
