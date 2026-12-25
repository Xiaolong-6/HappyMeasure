import type { Trace } from "./model";

export type ReadingProgress = {
  overflow: number;
  invalid: number;
  consecutiveSkipped: number;
  lastValidAgeS: number | null;
};

// A successful poll proves the pipe is responsive, not that a meter reading
// succeeded. Pauses and long programmed intervals are intentional waits.
export function readingStatus(t?: Trace) {
  if (t?.catchingUp)
    return { historical: true, note: "Loading earlier samples…" };
  const r = t?.readings;
  if (!t || !r) return { historical: false, note: "" };
  const c = t.config;
  const interval =
    c.sweep_kind === "TIME" && !c.fast_acquisition ? c.interval_s : 0;
  const expected = interval + c.delay_s + c.trigger_delay_s + c.nplc / 50;
  const age = r.lastValidAgeS;
  const late =
    t.state === "running" &&
    age !== null &&
    age > Math.max(3, expected * 2 + 1);
  const stale = r.consecutiveSkipped > 0 || late;
  const note = [
    r.overflow ? "Overflow × " + r.overflow : "",
    r.invalid ? "Invalid × " + r.invalid : "",
    stale
      ? age === null
        ? "No valid reading yet"
        : "Last valid reading " + age.toFixed(1) + " s ago"
      : "",
  ]
    .filter(Boolean)
    .join(" · ");
  return { historical: stale || t.state !== "running", note };
}
