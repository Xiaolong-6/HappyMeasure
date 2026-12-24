import { useLayoutEffect, useState } from "react";
import { RotateCcw } from "lucide-react";
import {
  cursorDelta,
  resistanceDeltaText,
  cursorValues,
  valueText,
  type PlotTrace,
  type CursorPins,
} from "./plotMath";

type Slot = "a" | "b";
type Pair = CursorPins & { next: Slot };

// Cursors reference acquisition indices, never display pixels or offsets in
// Last N. Switching to incompatible axes or hiding a trace retires the pair.
export function usePlotCursors(series: PlotTrace[], selectedId?: string) {
  const [active, setActive] = useState(false);
  const [pair, setPair] = useState<Pair>();
  const trace = series.find((item) => item.id === pair?.id);
  useLayoutEffect(() => {
    if (!trace) setPair(undefined);
  }, [trace]);
  // A pair always belongs to its original trace. An explicit selection in
  // either the history or legend must not leave the previous deltas in view.
  useLayoutEffect(() => {
    setPair((previous) => (previous?.id === selectedId ? previous : undefined));
  }, [selectedId]);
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

export function CursorReadout({ cursors }: { cursors: PlotCursors }) {
  const { active, pair, trace, clear, edit } = cursors;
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
    const hint = sample
      ? [
          fmt(sample.v, "V"),
          fmt(sample.i, "A"),
          fmt(sample.t, "s"),
          fmt(sample.r, "Ω"),
        ].join(" · ")
      : "";
    return (
      <button
        type="button"
        title={"Place " + label + (hint ? " · " + hint : "")}
        aria-pressed={(pair?.next ?? "a") === slot}
        onClick={() => edit(slot)}
        disabled={!pair}
      >
        <b>{label}</b>
        {index !== undefined ? "#" + (index + 1) : "—"}
      </button>
    );
  }
  return (
    <div className="cursorReadout" role="group" aria-label="A/B cursors">
      <div className="cursorChips">
        {trace && <span title={trace.name}>Trace {trace.no ?? trace.id}</span>}
        {chip("a")}
        {chip("b")}
      </div>
      {delta ? (
        <div className="cursorDeltas">
          <span title="Voltage B − A">
            ΔV <strong>{fmt(delta.v, "V")}</strong>
          </span>
          <span title="Current B − A">
            ΔI <strong>{fmt(delta.i, "A")}</strong>
          </span>
          <span title="Elapsed time B − A">
            Δt <strong>{fmt(delta.t, "s")}</strong>
          </span>
          <span title="Resistance (V/I)B − (V/I)A">
            ΔR{" "}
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
      <button title="Clear cursors" disabled={!pair} onClick={clear}>
        <RotateCcw />
      </button>
    </div>
  );
}
