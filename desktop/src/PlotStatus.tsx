import { tip } from "./help/tip";
import { legendTip, plotHelp, rateTip } from "./help/analysis";
import { useLayoutEffect, useRef, useState } from "react";
import { Pin, ChevronUp } from "lucide-react";
import { num, type Trace } from "./model";
import { rateText, sampleRate, timingIssue } from "./plotMath";
import type { Bench } from "./useBench";

import { plotColor } from "./plotLegend";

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
  const trigger = useRef<HTMLButtonElement>(null);
  const [expanded, expand] = useState(false);
  const selected = b.current?.id;
  useLayoutEffect(() => {
    const node = root.current!;
    const active =
      node.querySelector<HTMLElement>('[aria-pressed="true"]') ??
      node.firstElementChild;
    if (!active) return;
    // Scroll only the legend. Selecting a curve must not move the plots.
    function reveal() {
      const item = active!.getBoundingClientRect();
      const box = node.getBoundingClientRect();
      if (expanded) {
        if (item.top < box.top || item.height > box.height)
          node.scrollTop += item.top - box.top;
        else if (item.bottom > box.bottom)
          node.scrollTop += item.bottom - box.bottom;
      } else {
        if (item.left < box.left) node.scrollLeft += item.left - box.left;
        else if (item.right > box.right)
          node.scrollLeft += item.right - box.right;
      }
    }
    const observer = new ResizeObserver(reveal);
    observer.observe(node);
    reveal();
    return () => observer.disconnect();
  }, [selected, series.length, expanded]);

  return (
    <div
      className="legendGroup"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) expand(false);
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape" && expanded) {
          expand(false);
          trigger.current?.focus();
          // Escape must still stop an active measurement.
          if (!b.active && !b.starting) e.preventDefault();
        }
      }}
    >
      <button
        className="legendToggle"
        ref={trigger}
        {...tip(expanded ? plotHelp.collapseLegend : plotHelp.expandLegend)}
        aria-label={expanded ? "Collapse legend" : "Expand legend"}
        aria-expanded={expanded}
        onClick={() => expand(!expanded)}
      >
        <ChevronUp />
      </button>
      <div
        ref={root}
        role="group"
        aria-label="Plotted traces"
        className={"plotLegend" + (expanded ? " fullLegend" : "")}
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
              onClick={() => {
                b.select(t.id);
                if (expanded) {
                  expand(false);
                  trigger.current?.focus();
                }
              }}
            >
              <i style={{ color: plotColor(t, b.settings.dark) }} />
              <small>{t.no}</small>
              <b>{t.name}</b>
              {pinned && <Pin aria-hidden="true" />}
              {expanded && <small>{num(t.points.length)} pts</small>}
            </button>
          );
        })}
      </div>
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
  // The monitor (or its compact footer) owns live statistics. Historical
  // overlays still identify their own sample count if the live trace is hidden.
  const live = !!shown && shown.id === b.active;
  const hz = shown && !live ? sampleRate(shown.points) : null;
  const time = b.plot && b.views.includes("Time");
  const legend = b.plot && shown;
  const hint = scrollable
    ? "Scroll for plots · Shift + wheel to zoom"
    : "Drag to pan · Scroll to zoom · Double-click to fit";
  const count = shown?.points.length ?? 0;
  const rate =
    !shown || live
      ? ""
      : hz !== null
        ? " · " + rateText(hz) + " Sa/s"
        : count > 1
          ? " · " + (timingIssue(shown.points) ?? "Rate unavailable")
          : "";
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
      {live ? (
        heldTime && (
          <span className="plotCount">
            <b>Time view held</b>
          </span>
        )
      ) : shown ? (
        <span className="plotCount" {...tip(rateTip(stats ?? "", hz !== null))}>
          {heldTime && <b>Time view held · </b>}
          {(!legend || b.loading || shown.id !== b.current?.id) && (
            <em>Trace {shown.no} · </em>
          )}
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
