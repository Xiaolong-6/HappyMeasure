import { tip } from "./help/tip";
import { plotHelp } from "./help/analysis";
import { useLayoutEffect, useRef, useState } from "react";
import {
  ChartNoAxesCombined,
  Eye,
  Settings2,
  Waypoints,
  X,
} from "lucide-react";
import { light, night, ui, dot, line, prepare } from "./canvas";
import { axis, valueText } from "./plotMath";
import { stepSpans } from "./programSteps";
import { compareSettings } from "./comparison";
import { fmt, num, source, type Plan, type Config, titleFor } from "./model";
import type { Bench } from "./useBench";
import "./preview.css";

// The planner supplies the original, zero-based indices for its extrema.
// Never interpolate values for inspection or register a preview as a trace.
function draw(
  canvas: HTMLCanvasElement,
  { config: c, preview: p, settings: { dark } }: Bench,
  selected: number | null,
) {
  const { ctx: g, w, h } = prepare(canvas);
  if (!p?.values.length || w < 120 || h < 100) return;
  const { positions, total } = p;
  const ink = dark ? night : light;
  const color = dark ? "#7ac5ff" : "#126ca9";
  const hold = c.sweep_kind === "TIME";
  // Scheduled programs end with the last read. A lone read is a marker
  // at t=0, never a line stretching to the end of the requested window.
  const scheduled = hold && !c.fast_acquisition && !c.continuous_time;
  const endTime = scheduled ? p.lastScheduledS : c.duration_s;
  const values = hold && total !== 1 ? [p.values[0], p.values[0]] : p.values;
  const count = values.length;
  const min = Math.min(...values),
    max = Math.max(...values);
  const pad = (max - min) * 0.1 || Math.abs(max) * 0.4 || 1e-3;
  const lo = min - pad,
    hi = max + pad;
  const yAxis = axis({ lo, hi }, source(c), Math.max(3, Math.floor(h / 52)));
  const spans = !hold && h > 225 && w > 465 ? stepSpans(values, total) : [];
  const top = spans.length ? 44 : 23,
    bottom = h - (h > 165 ? 43 : 32);
  g.lineWidth = 1;
  g.font = "460 11.5px " + ui;
  const left = Math.max(
      43,
      ...yAxis.ticks.map((t) => g.measureText(t.label).width + 24),
    ),
    right = w - Math.max(24, g.measureText(num(total ?? count)).width / 2 + 8);
  const y = (v: number) => bottom - ((v - lo) / (hi - lo)) * (bottom - top);
  const x = (fraction: number) => left + fraction * (right - left);
  const xAt = (i: number) =>
    x(
      count === 1
        ? 0.5
        : hold
          ? i
          : (positions?.[i] ?? i) / ((total ?? count) - 1),
    );
  g.textAlign = "right";
  g.fillStyle = ink.muted;
  for (const t of yAxis.ticks) {
    line(
      g,
      left,
      y(t.value),
      right,
      y(t.value),
      t.value === 0 ? ink.zero : ink.grid,
    );
    g.fillText(t.label, left - 9, y(t.value));
  }
  g.textAlign = "left";
  g.font = "600 12px " + ui;
  g.fillStyle = ink.fg;
  g.fillText(
    (source(c) === "V" ? "Voltage" : "Current") +
      " setpoint (" +
      yAxis.unit +
      ")",
    left,
    top - 12,
  );
  g.fillStyle = ink.muted;
  g.font = "460 11.5px " + ui;
  g.textAlign = "center";
  function mark(fraction: number, text: string) {
    const px = x(fraction);
    line(g, px, top, px, bottom, ink.grid);
    g.fillText(text, px, bottom + 13);
  }
  if (hold && c.continuous_time) {
    g.textAlign = "left";
    mark(0, "Start");
    g.textAlign = "right";
    mark(1, "Until stopped");
    g.textAlign = "center";
  } else if (count === 1) mark(0.5, hold ? "0 s" : "1");
  else {
    const divisions = Math.max(2, Math.floor((right - left) / 86));
    if (hold) {
      if (endTime != null && endTime > 0) {
        const ticks = axis({ lo: 0, hi: endTime }, "s", divisions);
        for (const tick of ticks.ticks)
          mark(tick.value / endTime, tick.label + " " + ticks.unit);
      }
    } else {
      const k = Math.min(divisions, (total ?? count) - 1);
      for (let i = 0; i <= k; i++) {
        const idx = Math.round((i * ((total ?? count) - 1)) / k);
        mark(idx / ((total ?? count) - 1), num(idx + 1));
      }
    }
  }
  g.font = "570 12px " + ui;
  g.fillStyle = ink.fg;
  if (h > 165)
    g.fillText(
      scheduled
        ? "Scheduled sample time"
        : hold
          ? "Planned hold"
          : "Program point",
      (left + right) / 2,
      h - 10,
    );
  line(g, left, bottom, right, bottom, ink.border);
  line(g, left, top, left, bottom, ink.border);
  // Only label spans that fit. Show the sign of the physical step.
  for (const s of spans) {
    const a = xAt(s.start),
      b = xAt(s.end);
    const caption =
      (s.step > 0 ? "+" : "") + valueText(s.step, source(c)) + " / step";
    g.font = "560 11.5px " + ui;
    const tw = g.measureText(caption).width;
    if (b - a > tw + 24) {
      g.fillStyle = color;
      g.fillText(caption, (a + b) / 2, 11);
      line(g, a + 1, 11, (a + b - tw) / 2 - 8, 11, ink.border);
      line(g, (a + b + tw) / 2 + 8, 11, b - 1, 11, ink.border);
    }
    if (s.start) {
      g.setLineDash([3, 4]);
      line(g, a, top, a, bottom, ink.cross);
      g.setLineDash([]);
    }
  }
  const reduced = !!total && total > count;
  g.beginPath();
  g.moveTo(xAt(0), y(values[0]));
  for (let i = 1; i < count; i++) {
    if (!reduced && !hold) g.lineTo(xAt(i), y(values[i - 1]));
    g.lineTo(xAt(i), y(values[i]));
  }
  if (!hold && count > 1) {
    const fill = g.createLinearGradient(0, top, 0, bottom);
    fill.addColorStop(0, dark ? "#70c2ff23" : "#1272bd21");
    fill.addColorStop(1, dark ? "#70c2ff04" : "#1272bd03");
    g.fillStyle = fill;
    const area = new Path2D();
    area.moveTo(xAt(0), bottom);
    for (let i = 0; i < count; i++) {
      if (i && !reduced) area.lineTo(xAt(i), y(values[i - 1]));
      area.lineTo(xAt(i), y(values[i]));
    }
    area.lineTo(xAt(count - 1), bottom);
    area.closePath();
    g.fill(area);
  }
  g.lineJoin = "round";
  g.lineWidth = 2;
  g.strokeStyle = color;
  g.stroke();
  if (!hold && !reduced && (right - left) / count >= 8)
    values.forEach((value, i) => dot(g, xAt(i), y(value), 2.25, color));
  for (const i of [0, ...spans.slice(1).map((s) => s.start), count - 1])
    dot(g, xAt(i), y(values[i]), 4, color, ink.bg);
  if (hold) return;
  if (selected !== null && selected < count) {
    const px = xAt(selected);
    g.lineWidth = 1;
    g.setLineDash([4, 3]);
    line(g, px, top, px, bottom, ink.cross);
    g.setLineDash([]);
    const py = y(values[selected]);
    dot(g, px, py, 5, color, ink.bg);
    const label =
      "#" +
      num((positions?.[selected] ?? selected) + 1) +
      "   " +
      fmt(values[selected], source(c));
    g.font = "600 12px " + ui;
    const width = Math.min(w - 10, g.measureText(label).width + 24);
    const leftTip = Math.min(w - width - 4, Math.max(4, px - width / 2));
    const topTip = py < top + 40 ? py + 12 : py - 40;
    g.fillStyle = dark ? "#d8efff" : "#113751";
    g.beginPath();
    g.roundRect(leftTip, topTip, width, 28, 5);
    g.fill();
    g.fillStyle = ink.bg;
    g.fillText(label, leftTip + width / 2, topTip + 14, width - 12);
  }
  return (px: number) => {
    let closest = 0;
    for (let i = 1; i < count; i++)
      if (Math.abs(xAt(i) - px) < Math.abs(xAt(closest) - px)) closest = i;
    return closest;
  };
}

