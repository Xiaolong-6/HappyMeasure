import { ChevronDown } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { rangeHelp } from "./help/actions";
import { tip } from "./help/tip";
import { fmt } from "./model";
import type { Bench } from "./useBench";

export function canAdjustRange({ active, current }: Bench) {
  return (
    !!active &&
    current?.id === active &&
    current.mode === "VOLT" &&
    (current.state === "running" || current.state === "paused")
  );
}

export function canLockRange({ current }: Bench) {
  return !!(current?.range?.telemetry && current.range.actual_range_A);
}

type Request = { action: "auto" | "lock" } | { action: "fixed"; value: number };
const options = Array.from({ length: 12 }, (_, i) => Number("1e" + (i - 12)));

// Both views stage the selected scale locally until Apply. Only reports
// from the engine change the actual range displayed on the meter.
export function RangeControls({
  lock,
  request,
}: {
  lock: boolean;
  request: (change: Request) => void;
}) {
  const [range, setRange] = useState(0.001);
  return (
    <>
      <button
        className="outline"
        {...tip(rangeHelp.auto)}
        onClick={() => request({ action: "auto" })}
      >
        Auto
      </button>
      <button
        className="outline"
        disabled={!lock}
        {...tip(rangeHelp.lock(lock))}
        onClick={() => request({ action: "lock" })}
      >
        Lock
      </button>
      <select
        {...tip(rangeHelp.fixed)}
        aria-label="Fixed current range"
        value={range}
        onChange={(e) => setRange(+e.target.value)}
      >
        {options.map((value) => (
          <option key={value} value={value}>
            {fmt(value, "A")}
          </option>
        ))}
      </select>
      <button
        className="outline"
        {...tip(rangeHelp.apply(fmt(range, "A")))}
        onClick={() => request({ action: "fixed", value: range })}
      >
        Apply
      </button>
    </>
  );
}

// Keep the chart and Stop accessible. Escape dismisses the range controls
// before the main view handles its normal Stop shortcut.
export function MeterRange({
  b,
  range,
  compact,
}: {
  b: Bench;
  range: [string, string];
  compact: boolean;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  function close() {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const opts = { capture: true, signal: controller.signal };
    function outside(e: Event) {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", outside, opts);
    document.addEventListener("focusin", outside, opts);
    document.addEventListener(
      "keydown",
      (e) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        e.stopPropagation();
        close();
      },
      opts,
    );
    return () => controller.abort();
  }, [open]);
  return (
    <div className="rangeMenu" ref={root}>
      <button
        ref={trigger}
        className="rangeTrigger"
        aria-expanded={open}
        aria-label={"Adjust current range · " + range.join(" ")}
        {...tip(rangeHelp.open)}
        onClick={() => setOpen(!open)}
      >
        {compact ? (
          "Range"
        ) : (
          <>
            {range[0]} <b>{range[1]}</b>
          </>
        )}
        <ChevronDown />
      </button>
      {open && (
        <div role="group" aria-label="Current range" className="rangePopover">
          <div className="between">
            <strong>Current range</strong>
            <span>{range.join(" ")}</span>
          </div>
          <div className="row rangeRow">
            <RangeControls
              lock={canLockRange(b)}
              request={(change) => {
                close();
                void b.control("range", change);
              }}
            />
          </div>
          {b.current.range?.warning && (
            <div className="warning">{b.current.range.warning}</div>
          )}
        </div>
      )}
    </div>
  );
}
