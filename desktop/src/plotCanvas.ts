import {
  axis,
  bounds,
  difference,
  envelope,
  nearest,
  project,
  needsPointIndex,
  timingIssue,
  valueText,
} from "./plotMath";
import type { PlotView, PlotTrace, Extent, Series } from "./plotMath";

export interface ChartOptions {
  traces: PlotTrace[];
  view: PlotView;
  dark: boolean;
  markers: boolean;
  lastN: number;
  sourceMode?: PlotTrace["mode"];
}

const light = {
  bg: "#ffffff",
  fg: "#243947",
  muted: "#536879",
  grid: "#e6ecef",
  zero: "#acc0cc",
  border: "#cfdbe1",
  cross: "#708795",
  hint: "#f5f8fa",
};
const night = {
  bg: "#16232e",
  fg: "#edf4fa",
  muted: "#b0c1ce",
  grid: "#2a3a47",
  zero: "#536978",
  border: "#3f5260",
  cross: "#afc8d6",
  hint: "#1b2c39",
};
const ui = '"Inter Variable", Inter, system-ui, sans-serif';
const mono = '"JetBrains Mono Variable", Consolas, monospace';
type Context = CanvasRenderingContext2D;
type Point = { x: number; y: number };

function prepare(canvas: HTMLCanvasElement) {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth,
    h = canvas.clientHeight;
  const width = Math.round(w * dpr),
    height = Math.round(h * dpr);
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const ctx = canvas.getContext("2d")!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  ctx.textBaseline = "middle";
  return { ctx, w, h, dpr };
}

function dot(
  c: Context,
  x: number,
  y: number,
  r: number,
  color: string,
  edge?: string,
) {
  c.beginPath();
  c.arc(x, y, r, 0, 2 * Math.PI);
  c.fillStyle = color;
  c.fill();
  if (edge) {
    c.strokeStyle = edge;
    c.lineWidth = 1.6;
    c.stroke();
  }
}

function line(
  c: Context,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  color: string,
) {
  c.strokeStyle = color;
  c.beginPath();
  c.moveTo(x1, y1);
  c.lineTo(x2, y2);
  c.stroke();
}

function quantities(view: PlotView, mode: PlotTrace["mode"], index: boolean) {
  const v = ["Voltage", "V"],
    a = ["Current", "A"];
  const [source, measurement] = mode === "VOLT" ? [v, a] : [a, v];
  const [xLabel, xUnit] =
    view === "Time"
      ? index
        ? ["Point index", ""]
        : ["Elapsed time", "s"]
      : source;
  const [yLabel, yUnit] =
    view === "V/I"
      ? ["Resistance", "Ω"]
      : view === "dV/dI"
        ? ["Differential resistance", "Ω"]
        : view === "Log"
          ? ["|" + measurement[0] + "|", measurement[1]]
          : measurement;
  return { xLabel, xUnit, yLabel, yUnit };
}

