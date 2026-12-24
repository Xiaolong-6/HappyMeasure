import { useLayoutEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { tip } from "./help/tip";
import { axisDefaults, readBounds, type Rulers } from "./plotTools";
import type { paint } from "./plotCanvas";
import type { Extent } from "./plotMath";
import "./plotInspect.css";

export type Reading = ReturnType<
  NonNullable<ReturnType<typeof paint>>["inspect"]
>;

export function SharedReading({
  reading,
  step,
  close,
}: {
  reading: Reading;
  step: (n: number) => void;
  close: () => void;
}) {
  return (
    <div
      className="sharedReading"
      style={reading?.placement}
      role="group"
      aria-label="Readings at shared X"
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
      {reading?.rows.map((r) => (
        <div
          key={r.id}
          className="probeLine"
          data-anchor={r.id === reading.anchor.id}
          {...tip({
            title: "Trace " + r.no,
            body: r.name,
            detail:
              r.index === undefined
                ? "Only a unique measurement at this X can be compared."
                : "Sample " + (r.index + 1),
          })}
        >
          <i style={{ background: r.color }} />
          <b>{r.no}</b>
          <small>{r.index === undefined ? "" : "#" + (r.index + 1)}</small>
          <span>{r.text}</span>
        </div>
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
