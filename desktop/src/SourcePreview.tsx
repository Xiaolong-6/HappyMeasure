import { useLayoutEffect, useRef, useState } from "react";
import { ChartNoAxesCombined, Eye, Settings2, Waypoints } from "lucide-react";
import { light, night, ui, dot, line, prepare } from "./canvas";
import { axis } from "./plotMath";
import { fmt, num, source, type Plan, type Config } from "./model";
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
  const color = dark ? "#5ce0c6" : "#00786e";
  const hold = c.sweep_kind === "TIME";
  // A scheduled hold can have only one sample, yet spans the whole duration.
  const values = hold ? [p.values[0], p.values[0]] : p.values;
  const count = values.length;
  const min = Math.min(...values),
    max = Math.max(...values);
  const pad = (max - min) * 0.1 || Math.abs(max) * 0.4 || 1e-3;
  const lo = min - pad,
    hi = max + pad;
  const yAxis = axis({ lo, hi }, source(c), Math.max(3, Math.floor(h / 52)));
  const top = 18,
    bottom = h - 48;
  g.font = "460 11.5px " + ui;
  const left = Math.max(
      54,
      ...yAxis.ticks.map((t) => g.measureText(t.label).width + 41),
    ),
    right = w - 30;
  const y = (v: number) => bottom - ((v - lo) / (hi - lo)) * (bottom - top);
  const x = (fraction: number) => left + fraction * (right - left);
  const xAt = (i: number) =>
    x(
      hold
        ? i
        : count === 1
          ? 0.5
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
  g.save();
  g.translate(17, (top + bottom) / 2);
  g.rotate(-Math.PI / 2);
  g.font = "570 12px " + ui;
  g.textAlign = "center";
  g.fillStyle = ink.fg;
  g.fillText(
    (source(c) === "V" ? "Voltage" : "Current") +
      " setpoint (" +
      yAxis.unit +
      ")",
    0,
    0,
    bottom - top,
  );
  g.restore();
  g.textAlign = "center";
  function mark(fraction: number, text: string) {
    const px = x(fraction);
    line(g, px, top, px, bottom, ink.grid);
    g.fillText(text, px, bottom + 15);
  }
  if (hold && c.continuous_time) {
    g.textAlign = "left";
    mark(0, "Start");
    g.textAlign = "right";
    mark(1, "Until stopped");
    g.textAlign = "center";
  } else if (!hold && count === 1) mark(0.5, "1");
  else {
    const divisions = Math.max(2, Math.floor((right - left) / 86));
    if (hold) {
      const ticks = axis({ lo: 0, hi: c.duration_s }, "s", divisions);
      for (const tick of ticks.ticks)
        mark(tick.value / c.duration_s, tick.label + " " + ticks.unit);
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
  g.fillText(
    hold ? "Planned hold" : "Program point",
    (left + right) / 2,
    h - 10,
  );
  g.strokeStyle = ink.border;
  g.strokeRect(left, top, right - left, bottom - top);
  const reduced = !!total && total > count;
  g.beginPath();
  g.moveTo(xAt(0), y(values[0]));
  for (let i = 1; i < (hold ? 2 : count); i++) {
    if (!reduced && !hold) g.lineTo(xAt(i), y(values[i - 1]));
    g.lineTo(xAt(i), y(values[i]));
  }
  g.lineJoin = "round";
  g.lineWidth = 2;
  g.strokeStyle = color;
  g.stroke();
  if (!hold && !reduced && (right - left) / count >= 8)
    values.forEach((value, i) => dot(g, xAt(i), y(value), 2.25, color));
  for (const i of [0, hold ? 1 : count - 1])
    dot(g, xAt(i), y(values[i]), 4, color, ink.bg);
  if (hold) return;
  if (selected !== null && selected < count) {
    const px = xAt(selected);
    g.lineWidth = 1;
    g.setLineDash([4, 3]);
    line(g, px, top, px, bottom, ink.cross);
    g.setLineDash([]);
    dot(g, px, y(values[selected]), 6, color, ink.bg);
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
}: {
  b: Bench;
  showPlots: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const locate = useRef<((x: number) => number) | undefined>(undefined);
  const [picked, pick] = useState<number | null>(null);
  const p = b.preview;
  const sweep = b.config.sweep_kind !== "TIME";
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
          Source preview
        </strong>
        <div className="row controls">
          <button
            onClick={showPlots}
            title="Show plot controls"
            aria-label="Show plot controls"
          >
            <ChartNoAxesCombined />
            Plots
          </button>
          <button
            title="Plot options"
            aria-label="Plot options"
            onClick={() => b.open("Plot options")}
          >
            <Settings2 />
            <span>Options</span>
          </button>
          <button
            title="Hide plot"
            className="plot-toggle"
            onClick={() => b.setPlot(false)}
          >
            <Eye />
          </button>
        </div>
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
        ) : (
          <>
            <span>
              {sweep && p
                ? "Hover or use ← → to inspect"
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
