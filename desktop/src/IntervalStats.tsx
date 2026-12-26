import { useEffect, useId, useState } from "react";
import { ChartNoAxesColumn, Moon, Sun, X } from "lucide-react";
import { hint, tip } from "./help/tip";
import { num, type Trace } from "./model";
import { timingIssue, valueText, type CursorPins } from "./plotMath";
import {
  crossesPause,
  intervalStats,
  overlaps,
  photoResponse,
  type Region,
  type IntervalResult,
} from "./intervalStatistics";
import "./intervalStats.css";

function read(n: number | null, unit: string) {
  return n === null ? "—" : valueText(n, unit);
}

function range(r: Region) {
  return "#" + num(r.first + 1) + " – #" + num(r.last + 1);
}

function Metrics({
  result: s,
  trace,
}: {
  result: IntervalResult;
  trace: Trace;
}) {
  const unit = trace.mode === "VOLT" ? "A" : "V";
  const issue = timingIssue(trace.points);
  const fields = [
    ["Mean", read(s.mean, unit)],
    ["Duration", read(issue ? null : s.duration, "s")],
    ["Std. deviation (σ)", read(s.sigma, unit)],
    ["Mean rate", read(issue ? null : s.rate, "Sa/s")],
    ["Peak to peak", read(s.span, unit)],
    ["Linear drift", read(issue ? null : s.drift, unit + "/s")],
    ["Minimum", read(s.min, unit)],
    ["Maximum", read(s.max, unit)],
  ];
  return (
    <>
      <div className="intervalSummary between">
        <strong>{range(s)}</strong>
        <span>
          {num(s.count)} {s.count === 1 ? "sample" : "samples"} ·{" "}
          {unit === "A" ? "Current" : "Voltage"}
        </span>
      </div>
      <dl>
        {fields.map(([name, value]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {issue && <p>{issue}. Time-based results are unavailable.</p>}
      {crossesPause(s, trace.pauseEnds) && (
        <p className="intervalPause">
          Recorded pause in this interval.
          {!issue && " Duration, rate and drift include the pause."}
        </p>
      )}
    </>
  );
}

type Marks = { dark?: IntervalResult; light?: IntervalResult };

function Regions({
  current,
  trace,
}: {
  current?: IntervalResult;
  trace: Trace;
}) {
  const [marks, setMarks] = useState<Marks>({});
  const { dark, light } = marks;
  const unresolved =
    !trace.pauseEnds &&
    trace.elapsedBasis === "wall_clock" &&
    trace.pauseEvents?.some((event) => event.end_s > event.start_s);
  const blocked =
    unresolved || (current && crossesPause(current, trace.pauseEnds));
  const invalidMark =
    (dark && crossesPause(dark, trace.pauseEnds)) ||
    (light && crossesPause(light, trace.pauseEnds));
  const response =
    !unresolved && !invalidMark && dark && light && photoResponse(dark, light);
  const notes: string[] = [];
  if (response && dark && light) {
    if (response.percent === null)
      notes.push(
        Math.abs(dark.mean) <= dark.meanRoundoff
          ? "Dark mean ≈ 0. Ratio undefined."
          : "Ratio exceeds numeric range.",
      );
    else if (dark.sigma !== null && dark.sigma >= Math.abs(dark.mean))
      notes.push("Dark σ ≥ |mean|. Ratio may be unstable.");
    if (
      dark.sourceMin !== dark.sourceMax ||
      light.sourceMin !== light.sourceMax ||
      dark.sourceMin !== light.sourceMin
    )
      notes.push("Source voltage varies.");
  }
  const overlapsMark =
    current &&
    ((dark && overlaps(current, dark)) || (light && overlaps(current, light)));
  function mark(slot: "dark" | "light") {
    const other = slot === "dark" ? light : dark;
    const saved = marks[slot];
    const label = slot === "dark" ? "dark" : "light";
    return (
      <div className="intervalMark">
        <button
          className="outline"
          type="button"
          disabled={
            !current || blocked || !!(other && overlaps(current, other))
          }
          onClick={() => setMarks({ ...marks, [slot]: current })}
        >
          {slot === "dark" ? <Moon /> : <Sun />} Set {label}
        </button>
        {saved ? (
          <>
            <span>{range(saved)}</span>
            <strong>{read(saved.mean, "A")}</strong>
          </>
        ) : (
          <span>Unassigned</span>
        )}
      </div>
    );
  }
  return (
    <section className="intervalMarks" aria-label="Photocurrent">
      <div className="between">
        <strong>Photocurrent</strong>
        <button
          type="button"
          onClick={() => setMarks({})}
          disabled={!dark && !light}
        >
          Clear regions
        </button>
      </div>
      {mark("dark")}
      {mark("light")}
      {response ? (
        <>
          <dl className="intervalResponse">
            <div>
              <dt>Light − dark</dt>
              <dd>{read(response.delta, "A")}</dd>
            </div>
            <div>
              <dt>ΔI / dark</dt>
              <dd>
                {response.percent === null
                  ? "—"
                  : valueText(response.percent, "", 5) + "%"}
              </dd>
            </div>
          </dl>
          {notes.length > 0 && <p>{notes.join(" ")}</p>}
        </>
      ) : (
        <p>
          {unresolved
            ? "Cannot locate recorded pauses on this timeline."
            : invalidMark
              ? "A saved region contains a pause. Clear or replace it."
              : blocked
                ? "Choose an interval without a recorded pause."
                : overlapsMark
                  ? "Move A and B to a separate interval for the other region."
                  : "Assign two non-overlapping intervals on this trace. Each uses the mean current."}
        </p>
      )}
    </section>
  );
}

// Mount once per trace, including between cursor selections. The popover is
// non-modal and never takes ownership of Stop or the keyboard shortcut.
export function IntervalStats({
  trace,
  pair,
  compare,
}: {
  trace: Trace;
  pair?: CursorPins;
  compare?: (id: string, a: number, b: number) => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState<IntervalResult | null>();
  const a = pair?.a,
    b = pair?.b;
  const points = trace.points;
  useEffect(() => {
    if (!open || a === undefined || b === undefined) return;
    const controller = new AbortController();
    void intervalStats(points, a, b, controller.signal).then((next) => {
      if (!controller.signal.aborted) setResult(next ?? null);
    });
    return () => controller.abort();
  }, [open, points, a, b]);
  const selected =
    a !== undefined &&
    b !== undefined &&
    result?.first === Math.min(a, b) &&
    result.last === Math.max(a, b)
      ? result
      : undefined;
  return (
    <>
      <button
        className="intervalTrigger"
        aria-label="Interval statistics"
        popoverTarget={id}
        {...tip(
          hint(
            "Interval statistics",
            "Use both A/B endpoints and every original reading between them.",
            trace.mode === "VOLT"
              ? "Assign dark and light intervals to compare mean currents."
              : undefined,
          ),
        )}
      >
        <ChartNoAxesColumn />
        <span>Stats</span>
      </button>
      <section
        className="intervalPanel"
        id={id}
        popover="auto"
        aria-label="Interval statistics"
        onToggle={(e) => {
          const shown = e.currentTarget.matches(":popover-open");
          setOpen(shown);
          if (!shown) setResult(undefined);
        }}
      >
        <div className="between intervalHeading">
          <strong>Interval statistics</strong>
          <span>#{trace.no}</span>
          {selected && (
            <button
              type="button"
              className="outline compareInterval"
              aria-label="Compare traces"
              disabled={!compare || !selected.duration || !!timingIssue(points)}
              {...tip(
                hint(
                  "Compare traces",
                  "Apply this elapsed time window to other Time traces and export statistics.",
                  !compare
                    ? "Available after acquisition and recovery."
                    : !selected.duration || timingIssue(points)
                      ? "Choose two distinct readings on a strictly increasing timeline."
                      : "Uses original readings without interpolation.",
                ),
              )}
              onClick={(event) => {
                event.currentTarget
                  .closest<HTMLElement>("[popover]")
                  ?.hidePopover();
                compare?.(trace.id, selected.first, selected.last);
              }}
            >
              Compare<span> traces</span>
            </button>
          )}

          <button
            popoverTarget={id}
            popoverTargetAction="hide"
            aria-label="Close statistics"
          >
            <X />
          </button>
        </div>
        {selected ? (
          <Metrics result={selected} trace={trace} />
        ) : (
          <p role="status">
            {b === undefined
              ? "Place both A and B on this trace to inspect an interval."
              : result === null
                ? "Cannot calculate statistics for these readings."
                : "Reading original samples…"}
          </p>
        )}
        {trace.mode === "VOLT" && <Regions current={selected} trace={trace} />}
      </section>
    </>
  );
}
