import { LocateFixed } from "lucide-react";
import { tip } from "./help/tip";
import { monitorHelp } from "./help/actions";
import { gapText, intervals } from "./intervals";
import { sampleRate } from "./plotMath";
import type { Bench } from "./useBench";
import "./intervalLocator.css";

export function IntervalLocator({
  b,
  compact = false,
}: {
  b: Bench;
  compact?: boolean;
}) {
  const t = b.current;
  const gap = sampleRate(t.points) !== null ? intervals(t.points) : undefined;
  if (!gap) return compact ? <>—</> : null;
  const { right, longest } = gap;
  const pause = t.pauseEnds?.has(right);
  const samples = "#" + right + " → #" + (right + 1);
  const label = gapText(longest) + (pause ? " · Pause" : "");
  const detail =
    (t.visible ? "" : "Shows the hidden trace. ") +
    samples +
    (pause
      ? " · Includes a recorded pause."
      : " · A long interval alone does not establish missing samples.");
  return (
    <button
      type="button"
      className={"intervalLocator" + (compact ? " compact" : " outline")}
      aria-label={"Locate longest interval · " + samples + " · " + label}
      {...tip({ ...monitorHelp.locate, detail })}
      onClick={() => b.locateInterval(right)}
    >
      {!compact && <span>Longest interval · {samples}</span>}
      <strong>{label}</strong>
      <LocateFixed aria-hidden />
    </button>
  );
}
