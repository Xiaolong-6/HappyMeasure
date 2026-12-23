import {
  axis,
  bounds,
  difference,
  envelope,
  nearest,
  sampleAt,
  project,
  needsPointIndex,
  timingIssue,
  timeWindow,
  type CursorPins,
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
  selectedId?: string;
  highlightId?: string;
  emptyState?: { title: string; hint: string };
  cursors?: { active: boolean; pair?: CursorPins };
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

// Samples are immutable triples appended to the same array through a run.
// Reuse completed geometry on hover, selection and updates of other traces.
// The canvas owns the cache so closing a view releases its projected arrays.
type Layers = {
  key: string;
  data: Series;
  indices?: number[] | null;
  pixels?: string;
};
const projectionCache = new WeakMap<
  HTMLCanvasElement,
  WeakMap<PlotTrace["points"], Layers>
>();
function projection(
  canvas: HTMLCanvasElement,
  trace: PlotTrace,
  view: PlotView,
  lastN: number,
  index: boolean,
  held?: Extent["x"],
) {
  let cache = projectionCache.get(canvas);
  if (!cache) projectionCache.set(canvas, (cache = new WeakMap()));
  const { start, end } =
    view === "Time"
      ? timeWindow(trace.points, lastN, index, held)
      : { start: 0, end: trace.points.length };
  const key = [trace.mode, view, index, start, end].join("/");
  let layer = cache.get(trace.points);
  if (!layer || layer.key !== key) {
    layer = {
      key,
      data: project(trace, view, lastN, index, held, layer?.data),
    };
    cache.set(trace.points, layer);
  }
  return layer;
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
  const layers = matching.map((t) =>
    projection(canvas, t, view, lastN, index, zoom?.x),
  );
  const series = layers.map(({ data }, i) => ({ ...data, trace: matching[i] }));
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

  const pixelKey = [left, dx, extent.x.lo, width].join("/");
  const samples = new Map<Series, number[] | null>();
  for (const [j, s] of series.entries()) {
    const layer = layers[j];
    if (layer.pixels !== pixelKey) {
      layer.indices = s.x.length > width * 2 ? envelope(s, X) : null;
      layer.pixels = pixelKey;
    }
    samples.set(s, layer.indices ?? null);
  }
  function drawSeries(c: Context, s: Series, weight: number) {
    c.save();
    c.beginPath();
    c.rect(left, top, width, height);
    c.clip();
    c.lineWidth = weight;
    c.lineJoin = "round";
    c.lineCap = "round";
    const { x, y, trace } = s;
    const indices = samples.get(s);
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
        dot(
          c,
          px,
          py,
          (length < width / 10 ? 2.8 : 1.9) * (weight / 1.95),
          trace.color,
        );
    }

    c.restore();
  }
  for (const s of series) drawSeries(c, s, 1.95);
  if (!data) {
    const xx = left + width / 2,
      yy = top + height / 2;
    const title = series.length
      ? "No finite values in this view"
      : (options.emptyState?.title ?? "Ready to plot");
    const hint = series.length
      ? "Choose another view or acquire more points."
      : (options.emptyState?.hint ??
        "Start a measurement or import a CSV trace.");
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

  // Hit testing for selecting curves follows the displayed polyline, including
  // sparse segments. Measurements always snap to original samples below.
  function pickCurve(point: Point) {
    if (!inside(point)) return;
    let id: string | undefined;
    let best = 9 ** 2;
    for (const s of series) {
      const indices = samples.get(s);
      let prev: Point | undefined;
      for (let j = 0; j < (indices?.length ?? s.x.length); j++) {
        const i = indices ? indices[j] : j,
          x = X(s.x[i]),
          y = Y(s.y[i]);
        if (!Number.isFinite(x + y)) {
          prev = undefined;
          continue;
        }
        const vx = (prev?.x ?? x) - x,
          vy = (prev?.y ?? y) - y;
        const u = Math.max(
          0,
          Math.min(
            1,
            ((point.x - x) * vx + (point.y - y) * vy) /
              (vx * vx + vy * vy || 1),
          ),
        );
        const score = (x + u * vx - point.x) ** 2 + (y + u * vy - point.y) ** 2;
        if (score < best) {
          best = score;
          id = s.trace.id;
        }
        prev = { x, y };
      }
    }
    return id;
  }

  function pickSample(point: Point | null, linked?: number) {
    if (!data || (linked == null && (!point || !inside(point)))) return;
    const target = linked ?? extent.x.lo + (point!.x - left) * dx;
    let selected: { s: Series; i: number } | undefined;
    let distance = Infinity;
    const lock = options.cursors?.pair?.id;
    for (const s of series) {
      if (lock && lock !== s.trace.id) continue;
      const hit = sampleAt(
        s,
        extent,
        target,
        point ? extent.y.lo + (bottom - point.y) * dy : undefined,
        dx,
        dy,
      );
      if (hit && hit.distance < distance) {
        distance = hit.distance;
        selected = { s, i: hit.i };
      }
    }
    return selected;
  }

  function drawPins(pair: CursorPins) {
    const s = series.find((t) => t.trace.id === pair.id);
    if (!s) return;
    const colors = dark ? ["#53e1c4", "#ffb776"] : ["#007871", "#af520f"];
    const placed: Point[] = [];
    o.save();
    o.font = "650 11px " + ui;
    o.textAlign = "center";
    for (const [j, n] of [pair.a, pair.b].entries()) {
      if (n === undefined) continue;
      const i = n - s.start,
        x = X(s.x[i]),
        y = Y(s.y[i]);
      if (!inside({ x, y })) continue;
      const color = colors[j];
      const labelX = Math.max(left + 10, Math.min(right - 10, x));
      const other = placed.find((p) => Math.abs(labelX - p.x) < 22);
      const lower = other
        ? other.y === top + 12
        : y - top < 30 || (zoom && right - labelX < 132);
      const labelY = lower ? bottom - 12 : top + 12;
      placed.push({ x: labelX, y: labelY });
      o.lineWidth = 1.2;
      o.setLineDash([5, 3]);
      line(o, x, top, x, bottom, color);
      o.setLineDash([]);
      dot(o, x, y, 5, color, ink.bg);
      o.fillStyle = color;
      o.beginPath();
      o.roundRect(labelX - 9, labelY - 9, 18, 18, 4);
      o.fill();
      o.fillStyle = ink.bg;
      o.fillText(j ? "B" : "A", labelX, labelY);
    }
    o.restore();
  }

  function cursor(point: Point | null, linked?: number) {
    o.clearRect(0, 0, w, h);
    const pair = options.cursors?.pair;
    // Keep persistent emphasis on the overlay only, so PNG exports always
    // show every trace at normal opacity regardless of hover or selection.
    const active = series.find(
      (s) =>
        s.trace.id === (options.highlightId ?? pair?.id ?? options.selectedId),
    );
    if (active && series.length > 1) {
      if (options.highlightId) {
        o.save();
        o.fillStyle = ink.bg;
        o.globalAlpha = 0.5;
        o.fillRect(left, top, width, height);
        o.restore();
      }
      drawSeries(o, active, 2.7);
    }
    if (pair) drawPins(pair);
    const selected = pickSample(point, linked);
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
    if (options.cursors?.active) {
      dot(o, posX, posY, 4.7, s.trace.color, ink.bg);
      o.restore();
      return s.monotone ? source : undefined;
    }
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
  return { cursor, zoomAt, inside, pickCurve, pickSample };
}
