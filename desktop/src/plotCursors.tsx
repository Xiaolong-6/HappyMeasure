import { tip } from "./help/tip";
import { plotHelp, markerTip } from "./help/analysis";
import "./cursor.css";
import { IntervalStats } from "./IntervalStats";
import { hasSettings, type Trace } from "./model";
import { useLayoutEffect, useState } from "react";
import { RotateCcw } from "lucide-react";
import {
  cursorDelta,
  resistanceDeltaText,
  cursorValues,
  valueText,
  type CursorPins,
} from "./plotMath";

type Slot = "a" | "b";
type Pair = CursorPins & { next: Slot };

// Cursors reference acquisition indices, never display pixels or offsets in
// Last N. Switching to incompatible axes or hiding a trace retires the pair.
export function usePlotCursors(
  series: Trace[],
  selectedId?: string,
  jump?: { id: string; a: number; b: number },
) {
  const [active, setActive] = useState(false);
  const [pair, setPair] = useState<Pair>();
  const trace = series.find((item) => item.id === pair?.id);
  const target =
    trace ?? series.find((item) => item.id === selectedId) ?? series[0];
  useLayoutEffect(() => {
    if (!trace) setPair(undefined);
  }, [trace]);
  // A pair always belongs to its original trace. An explicit selection in
  // either the history or legend must not leave the previous deltas in view.
  useLayoutEffect(() => {
    setPair((previous) => (previous?.id === selectedId ? previous : undefined));
  }, [selectedId]);
  // Capture the exact two readings the user requested. A later, larger
  // interval in a running trace must not move this pair.
  useLayoutEffect(() => {
    if (jump && jump.id === selectedId) {
      setActive(true);
      setPair({ ...jump, next: "a" });
    }
  }, [jump, selectedId]);
  function pin(id: string, index: number) {
    setPair((previous) => {
      if (!previous || previous.id !== id) return { id, a: index, next: "b" };
      return {
        ...previous,
        [previous.next]: index,
        next: previous.next === "a" ? "b" : "a",
      };
    });
  }
  return {
    active,
    trace,
    pair: trace ? pair : undefined,
    pin,
    target,
    move(slot: Slot, direction: number) {
      if (!target || (!pair && slot === "b")) return;
      // Use original acquisition order even when both branches coincide.
      // Step the chosen pin without changing the current trace or zoom.
      const current = pair?.[slot] ?? pair?.a;
      const last = target.points.length - 1;
      if (last < 0) return;
      const index =
        current === undefined
          ? direction < 0
            ? last
            : 0
          : Math.max(0, Math.min(last, current + direction));
      setPair({
        id: target.id,
        a: pair?.a ?? index,
        b: pair?.b,
        [slot]: index,
        next: slot,
      });
    },
    toggle() {
      setActive(!active);
      setPair(undefined);
    },
    clear: () => setPair(undefined),
    edit(next: Slot) {
      if (pair) setPair({ ...pair, next });
    },
  };
}

export type PlotCursors = ReturnType<typeof usePlotCursors>;

function fmt(n: number | null, unit: string) {
  return n === null ? "—" : valueText(n, unit);
}

export function CursorReadout({
  cursors,
  compare,
}: {
  cursors: PlotCursors;
  compare?: (id: string, a: number, b: number) => void;
}) {
  const { active, pair, trace, clear, edit, move, target } = cursors;
  if (!active) return null;
  const delta =
    trace && pair && pair.b !== undefined
      ? cursorDelta(trace, pair.a, pair.b)
      : undefined;
  const samples = {
    a: trace && pair ? cursorValues(trace, pair.a) : undefined,
    b: trace && pair?.b !== undefined ? cursorValues(trace, pair.b) : undefined,
  };
  function chip(slot: Slot) {
    const index = pair?.[slot];
    const label = slot.toUpperCase();
    const sample = samples[slot];
    const voltage = fmt(sample?.v ?? null, "V");
    const current = fmt(sample?.i ?? null, "A");
    const hint = sample
      ? [voltage, current, fmt(sample.t, "s"), fmt(sample.r, "Ω")].join(" · ")
      : "";
    return (
      <button
        type="button"
        {...tip(markerTip(label, hint))}
        aria-pressed={(pair?.next ?? "a") === slot}
        aria-keyshortcuts="ArrowLeft ArrowRight"
        onClick={() => edit(slot)}
        onKeyDown={(e) => {
          if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
          e.preventDefault();
          move(slot, e.key === "ArrowLeft" ? -1 : 1);
        }}
        disabled={!target || (!pair && slot === "b")}
      >
        <b>{label}</b>
        <span className="pinIndex">
          {index !== undefined ? "#" + (index + 1) : "—"}
        </span>
        <span className="pinValues">
          <strong>{voltage}</strong>
          <strong>{current}</strong>
        </span>
      </button>
    );
  }
  return (
    <div className="cursorReadout" role="group" aria-label="A/B cursors">
      <div className="cursorChips">
        <span className="cursorTarget" title={target?.name}>
          {target ? "Trace " + (target.no ?? target.id) : "No trace"}
        </span>
        {chip("a")}
        {chip("b")}
      </div>
      {delta ? (
        <div className="cursorDeltas" aria-label="B minus A" aria-live="polite">
          <span {...tip(plotHelp.voltage)}>
            ΔV <strong>{fmt(delta.v, "V")}</strong>
          </span>
          <span {...tip(plotHelp.current)}>
            ΔI <strong>{fmt(delta.i, "A")}</strong>
          </span>
          <span {...tip(plotHelp.elapsed)}>
            Δt <strong>{fmt(delta.t, "s")}</strong>
          </span>
          <span {...tip(plotHelp.resistance)}>
            Δ(V/I){" "}
            <strong>
              {resistanceDeltaText(
                delta.r,
                samples.a?.r ?? null,
                samples.b?.r ?? null,
              )}
            </strong>
          </span>
        </div>
      ) : (
        <span className="cursorHelp">
          {pair
            ? "Place " + pair.next.toUpperCase() + " on this trace"
            : "Click two samples on the same curve"}
        </span>
      )}
      <div className="cursorActions">
        {target?.config.sweep_kind === "TIME" &&
          hasSettings(target, "sweep_kind") && (
            <IntervalStats
              key={target.id}
              trace={target}
              pair={pair}
              compare={compare}
            />
          )}
        <button
          aria-label="Clear cursors"
          {...tip(plotHelp.clear)}
          disabled={!pair}
          onClick={clear}
        >
          <RotateCcw />
        </button>
      </div>
    </div>
  );
}