export function paint(
  canvas: HTMLCanvasElement,
  overlay: HTMLCanvasElement,
  options: ChartOptions,
  zoom: Extent | null,
) {
  const { ctx: c, w, h, dpr } = prepare(canvas);
  const { ctx: o } = prepare(overlay);
  const { traces, view, dark, markers, lastN } = options;
  const ink = dark ? night : light;
  c.fillStyle = ink.bg;
  c.fillRect(0, 0, w, h);
  if (w < 120 || h < 60) return;
  const mode = options.sourceMode ?? traces[0]?.mode ?? "VOLT";
  const matching = traces.filter((t) => t.mode === mode && t.points.length);
  const index = view === "Time" && needsPointIndex(matching, mode);
  const reason =
    index && matching.map((t) => timingIssue(t.points)).find(Boolean);
  const series = matching.map((t) => project(t, view, lastN, index));
  const { xLabel, xUnit, yLabel, yUnit } = quantities(view, mode, index);
  const log = view === "Log";
  const data = bounds(series, view);
  const extent = zoom ??
    data ?? { x: { lo: 0, hi: 1 }, y: { lo: log ? -6 : 0, hi: log ? -1 : 1 } };
  const compact = w < 390 || h < 210;
  const font = compact ? 10 : 11.5;
  c.font = "450 " + font + "px " + ui;
  const yAxis = axis(
    extent.y,
    yUnit,
    Math.max(2, Math.floor((h - 56) / (compact ? 29 : 44))),
    log,
  );
  const labelWidth = Math.max(
    0,
    ...yAxis.ticks.map((t) => c.measureText(t.label).width),
  );
  const left = Math.round(Math.min(w * 0.38, labelWidth + (compact ? 35 : 48)));
  const right = w - (compact ? 16 : 26),
    top = compact ? 11 : 17,
    bottom = h - (compact ? 38 : 54);
  const width = right - left,
    height = bottom - top;
  const xAxis = axis(
    extent.x,
    xUnit,
    Math.max(2, Math.floor(width / (compact ? 58 : 82))),
    false,
    index,
  );
  const dx = (extent.x.hi - extent.x.lo) / width;
  const dy = (extent.y.hi - extent.y.lo) / height;
  const X = (x: number) => left + (x - extent.x.lo) / dx;
  const Y = (y: number) => bottom - (y - extent.y.lo) / dy;
  const inside = ({ x, y }: Point) =>
    x >= left && x <= right && y >= top && y <= bottom;
  const snap = (n: number) => (Math.floor(n * dpr) + 0.5) / dpr;
  c.lineWidth = 1 / dpr;
  c.fillStyle = ink.muted;
  c.textAlign = "center";
  let prev = -Infinity;
  for (const { value, label } of xAxis.ticks) {
    const x = snap(X(value));
    line(c, x, top, x, bottom, value === 0 ? ink.zero : ink.grid);
    const size = c.measureText(label).width;
    const center = Math.min(x, w - size / 2 - 2);
    if (center - size / 2 > prev + 4) {
      c.fillText(label, center, bottom + (compact ? 11 : 15));
      prev = center + size / 2;
    }
  }
  c.textAlign = "right";
  for (const { value, label } of yAxis.ticks) {
    const y = snap(Y(value));
    line(c, left, y, right, y, !log && value === 0 ? ink.zero : ink.grid);
    c.fillText(label, left - (compact ? 7 : 11), y, Math.max(1, left - 20));
  }
  c.strokeStyle = ink.border;
  c.strokeRect(snap(left), snap(top), width, height);
  c.fillStyle = ink.fg;
  c.font = "550 " + (font + 1) + "px " + ui;
  c.textAlign = "center";
  c.fillText(
    index
      ? "Point index · " + (reason || "Timing unavailable").toLowerCase()
      : xLabel + (xAxis.unit ? " (" + xAxis.unit + ")" : ""),
    left + width / 2,
    h - (compact ? 10 : 15),
    width,
  );
  c.save();
  c.translate(compact ? 11 : 19, top + height / 2);
  c.rotate(-Math.PI / 2);
  if (height > 74)
    c.fillText(yLabel + " (" + yAxis.unit + ")", 0, 0, height + 10);
  else c.fillText(yAxis.unit, 0, 0);
  c.restore();

  c.save();
  c.beginPath();
  c.rect(left, top, width, height);
  c.clip();
  c.lineWidth = 1.95;
  c.lineJoin = "round";
  c.lineCap = "round";
  for (const s of series) {
    const { x, y, trace } = s;
    const indices = x.length > width * 2 ? envelope(s, X) : null;
    const length = indices?.length ?? x.length;
    c.beginPath();
    c.strokeStyle = trace.color;
    let connected = false;
    for (let j = 0; j < length; j++) {
      const i = indices ? indices[j] : j;
      const px = X(x[i]),
        py = Y(y[i]);
      if (!Number.isFinite(px + py)) {
        connected = false;
        continue;
      }
      if (connected) c.lineTo(px, py);
      else c.moveTo(px, py);
      connected = true;
    }
    c.stroke();
    const dots = markers && length <= width / 3;
    for (let j = 0; j < length; j++) {
      const i = indices ? indices[j] : j;
      // Even with markers disabled, draw isolated samples between singularities.
      if (!dots && (Number.isFinite(y[i - 1]) || Number.isFinite(y[i + 1])))
        continue;
      const px = X(x[i]),
        py = Y(y[i]);
      if (inside({ x: px, y: py }))
        dot(c, px, py, length < width / 10 ? 2.8 : 1.9, trace.color);
    }
  }
  c.restore();
  if (!data) {
    const xx = left + width / 2,
      yy = top + height / 2;
    const title = series.length
      ? "No finite values in this view"
      : "Ready to plot";
    const hint = series.length
      ? "Choose another view or acquire more points."
      : "Start a measurement or import a CSV trace.";
    const tall = height > 100 && width > 250;
    const box = Math.min(width - 8, tall ? 306 : 210);
    const hh = tall ? 72 : 30;
    c.fillStyle = ink.bg;
    c.fillRect(xx - box / 2, yy - hh / 2, box, hh);
    c.fillStyle = ink.fg;
    c.font = "600 14px " + ui;
    c.fillText(title, xx, yy - (tall ? 11 : 0), box - 6);
    if (tall) {
      c.font = "450 12px " + ui;
      c.fillStyle = ink.muted;
      c.fillText(hint, xx, yy + 12, box - 6);
    }
  }
  if (traces.some((t) => t.mode !== mode)) {
    c.fillStyle = ink.hint;
    c.fillRect(left + 6, top + 6, Math.min(width - 12, 182), 23);
    c.textAlign = "left";
    c.fillStyle = ink.fg;
    c.font = "500 11px " + ui;
    c.fillText(
      (mode === "VOLT" ? "Voltage" : "Current") + " source traces only",
      left + 12,
      top + 18,
      width - 24,
    );
  }

  function cursor(point: Point | null, linked?: number) {
    o.clearRect(0, 0, w, h);
    if (!data || (linked == null && (!point || !inside(point)))) return;
    const target = linked ?? extent.x.lo + (point!.x - left) * dx;
    let selected: { s: Series; i: number } | undefined;
    let distance = Infinity;
    for (const s of series) {
      const { x, y, monotone } = s;
      const first = monotone ? nearest(x, target) : 0;
      const end = monotone ? first + 1 : x.length;
      for (let i = first; i < end; i++) {
        const px = X(x[i]),
          py = Y(y[i]);
        if (!inside({ x: px, y: py })) continue;
        const score =
          Math.abs(target - x[i]) / dx +
          (point && !monotone ? Math.abs(point.y - py) : 0);
        if (score < distance) {
          distance = score;
          selected = { s, i };
        }
      }
    }
    if (!selected) return;
    const { s, i } = selected;
    const source = s.x[i];
    const equal = (a: number, b: number) =>
      Math.abs(a - b) <= 1e-12 * Math.max(Math.abs(a), Math.abs(b));
    if (linked != null && (!s.monotone || !equal(source, linked))) return;
    const posX = X(source),
      posY = Y(s.y[i]);
    o.save();
    o.lineWidth = 1;
    o.setLineDash([4, 4]);
    line(o, posX, top, posX, bottom, ink.cross);
    if (point) line(o, left, posY, right, posY, ink.cross);
    o.setLineDash([]);
    const hits: { no: string; name: string; color: string; value: number }[] =
      [];
    for (const t of series) {
      if (s !== t && !(s.monotone && t.monotone)) continue;
      const k = s === t ? i : nearest(t.x, source);
      if (!equal(t.x[k], source) || !Number.isFinite(t.y[k])) continue;
      const py = Y(t.y[k]);
      if (py >= top && py <= bottom)
        dot(o, posX, py, 4.7, t.trace.color, ink.bg);
      const no = t.trace.no ?? t.trace.id;
      hits.push({
        no,
        name: no + " · " + t.trace.name,
        color: t.trace.color,
        value: log ? 10 ** t.y[k] : t.y[k],
      });
    }
    const delta =
      series.length === 2 && view === "Linear" ? difference(hits) : null;
    if (delta) hits.push({ no: "", color: "", ...delta });
    const rows = Math.min(hits.length, Math.floor((height - 54) / 22), 6);
    if (rows > 0 && width >= 205) {
      const bw = Math.min(244, width - 16);
      const bx = posX > (right + left) / 2 ? left + 8 : right - bw - 8;
      const by = top + 8;
      o.beginPath();
      o.roundRect(bx, by, bw, 36 + rows * 22, 7);
      o.fillStyle = ink.bg;
      o.shadowColor = "#12293926";
      o.shadowBlur = 10;
      o.shadowOffsetY = 3;
      o.fill();
      o.shadowColor = "transparent";
      o.strokeStyle = ink.border;
      o.font = "600 12px " + ui;
      o.lineWidth = 1;
      o.stroke();
      o.textAlign = "left";
      o.fillStyle = ink.fg;
      o.fillText(
        xLabel + "   " + (index ? String(source) : valueText(source, xUnit)),
        bx + 12,
        by + 17,
        bw - 78,
      );
      o.textAlign = "right";
      o.fillStyle = ink.muted;
      o.font = "500 11px " + mono;
      o.fillText("#" + (s.start + i + 1), bx + bw - 11, by + 17, 60);
      for (let n = 0; n < rows; n++) {
        const { name, color, value } = hits[n];
        const y = by + 39 + n * 22;
        if (color) dot(o, bx + 15, y, 3.8, color);
        else line(o, bx + 10, y - 11, bx + bw - 10, y - 11, ink.grid);
        o.textAlign = "left";
        o.font = "500 11.5px " + ui;
        o.fillStyle = ink.muted;
        let label = color ? name.slice(0, 30) : name;
        while (
          color &&
          label.length > 1 &&
          o.measureText(label).width > bw - 146
        )
          label = label.slice(0, -1);
        o.fillText(
          label + (label === name ? "" : "…"),
          bx + (color ? 25 : 12),
          y,
          bw - (color ? 146 : 134),
        );
        o.textAlign = "right";
        o.font = "550 12px " + mono;
        o.fillStyle = ink.fg;
        o.fillText(valueText(value, yUnit), bx + bw - 11, y, 110);
      }
    }
    o.restore();
    return s.monotone ? source : undefined;
  }

  function zoomAt(
    point: Point,
    factor: number,
    shift: Point = { x: 0, y: 0 },
  ): Extent | null {
    if (!data || !inside(point)) return null;
    const ax = (point.x - left) * dx,
      ay = (bottom - point.y) * dy;
    const loX = extent.x.lo + ax * (1 - factor) - shift.x * dx;
    const loY = extent.y.lo + ay * (1 - factor) + shift.y * dy;
    const hiX = loX + width * dx * factor,
      hiY = loY + height * dy * factor;
    if (hiX <= loX || hiY <= loY || !Number.isFinite(hiX + hiY + loX + loY))
      return null;
    return { x: { lo: loX, hi: hiX }, y: { lo: loY, hi: hiY } };
  }
  return { cursor, zoomAt, inside };
}
