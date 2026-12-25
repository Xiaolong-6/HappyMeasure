import { Fragment, useLayoutEffect, useRef, useState } from "react";
import { Copy, ChevronLeft, ChevronRight, X } from "lucide-react";
import { tip } from "./help/tip";
import {
  axisDefaults,
  readBounds,
  sweepTable,
  type SweepFilter,
  type Rulers,
} from "./plotTools";
import type { paint } from "./plotCanvas";
import { valueText, type Extent } from "./plotMath";
import "./plotInspect.css";

export type Reading = ReturnType<
  NonNullable<ReturnType<typeof paint>>["inspect"]
>;

export function SharedReading({
  reading,
  filter,
  step,
  close,
}: {
  reading: Reading;
  filter: (value: SweepFilter) => void;
  step: (n: number) => void;
  close: () => void;
}) {
  const [copy, setCopy] = useState("");
  const compact = !!reading && reading.placement.width < 234;
  function label(leg: SweepFilter) {
    if (!compact || leg === "Both") return leg;
    return leg === "Forward" ? "Fwd" : "Rev";
  }
  useLayoutEffect(() => {
    setCopy("");
  }, [reading?.anchor.x, reading?.anchor.id, reading?.sweep]);
  async function copyTable() {
    if (!reading) return;
    try {
      await navigator.clipboard.writeText(
        sweepTable(reading.rows, reading.anchor.x, reading.yUnit),
      );
      setCopy("Copied");
    } catch {
      setCopy("Clipboard unavailable");
    }
  }
  return (
    <div
      className="sharedReading"
      style={reading?.placement}
      role="group"
      aria-label="Readings at shared X"
      data-sweep={reading?.sweep}
      data-compact={compact}
    >
      <div className="probeHead">
        <strong>{reading?.heading ?? "Click a sample"}</strong>
        <button
          aria-label="Previous X sample"
          disabled={!reading}
          onClick={() => step(-1)}
        >
          <ChevronLeft />
        </button>
        <button
          aria-label="Next X sample"
          disabled={!reading}
          onClick={() => step(1)}
        >
          <ChevronRight />
        </button>
        <button aria-label="Close shared cursor" onClick={close}>
          <X />
        </button>
      </div>
      {reading?.sweep && (
        <div className="probeFilters" role="group" aria-label="Sweep direction">
          {(["Both", "Forward", "Reverse"] as const).map((value) => (
            <button
              key={value}
              aria-label={value}
              aria-pressed={reading.sweep === value}
              onClick={() => filter(value)}
              {...tip({
                title: value === "Both" ? "Both directions" : value + " sweep",
                body:
                  value === "Both"
                    ? "Show each leg and the signed change from Forward to Reverse. The turning point counts once."
                    : "Filter the readings at X. The arrows still follow the original acquisition order.",
              })}
            >
              {label(value)}
            </button>
          ))}
          <button
            aria-label="Copy sweep readings"
            onClick={copyTable}
            {...tip({
              title: "Copy sweep readings",
              body: "Copy the displayed samples at this X as tab-separated SI values.",
              detail: "For the whole sweep, open Analysis → Sweep pairs.",
            })}
          >
            <Copy />
          </button>
        </div>
      )}
      {copy && (
        <div role="status" className="probeCopy">
          {copy}
        </div>
      )}
      {reading?.rows.map((r) => (
        <Fragment key={r.id + ":" + r.leg}>
          <div
            className="probeLine"
            data-leg={r.leg}
            data-anchor={
              r.id === reading.anchor.id && r.index === reading.anchor.index
            }
            {...tip({
              title: "Trace " + r.no,
              body: r.name,
              detail:
                r.index === undefined
                  ? "Only a unique measurement at this X on the requested leg can be compared."
                  : "Sample " + (r.index + 1),
            })}
          >
            <i style={{ background: r.color }} />
            <b>{r.no}</b>
            {r.leg && <span className="probeLeg">{label(r.leg)}</span>}
            <small>{r.index === undefined ? "" : "#" + (r.index + 1)}</small>
            <span>{r.text}</span>
          </div>
          {r.change !== null && (
            <div className="probeLine delta">
              <b
                {...tip({
                  title: "Reverse minus forward",
                  body:
                    "Difference at the same recorded source on trace " +
                    r.no +
                    ".",
                })}
              >
                Δ {r.no} · {compact ? "R−F" : "Rev − Fwd"}
              </b>
              <span>{valueText(r.change, reading.yUnit, 9)}</span>
            </div>
          )}
        </Fragment>
      ))}
      {reading?.delta && (
        <div className="probeLine delta">
          <b>{reading.delta.name}</b>
          <span>{reading.delta.text}</span>
        </div>
      )}
    </div>
  );
}

export function BoundsEditor({
  rulers,
  close,
  apply,
}: {
  rulers: Rulers;
  close: () => void;
  apply: (value: Extent) => void;
}) {
  const form = useRef<HTMLFormElement>(null);
  const [fields, setFields] = useState(() => axisDefaults(rulers));
  const result = readBounds(rulers, fields);
  const error = typeof result === "string" ? result : "";
  useLayoutEffect(() => {
    form.current?.querySelector("input")?.select();
    form.current?.closest(".plotArea")?.scrollIntoView({ block: "nearest" });
    function dismiss(e: Event) {
      if (
        e.target instanceof Node &&
        !form.current?.parentElement?.contains(e.target)
      )
        close();
    }
    function key(e: KeyboardEvent) {
      if (e.key === "Escape") close();
    }
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", dismiss);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", dismiss);
      document.removeEventListener("keydown", key);
    };
  }, []);
  return (
    <form
      className="boundsEditor"
      aria-label="Axis limits"
      ref={form}
      onSubmit={(e) => {
        e.preventDefault();
        if (typeof result !== "string") apply(result);
      }}
    >
      <div className="boundsFields">
        <span>Axis</span>
        <span>Minimum</span>
        <span>Maximum</span>
        {(["x", "y"] as const).map((axis, n) => {
          const field = rulers[axis];
          const label = axis.toUpperCase();
          return (
            <div key={axis} className="boundsPair">
              <b
                {...tip({
                  title: field.name,
                  body: field.log
                    ? "Enter positive signal magnitudes, without converting to logarithms."
                    : "Use plotted units or enter a value with its own SI unit.",
                })}
              >
                {label} {field.unit ? "· " + field.unit : "· No."}
              </b>
              {["minimum", "maximum"].map((edge, i) => {
                const j = n * 2 + i;
                return (
                  <input
                    key={edge}
                    value={fields[j]}
                    spellCheck={false}
                    aria-label={label + " " + edge}
                    onChange={(event) =>
                      setFields(
                        fields.map((v, k) =>
                          k === j ? event.target.value : v,
                        ),
                      )
                    }
                    onFocus={(e) => e.target.select()}
                  />
                );
              })}
            </div>
          );
        })}
      </div>
      <p className={error ? "axisError" : undefined} aria-live="polite">
        {error ||
          (rulers.y.log
            ? "Enter positive Y magnitudes or SI values."
            : "Use the units shown or type SI values.")}
      </p>
      <div className="row">
        <button type="button" onClick={close}>
          Cancel
        </button>
        <button className="primary" type="submit" disabled={!!error}>
          Apply
        </button>
      </div>
    </form>
  );
}