function description(c: Config, p: Plan, index: number | null) {
  const unit = source(c);
  if (c.sweep_kind === "TIME" && p.lastScheduledS != null) {
    const target = p.total === 1 ? "One sample at " : "Last sample at ";
    return (
      "Bias " +
      fmt(c.constant_value, unit) +
      " · " +
      target +
      fmt(p.lastScheduledS, "s")
    );
  }
  if (c.sweep_kind === "TIME")
    return (
      "Hold " +
      fmt(c.constant_value, unit) +
      " · " +
      (c.continuous_time ? "Until stopped" : fmt(c.duration_s, "s"))
    );
  if (index !== null && index < p.values.length)
    return (
      "Point " +
      num((p.positions?.[index] ?? index) + 1) +
      " · " +
      fmt(p.values[index], unit)
    );
  return (
    "First " + fmt(p.values[0], unit) + "　 Last " + fmt(p.values.at(-1)!, unit)
  );
}

export function SourcePreview({
  b,
  showPlots,
  next = false,
}: {
  next?: boolean;
  b: Bench;
  showPlots: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const locate = useRef<((x: number) => number) | undefined>(undefined);
  const [picked, pick] = useState<number | null>(null);
  const p = b.preview;
  const sweep = b.config.sweep_kind !== "TIME";
  const comparison =
    next && b.current && p ? compareSettings(b.current, b.config) : undefined;
  const changes = comparison?.differences;
  const delta = !comparison
    ? b.invalid
      ? "Check setup"
      : "Checking…"
    : changes
      ? (changes === 1 ? "1 change" : num(changes) + " changes") +
        (comparison.unknown ? " · partial" : "")
      : comparison.unknown
        ? "Partial comparison"
        : "Same setup";
  const summary = p?.values.length ? description(b.config, p, picked) : "";
  useLayoutEffect(() => {
    const target = canvas.current!;
    const paint = () => {
      locate.current = draw(target, b, picked);
    };
    const obs = new ResizeObserver(paint);
    obs.observe(target);
    paint();
    return () => obs.disconnect();
  }, [b, picked]);
  return (
    <>
      <div className="plotBar between planBar">
        <strong className="row">
          <Waypoints />
          {next ? (
            <>
              Next program <small>{titleFor(b.config)}</small>
            </>
          ) : (
            "Source preview"
          )}
        </strong>
        {next ? (
          <button
            className="closePlan"
            onClick={showPlots}
            aria-label="Close next program"
            {...tip(plotHelp.back)}
          >
            <span className="backText">Plots</span>
            <X />
          </button>
        ) : (
          <div className="row controls">
            <button
              onClick={showPlots}
              {...tip(plotHelp.controls)}
              aria-label="Show plot controls"
            >
              <ChartNoAxesCombined />
              Plots
            </button>
            <button
              {...tip(plotHelp.options)}
              aria-label="Plot options"
              onClick={() => b.open("Plot options")}
            >
              <Settings2 />
              <span>Options</span>
            </button>
            <button
              aria-label="Hide plot"
              {...tip(plotHelp.hide)}
              className="plot-toggle"
              onClick={() => b.setPlot(false)}
            >
              <Eye />
            </button>
          </div>
        )}
      </div>
      <div className="planView">
        <div className="planKey between">
          <span>
            {sweep && p?.total && p.total > p.values.length
              ? "Setpoint overview · sampled"
              : "Planned setpoints"}
          </span>
          <b>{summary}</b>
        </div>
        <div className="plotArea">
          <canvas
            ref={canvas}
            aria-label={"Source preview · " + summary}
            tabIndex={p && sweep ? 0 : -1}
            onPointerMove={(e) =>
              pick(
                locate.current?.(
                  e.clientX - e.currentTarget.getBoundingClientRect().left,
                ) ?? null,
              )
            }
            onPointerLeave={() => pick(null)}
            onBlur={() => pick(null)}
            onKeyDown={(e) => {
              if (!p || !sweep) return;
              const last = p.values.length - 1;
              if (e.key === "ArrowLeft")
                pick(Math.max(0, (picked ?? last + 1) - 1));
              else if (e.key === "ArrowRight")
                pick(Math.min(last, (picked ?? -1) + 1));
              else if (e.key === "Home") pick(0);
              else if (e.key === "End") pick(last);
              else return;
              e.preventDefault();
            }}
          />
          {!p && (
            <div role="status">
              {b.invalid
                ? "Check setup to preview the program"
                : "Checking program…"}
            </div>
          )}
        </div>
      </div>
      <div className="plotStatus between">
        {b.loading ? (
          <strong role="status">{b.loading}</strong>
        ) : next ? (
          <>
            <span>
              {b.current &&
                "vs Trace " +
                  b.current.no +
                  (b.current.visible ? "" : " · hidden")}
            </span>
            <strong
              className="planDelta"
              title={comparison?.rows
                .filter((r) => !r.identity && r.status !== "equal")
                .map((r) => r.label + "   " + r.left + " → " + r.right)
                .join("\n")}
            >
              {delta}
            </strong>
          </>
        ) : (
          <>
            <span>
              {sweep && p
                ? "Hover or use ← → to inspect"
                : p?.lastScheduledS != null
                  ? "Ends after the last scheduled read"
                  : p
                    ? "Constant bias"
                    : ""}
            </span>
            <span>No readings yet · Start or import CSV</span>
          </>
        )}
      </div>
    </>
  );
}
