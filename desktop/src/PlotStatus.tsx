import { tip } from "./help/tip";
import { legendTip, plotHelp, rateTip } from "./help/analysis";
import { useLayoutEffect, useRef } from "react";
import { Pin } from "lucide-react";
import { num, type Trace } from "./model";
import { rateText, sampleRate, timingIssue } from "./plotMath";
import type { Bench } from "./useBench";

// Keep names, meter, PNG legend and curves paired. The original palette
// lives on each record, only its rendering on a dark surface changes.
const darkInk: Record<string, string> = {
  "#007d78": "#53e1c4",
  "#e4703c": "#ff9d67",
  "#4271cc": "#80afff",
  "#9260cf": "#bf99ff",
  "#bf467c": "#f983b8",
  "#9a7e14": "#f0ca55",
};
export function plotColor(t: Trace, dark: boolean) {
  return dark ? (darkInk[t.color] ?? t.color) : t.color;
}

// The same stored window applies in the plot and in Settings. Include a
// non-standard value if one was migrated from the classic desktop.
export function TimeWindow({
  value,
  change,
}: {
  value: number;
  change: (n: number) => void;
}) {
  return (
    <select
      aria-label="Time view"
      value={value}
      onChange={(e) => change(Number(e.currentTarget.value))}
    >
      {Array.from(
        new Set([0, 100, 500, 1000, 2500, 5000, 10000, 50000, value]),
      ).map((n) => (
        <option key={n} value={n}>
          {n ? "Last " + num(n) + " points" : "All points"}
        </option>
      ))}
    </select>
  );
}

type LegendProps = {
  b: Bench;
  series: Trace[];
  highlight: (id?: string) => void;
};

function Legend({ b, series, highlight }: LegendProps) {
  const root = useRef<HTMLDivElement>(null);
  const selected = b.current?.id;
  useLayoutEffect(() => {
    const node = root.current!;
    const active = node.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!active) return;
    // Scroll only the legend. Selecting a curve must not move the plots.
    const { left, right } = active.getBoundingClientRect();
    const box = node.getBoundingClientRect();
    if (left < box.left) node.scrollLeft += left - box.left;
    else if (right > box.right) node.scrollLeft += right - box.right;
  }, [selected, series.length]);

  return (
    <div
      ref={root}
      role="group"
      aria-label="Plotted traces"
      className="plotLegend"
    >
      {series.map((t) => {
        const pinned = t.id === b.reference?.id;
        const label =
          "Trace " + t.no + " · " + t.name + (pinned ? " · Reference" : "");
        return (
          <button
            key={t.id}
            {...tip(legendTip(label))}
            aria-label={label}
            aria-pressed={t.id === selected}
            disabled={!!b.active}
            onPointerEnter={() => highlight(t.id)}
            onPointerLeave={() => highlight()}
            onFocus={() => highlight(t.id)}
            onBlur={() => highlight()}
            onClick={() => b.select(t.id)}
          >
            <i style={{ color: plotColor(t, b.settings.dark) }} />
            <small>{t.no}</small>
            <b>{t.name}</b>
            {pinned && <Pin aria-hidden="true" />}
          </button>
        );
      })}
    </div>
  );
}

export function PlotStatus({
  b,
  series,
  highlight,
  shown,
  heldTime,
  scrollable,
}: LegendProps & {
  shown?: Trace;
  heldTime: boolean;
  scrollable: boolean;
}) {
  const hz = shown ? sampleRate(shown.points) : null;
  const time = b.plot && b.views.includes("Time");
  const legend =
    b.plot && shown && (series.length > 1 || shown.id !== b.current?.id);
  const hint = scrollable
    ? "Scroll for plots · Shift + wheel to zoom"
    : "Drag to pan · Scroll to zoom · Double-click to fit";
  const count = shown?.points.length ?? 0;
  const rate =
    shown &&
    (hz !== null
      ? " · " + rateText(hz) + " Sa/s"
      : count > 1
        ? " · " + (timingIssue(shown.points) ?? "Rate unavailable")
        : "");
  const stats =
    shown && "Trace " + shown.no + " · " + num(count) + " pts" + rate;
  return (
    <div className="plotStatus between">
      {b.loading ? (
        <strong role="status">{b.loading}</strong>
      ) : legend ? (
        <Legend b={b} series={series} highlight={highlight} />
      ) : (
        (!time || scrollable) && (
          <span title={hint}>
            {scrollable ? hint : (b.device?.label ?? "Disconnected")}
          </span>
        )
      )}
      {time && !b.loading && (
        <label className="timeWindow" {...tip(plotHelp.window)}>
          <b>Time view</b>
          <TimeWindow
            value={b.settings.lastN}
            change={(lastN) => b.setSettings((old) => ({ ...old, lastN }))}
          />
        </label>
      )}
      {shown ? (
        <span className="plotCount" {...tip(rateTip(stats ?? "", hz !== null))}>
          {heldTime && <b>Time view held · </b>}
          <em>Trace {shown.no} · </em>
          {num(count)} pts{rate}
        </span>
      ) : b.runs.length ? (
        <span>
          {b.runs.some((t) => t.visible)
            ? b.active
              ? "No readings yet"
              : "No readings"
            : "No visible traces"}
        </span>
      ) : (
        <span>{scrollable ? "Double-click to fit" : hint}</span>
      )}
    </div>
  );
}
