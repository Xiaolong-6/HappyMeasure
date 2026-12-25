import {
  initialComparison,
  probeRows,
  sameSource,
  sweepTurn,
  type SweepFilter,
  type Rulers,
} from "./plotTools.ts";
import {
  light,
  night,
  ui,
  mono,
  prepare,
  dot,
  line,
  type Point,
  type Context,
} from "./canvas.ts";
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
  type Extent,
  type PlotTrace,
  type PlotView,
  type Series,
  valueText,
} from "./plotMath.ts";

// Link the original sample, not just the abscissa. A reversing sweep
// can pass through the same voltage several times on distinct branches.
export interface CursorAnchor {
  id: string;
  index: number;
  x: number;
}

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

// Exporters replay only the last committed base layer and held viewport.
export const plotSnapshots = new WeakMap<
  HTMLCanvasElement,
  { options: ChartOptions; zoom: Extent | null }
>();

export function paint(
  canvas: HTMLCanvasElement,
  overlay: HTMLCanvasElement,
  options: ChartOptions,
  zoom: Extent | null,
  projectionOwner = canvas,
  headerToolsWidth = 0,
) {
  plotSnapshots.set(canvas, { options, zoom });
  const { ctx: c, w, h, dpr } = prepare(canvas);
  const { ctx: o } = prepare(overlay);
  const { traces, view, dark, markers, lastN } = options;
  const ink = dark ? night : light;
  if (w < 120 || h < 96) {
    c.fillStyle = ink.bg;
    c.fillRect(0, 0, w, h);
    return;
  }
  const mode = options.sourceMode ?? traces[0]?.mode ?? "VOLT";
  const matching = traces.filter((t) => t.mode === mode && t.points.length);
  const index = view === "Time" && needsPointIndex(matching, mode);
  const reason =
    index && matching.map((t) => timingIssue(t.points)).find(Boolean);
  const layers = matching.map((t) =>
    projection(projectionOwner, t, view, lastN, index, zoom?.x),
  );
  const series = layers.map(({ data }, i) => ({ ...data, trace: matching[i] }));
  const { xLabel, xUnit, yLabel, yUnit } = quantities(view, mode, index);
  const log = view === "Log";
  const data = bounds(series, view);
  const extent = zoom ??
    data ?? { x: { lo: 0, hi: 1 }, y: { lo: log ? -6 : 0, hi: log ? -1 : 1 } };
  const compact = w < 390 || h < 210;
  const font = compact ? 11 : 12;
  const tickFont = "490 " + font + "px ";
  c.font = tickFont + (log ? ui : mono);
  const yAxis = axis(
    extent.y,
    yUnit,
    Math.max(2, Math.floor((h - (compact ? 70 : 84)) / (compact ? 26 : 38))),
    log,
  );
  const labelWidth = Math.max(
    0,
    ...yAxis.ticks.map((t) => c.measureText(t.label).width),
  );
  const left = Math.ceil(Math.min(w * 0.42, labelWidth + (compact ? 19 : 25)));
  const right = w - (compact ? 15 : 23),
    top = compact ? 30 : 35,
    bottom = h - (compact ? 40 : 49);
  const width = right - left,
    height = bottom - top;
  // Measure actual labels, including long point numbers and tiny changes on
  // a large DC offset. Coarsen the entire ruler instead of skipping alternate
  // labels (which could leave an unlabeled zero or an irregular grid).
  c.font = tickFont + mono;
  let divisions = Math.max(3, Math.floor(width / (compact ? 48 : 68)));
  let xAxis = axis(extent.x, xUnit, divisions, false, index);
  while (divisions > 2 && xAxis.ticks.length > 2) {
    const widest = Math.max(
      ...xAxis.ticks.map((t) => c.measureText(t.label).width),
    );
    const interval =
      ((xAxis.ticks[1].value - xAxis.ticks[0].value) * width) /
      (extent.x.hi - extent.x.lo);
    if (interval >= widest + Math.max(12, widest / 2 - (w - right) + 10)) break;
    const coarser = axis(extent.x, xUnit, --divisions, false, index);
    if (coarser.ticks.length < 2) break;
    xAxis = coarser;
  }
  const dx = (extent.x.hi - extent.x.lo) / width;
  const dy = (extent.y.hi - extent.y.lo) / height;
  const X = (x: number) => left + (x - extent.x.lo) / dx;
  const Y = (y: number) => bottom - (y - extent.y.lo) / dy;
  const inside = ({ x, y }: Point) =>
    x >= left && x <= right && y >= top && y <= bottom;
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

  // Compose traces on a transparent surface before putting the axes and
  // background underneath. The same opaque result is used for PNG export.
  for (const [layer, s] of series.entries()) drawSeries(c, s, 1.7, layer);
  c.save();
  c.globalCompositeOperation = "destination-over";
  const snap = (n: number) => (Math.floor(n * dpr) + 0.5) / dpr;
  // Small graduations stay on the ruler only. Never imply fractional
  // sample indices, or use linear subdivisions for logarithmic quantities.
  function graduations(ticks: typeof xAxis.ticks, horizontal: boolean) {
    if (ticks.length < 2) return;
    const step = ticks[1].value - ticks[0].value;
    const gap = step / (horizontal ? dx : dy);
    const count =
      gap >= 84 && (!horizontal || !index || step % 5 === 0) ? 5 : 2;
    if (gap / count < 14 || (horizontal && index && step % count)) return;
    for (let i = -1; i < ticks.length; ++i) {
      for (let n = 1; n < count; ++n) {
        const v = ticks[0].value + (i + n / count) * step;
        if (horizontal) {
          const x = snap(X(v));
          if (x > left && x < right && (!index || v >= 1))
            line(c, x, bottom, x, bottom + 2, ink.axis);
        } else {
          const y = snap(Y(v));
          if (y > top && y < bottom) line(c, left - 2, y, left, y, ink.axis);
        }
      }
    }
  }
  // Keep the frame crisp at fractional scaling. A zero crossing is distinct
  // from the grid and gets a matching tick, including on a current source.
  c.lineWidth = 1 / dpr;
  graduations(xAxis.ticks, true);
  if (!log) graduations(yAxis.ticks, false);
  c.fillStyle = ink.muted;
  c.font = tickFont + mono;
  c.textAlign = "center";
  let prev = -Infinity;
  for (const { value, label } of xAxis.ticks) {
    const x = snap(X(value));
    line(c, x, top, x, bottom, value === 0 ? ink.zero : ink.grid);
    line(c, x, bottom, x, bottom + 4, ink.axis);
    const size = c.measureText(label).width;
    const center = Math.max(size / 2 + 2, Math.min(x, w - size / 2 - 2));
    if (center - size / 2 > prev + 4) {
      c.fillStyle = value === 0 ? ink.fg : ink.muted;
      c.fillText(label, center, bottom + (compact ? 12 : 14));
      prev = center + size / 2;
    }
  }
  c.textAlign = "right";
  if (log) c.font = tickFont + ui;
  // Mark factors of two and five on a decade scale. Skip unlabeled ticks
  // entirely when zoomed into fractional decades or several decades per tick.
  if (
    log &&
    yAxis.ticks.length >= 2 &&
    yAxis.ticks[1].value - yAxis.ticks[0].value === 1 &&
    dy <= 1 / 28
  ) {
    // Include the partial decade before the first labeled tick.
    for (let i = -1; i < yAxis.ticks.length; i++) {
      const decade = yAxis.ticks[0].value + i;
      for (const step of [Math.log10(2), Math.log10(5)]) {
        const y = snap(Y(decade + step));
        if (y > top && y < bottom) line(c, left - 3, y, left, y, ink.axis);
      }
    }
  }
  for (const { value, label } of yAxis.ticks) {
    const y = snap(Y(value));
    line(c, left, y, right, y, !log && value === 0 ? ink.zero : ink.grid);
    line(c, left - 4, y, left, y, ink.axis);
    c.fillStyle = !log && value === 0 ? ink.fg : ink.muted;
    c.fillText(label, left - (compact ? 8 : 10), y, Math.max(1, left - 12));
  }
  line(c, snap(left), top, snap(left), snap(bottom), ink.axis);
  line(c, left, snap(bottom), right, snap(bottom), ink.axis);
  c.fillStyle = ink.fg;
  c.font = "560 " + (font + 1) + "px " + ui;
  c.textAlign = "center";
  const xTitle = index
    ? "Point index · " + (reason || "Timing unavailable").toLowerCase()
    : xLabel + (xAxis.unit ? " (" + xAxis.unit + ")" : "");
  c.fillText(xTitle, left + width / 2, h - (compact ? 10 : 14), width);
  // Keep the quantity and engineering unit horizontal, even in a short
  // multi-view pane. No labels or zoom controls cover sample geometry.
  c.textAlign = "left";
  const inset = compact ? 10 : 15;
  const headingWidth = Math.max(40, w - 2 * inset - headerToolsWidth);
  const mixed = traces.some((t) => t.mode !== mode);
  const title = view === "dV/dI" && headingWidth < 285 ? "dV/dI" : yLabel;
  const sourceNote = mixed
    ? " · " + (mode === "VOLT" ? "V" : "I") + " source only"
    : "";
  c.font = "610 " + (font + 1) + "px " + ui;
  const axisTitle =
    title + " (" + yAxis.unit + ")" + (log ? " · log" : "") + sourceNote;
  const titleY = compact ? 14 : 16;
  c.fillText(axisTitle, inset, titleY, headingWidth);
  if (view === "Time" && layers.some((layer) => layer.indices?.length)) {
    const room = headingWidth - c.measureText(axisTitle).width - 20;
    c.font = "500 " + font + "px " + ui;
    const note = "Min/max per pixel";
    if (room >= c.measureText(note).width) {
      const x = inset + headingWidth - room - 10;
      c.fillStyle = ink.muted;
      line(c, x, titleY - 5, x, titleY + 5, ink.border);
      c.fillText(note, x + 10, titleY);
    }
  }
  c.fillStyle = ink.bg;
  c.fillRect(0, 0, w, h);
  c.restore();
  c.textAlign = "center";

  function drawSeries(c: Context, s: Series, weight: number, layer = 0) {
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
    let accent = layer > 0;
    for (let j = 0; j < length; j++) {
      const i = indices ? indices[j] : j;
      const px = X(x[i]),
        py = Y(y[i]);
      if (!Number.isFinite(px + py)) {
        connected = false;
        continue;
      }
      // Deep zoom can project endpoints far beyond the clipping rectangle.
      // Avoid tessellating millions of invisible dashes.
      if (accent && (Math.abs(px) > w * 8 || Math.abs(py) > h * 8))
        accent = false;
      if (connected && !(view === "Time" && trace.pauseEnds?.has(s.start + i)))
        c.lineTo(px, py);
      else c.moveTo(px, py);
      connected = true;
    }
    if (view === "Time" && indices) {
      // The envelope already contains the first, last, lowest and highest
      // sample in each column, in time order. Give the connecting segments
      // less weight than those observations. No smoothing or invented means.
      c.globalAlpha = dark ? 0.3 : 0.26;
      c.lineWidth = weight * 0.56;
      c.stroke();
      c.fillStyle = trace.color;
      c.globalAlpha = 0.92;
      const radius = weight * 0.48;
      for (const i of indices) {
        const px = X(x[i]),
          py = Y(y[i]);
        if (inside({ x: px, y: py })) {
          c.fillRect(px - radius, py - radius, radius * 2, radius * 2);
        }
      }
      c.restore();
      return;
    }
    if (accent) {
      // Only already-painted pixels receive the accent. Then draw the
      // complete, continuous path behind them. A coincident pair therefore
      // shows both colours without suggesting gaps on either side of it.
      c.globalCompositeOperation = "source-atop";
      const pitch = series.length === 2 ? 14 : 10;
      c.setLineDash([pitch - 2, pitch * (series.length - 1) + 2]);
      c.lineDashOffset = (layer - 1) * pitch;
      c.stroke();
      c.setLineDash([]);
    }
    if (layer) c.globalCompositeOperation = "destination-over";
    c.stroke();
    const dots = markers && length <= width / 3;
    for (let j = 0; j < length; j++) {
      const i = indices ? indices[j] : j;
      // Even with markers disabled, draw isolated samples between singularities.
      const endPoint =
        view === "Time" &&
        (trace.pauseEnds?.has(s.start + i) ||
          trace.pauseEnds?.has(s.start + i + 1));
      if (
        !dots &&
        !endPoint &&
        (Number.isFinite(y[i - 1]) || Number.isFinite(y[i + 1]))
      )
        continue;
      const px = X(x[i]),
        py = Y(y[i]);
      if (inside({ x: px, y: py }))
        dot(
          c,
          px,
          py,
          (length < width / 10 ? 2.6 : 1.8) * (weight / 1.7),
          trace.color,
        );
    }

    c.restore();
  }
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
        if (view === "Time" && s.trace.pauseEnds?.has(s.start + i))
          prev = undefined;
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
        if (
          score < best ||
          (score === best && options.selectedId === s.trace.id)
        ) {
          best = score;
          id = s.trace.id;
        }
        prev = { x, y };
      }
    }
    return id;
  }

  function pickSample(point: Point | null, linked?: CursorAnchor) {
    if (!data) return;
    if (linked) {
      const s = series.find((t) => t.trace.id === linked.id);
      if (!s) return;
      const i = linked.index - s.start;
      if (s.x[i] === linked.x && inside({ x: X(s.x[i]), y: Y(s.y[i]) }))
        return { s, i };
      // A ratio or derivative may be undefined at precisely this sample.
      return;
    }
    if (!point || !inside(point)) return;
    const target = extent.x.lo + (point.x - left) * dx;
    let selected: { s: Series; i: number } | undefined;
    let distance = Infinity;
    const lock = options.cursors?.pair?.id;
    for (const s of series) {
      const hit = sampleAt(
        s,
        extent,
        target,
        extent.y.lo + (bottom - point.y) * dy,
        dx,
        dy,
      );
      // Keep the pair on one trace for clicks in whitespace. Hitting a
      // sample on another trace explicitly starts a new pair there.
      if (!hit || (lock && lock !== s.trace.id && hit.distance > 9 ** 2))
        continue;
      if (
        hit.distance < distance ||
        (hit.distance === distance &&
          (lock ?? options.selectedId) === s.trace.id)
      ) {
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
    o.font = "690 11.5px " + ui;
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
      const lower = other ? other.y === top + 12 : y - top < 30;
      const labelY = lower ? bottom - 12 : top + 12;
      placed.push({ x: labelX, y: labelY });
      o.lineWidth = 1.25;
      o.setLineDash([5, 4]);
      line(o, x, top, x, bottom, color);
      o.setLineDash([]);
      dot(o, x, y, 5.5, color, ink.bg);
      dot(o, x, y, 1.9, ink.bg);
      o.fillStyle = color;
      o.beginPath();
      o.roundRect(labelX - 9, labelY - 9, 18, 18, 4);
      o.fill();
      o.fillStyle = ink.bg;
      o.fillText(j ? "B" : "A", labelX, labelY);
    }
    o.restore();
  }

  // Prefer empty corners. Bound the work to 64 guide points per trace,
  // independent of acquisition length. This never changes the snap result.
  function covered(bx: number, by: number, bw: number, bh: number) {
    const within = (x: number, y: number) =>
      x >= bx - 6 && x <= bx + bw + 6 && y >= by - 6 && y <= by + bh + 6;
    let score = 0;
    for (const s of series) {
      const ids = samples.get(s);
      const n = ids?.length ?? s.x.length;
      for (let j = 0; j < n; j += Math.ceil(n / 64)) {
        const i = ids ? ids[j] : j;
        if (within(X(s.x[i]), Y(s.y[i]))) score++;
      }
      const pair = options.cursors?.pair;
      if (pair?.id === s.trace.id)
        for (const pin of [pair.a, pair.b]) {
          if (pin === undefined) continue;
          const i = pin - s.start;
          if (within(X(s.x[i]), Y(s.y[i]))) score += 65 * series.length;
        }
    }
    return score;
  }

  // Show enough absolute digits to resolve the visible scale on a DC bias.
  // Cursor values always come from the original sample, never the tick text.
  function readout(value: number, unit: string, step: number, log = false) {
    const relative = log ? step * Math.LN10 : step / Math.abs(value);
    const digits = Math.max(
      6,
      Math.min(14, 1 - Math.floor(Math.log10(relative))),
    );
    return valueText(value, unit, digits);
  }

  function cursor(point: Point | null, linked?: CursorAnchor) {
    o.clearRect(0, 0, w, h);
    const pair = options.cursors?.pair;
    // A solid selection overlay would conceal coincident colours. Reserve
    // it for explicit highlighting and A/B, both excluded from PNG export.
    const focus = options.highlightId ?? pair?.id;
    const active = focus && series.find((s) => s.trace.id === focus);
    if (active && series.length > 1) {
      if (options.highlightId) {
        o.save();
        o.fillStyle = ink.bg;
        o.globalAlpha = 0.5;
        o.fillRect(left, top, width, height);
        o.restore();
      }
      drawSeries(o, active, 2.2);
    }
    if (pair) drawPins(pair);
    const selected = pickSample(point, linked);
    if (!selected) return;
    const { s, i } = selected;
    const source = s.x[i];
    const anchor = { id: s.trace.id, index: s.start + i, x: source };
    const posX = X(source),
      posY = Y(s.y[i]);
    o.save();
    o.lineWidth = Math.max(1, Math.round(dpr)) / dpr;
    o.setLineDash([3, 4]);
    line(o, snap(posX), top, snap(posX), bottom, ink.cross);
    line(o, left, snap(posY), right, snap(posY), ink.cross);
    o.setLineDash([]);

    const hits: { no: string; name: string; color: string; value: number }[] =
      [];
    for (const t of series) {
      if (s !== t && (options.cursors?.active || !(s.monotone && t.monotone)))
        continue;
      const k = s === t ? i : nearest(t.x, source);
      if (!sameSource(t.x[k], source) || !Number.isFinite(t.y[k])) continue;
      const py = Y(t.y[k]);
      if (t !== s && py >= top && py <= bottom)
        dot(o, posX, py, 4, t.trace.color, ink.bg);
      const no = t.trace.no ?? t.trace.id;
      const row = {
        no,
        name: no + " · " + t.trace.name,
        color: t.trace.color,
        value: log ? Math.abs(t.trace.points.at(t.start + k)![1]) : t.y[k],
      };
      if (s === t) hits.unshift(row);
      else hits.push(row);
    }
    dot(o, posX, posY, 5, s.trace.color, ink.bg);
    dot(o, posX, posY, 1.8, ink.bg);
    const delta =
      series.length === 2 && view === "Linear" ? difference(hits) : null;
    if (delta) hits.push({ no: "", color: "", ...delta });
    // Keep the snapped sample visible. On small split plots the readout
    // fits above or below the point when neither side has enough room.
    const bw = Math.min(253, width - 12);
    const horizontal = Math.max(right - posX, posX - left) >= bw + 17;
    const room = horizontal
      ? height - 14
      : Math.max(bottom - posY, posY - top) - 13;
    const rows = Math.min(hits.length, Math.floor((room - 30) / 21), 6);
    if (rows > 0 && bw >= 155) {
      const bh = 30 + rows * 21;
      const sides = [left + 6, right - bw - 6];
      if (posX < (right + left) / 2) sides.reverse();
      let bx = sides[0],
        by = top + 6,
        best = Infinity;
      for (const x of sides)
        for (const y of [top + 6, bottom - bh - 6]) {
          if (
            posX > x - 7 &&
            posX < x + bw + 7 &&
            posY > y - 7 &&
            posY < y + bh + 7
          )
            continue;
          const score = covered(x, y, bw, bh);
          if (score < best) {
            bx = x;
            by = y;
            best = score;
          }
        }
      o.beginPath();
      o.roundRect(bx, by, bw, bh, 6);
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
      o.fillStyle = ink.hint;
      o.beginPath();
      o.roundRect(bx + 1, by + 1, bw - 2, 24, [5, 5, 0, 0]);
      o.fill();
      line(o, bx + 1, by + 25, bx + bw - 1, by + 25, ink.grid);
      o.textAlign = "left";
      o.fillStyle = ink.fg;
      const label =
        bw >= 214
          ? xLabel
          : view === "Time"
            ? "t"
            : mode === "VOLT"
              ? "V"
              : "I";
      o.fillText(
        index ? "Point index" : label + "   " + readout(source, xUnit, dx),
        bx + 12,
        by + 14,
        bw - 78,
      );
      o.textAlign = "right";
      o.fillStyle = ink.muted;
      o.font = "500 11px " + mono;
      o.fillText("#" + (s.start + i + 1), bx + bw - 11, by + 14, 60);
      for (let n = 0; n < rows; n++) {
        const { name, color, value } = hits[n];
        const y = by + 37 + n * 21;
        if (color) dot(o, bx + 15, y, 3.8, color);
        else line(o, bx + 10, y - 11, bx + bw - 10, y - 11, ink.grid);
        o.textAlign = "left";
        const text = readout(value, yUnit, dy, log);
        const valueFont = (n === 0 ? "600" : "500") + " 12px " + mono;
        o.font = valueFont;
        const space =
          bw - Math.min(108, o.measureText(text).width) - (color ? 43 : 30);
        o.font = (n === 0 ? "600" : "500") + " 11.5px " + ui;
        o.fillStyle = n === 0 ? ink.fg : ink.muted;
        let label = color ? name.slice(0, 30) : name;
        while (
          color &&
          label.length > 1 &&
          o.measureText(label + "…").width > space
        )
          label = label.slice(0, -1);
        o.fillText(
          label + (label === name ? "" : "…"),
          bx + (color ? 25 : 12),
          y,
          space,
        );
        o.textAlign = "right";
        o.font = valueFont;
        o.fillStyle = ink.fg;
        o.fillText(text, bx + bw - 11, y, 108);
      }
    }
    o.restore();
    return anchor;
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

  // The shared probe is a durable reading, separate from both ordinary
  // hover and the two-point cursor. It is never painted onto the base.
  function inspect(
    anchor?: CursorAnchor,
    move = 0,
    filter: SweepFilter = "Both",
  ) {
    const sweep =
      view === "Linear" && series.some((t) => sweepTurn(t.trace) > 0)
        ? filter
        : undefined;
    const s = series.find((t) => t.trace.id === anchor?.id);
    const i = anchor && s ? anchor.index - s.start : -1;
    let hit = s && i >= 0 && i < s.x.length ? { s, i } : undefined;
    if (hit && move) {
      const k = hit.i + move;
      // Step by acquisition index through zero crossings and gaps. Invalid
      // ordinates are reported explicitly and draw no marker.
      if (
        k >= 0 &&
        k < hit.s.x.length &&
        X(hit.s.x[k]) >= left &&
        X(hit.s.x[k]) <= right
      )
        hit = { s: hit.s, i: k };
    }
    if (!anchor) {
      const centre = extent.x.lo + (width * dx) / 2;
      hit = initialComparison(
        series,
        centre,
        (x, y) => inside({ x: X(x), y: Y(y) }),
        !!sweep,
      );
      hit ??= pickSample({ x: left + width / 2, y: top + height / 2 });
    }
    if (!hit) return;
    const source = hit.s.x[hit.i],
      pos = X(source);
    if (pos < left || pos > right) return;
    const chosen = {
      id: hit.s.trace.id,
      index: hit.s.start + hit.i,
      x: source,
    };
    const rows = probeRows(series, chosen, yUnit, sweep);
    const matches = rows.flatMap((row) =>
      row.value === null ? [] : [{ no: row.no, value: row.value }],
    );
    const delta =
      series.length === 2 &&
      view === "Linear" &&
      (sweep
        ? sweep !== "Both" && sameSource(rows[0].source, rows[1].source)
        : series.every((t) => t.monotone))
        ? difference(matches)
        : null;
    o.save();
    o.lineWidth = 1.25;
    o.setLineDash([4, 3]);
    line(o, snap(pos), top, snap(pos), bottom, ink.cross);
    o.setLineDash([]);
    for (const row of rows) {
      const y = Y(row.y);
      if (inside({ x: pos, y })) dot(o, pos, y, 4.5, row.color, ink.bg);
    }
    o.restore();
    const room = Math.max(pos - left, right - pos);
    const cardWidth = Math.min(
      sweep ? 286 : 246,
      Math.max(190, room - 16),
      width - 8,
    );
    return {
      anchor: chosen,
      sweep,
      yUnit,
      placement: {
        left: pos - left > right - pos ? left + 4 : right - cardWidth - 4,
        width: cardWidth,
      },
      heading: xLabel + "  " + readout(source, xUnit, dx),
      rows,
      delta: delta && {
        name: delta.name,
        text: valueText(delta.value, yUnit, 9),
      },
    };
  }
  const rulers: Rulers = {
    extent,
    x: { name: xLabel, unit: xAxis.unit, base: xUnit },
    y: { name: yLabel, unit: yAxis.unit, base: yUnit, log },
  };
  return { cursor, zoomAt, inside, pickCurve, pickSample, rulers, inspect };
}
