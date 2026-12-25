import { useMemo, useState } from "react";
import { Activity, TriangleAlert, Download, LocateFixed } from "lucide-react";
import { hint, tip } from "./help/tip";
import { gapText } from "./intervals";
import {
  hasSettings,
  measure,
  num,
  statusLabel,
  titleFor,
  type Trace,
} from "./model";
import { rateText, timingIssue, valueText } from "./plotMath";
import { recordedPauses, summaryCsv, type Summary } from "./sampling";
import { Seg } from "./Setup";
import { useAnalysis } from "./useAnalysis";
import type { Bench } from "./useBench";
import { Pager, pageSize } from "./AnalysisPager";
import { SweepTable } from "./SweepTable";
import "./analysis.css";

const modes = ["Time intervals", "Batch summary", "Sweep pairs"];

// Retain the recorded status and unmodified warning in exports. A routine
// Stop is expected only for a known, open-ended Time program.
function routineStop(t: Trace) {
  return (
    t.state === "stopped" &&
    !t.error &&
    !t.backupError &&
    t.warning === "Acquisition stopped before completion." &&
    hasSettings(t, "sweep_kind", "continuous_time") &&
    t.config.sweep_kind === "TIME" &&
    t.config.continuous_time
  );
}

function Intervals({
  b,
  t,
  summary,
}: {
  b: Bench;
  t: Trace;
  summary: Summary;
}) {
  const [exclude, setExclude] = useState(false);
  const all = summary.timing;
  const { events, intervals } = recordedPauses(t);
  const eventLabel =
    num(events) + (events === 1 ? " recorded pause" : " recorded pauses");
  if (!all)
    return (
      <div className="deskEmpty">
        <Activity />
        <strong>{timingIssue(t.points) ?? "Timing unavailable"}</strong>
        Choose a record with at least two strictly increasing elapsed times.
        Batch summary can still report signal statistics.
        {events > 0 && <div>{eventLabel} · Timing unavailable</div>}
      </div>
    );
  const g = exclude ? summary.unpaused : all;
  const count = exclude ? all.count - all.paused : all.count;
  return (
    <>
      <div className="deskRow">
        <strong aria-live="polite">
          {num(summary.readings)} readings · {num(count)}{" "}
          {count === 1 ? "interval" : "intervals"}
          {exclude && " retained"}
          {g && " · " + gapText(g.duration)}
        </strong>
        <span className="deskNote">
          {statusLabel[t.state]} ·{" "}
          {t.elapsedBasis?.replaceAll("_", " ") || "Time basis unknown"}
          {!events && " · " + eventLabel}
        </span>
      </div>
      {events > 0 && (
        <div className="deskRow">
          <span className="deskNote">
            {eventLabel} ·{" "}
            {intervals === undefined
              ? "Cannot locate pauses on this timeline"
              : num(all.paused) +
                (all.paused === 1
                  ? " affected interval"
                  : " affected intervals")}
          </span>
          {all.paused > 0 && (
            <label
              className="check"
              {...tip(
                hint(
                  "Exclude pause intervals",
                  "Omit whole intervals containing a recorded pause from timing statistics and Locate.",
                  "Batch summary and original readings stay unchanged.",
                ),
              )}
            >
              <input
                type="checkbox"
                checked={exclude}
                onChange={(e) => setExclude(e.target.checked)}
              />
              Exclude pause intervals
            </label>
          )}
        </div>
      )}
      {g ? (
        <GapReport b={b} t={t} g={g} key={String(exclude)} exclude={exclude} />
      ) : (
        <div className="deskEmpty" role="status">
          {all.paused === all.count
            ? "Every interval contains a recorded pause."
            : "Timing unavailable for the retained intervals."}
        </div>
      )}
      {routineStop(t) ? (
        <p>Run until stopped · Statistics cover the recorded readings.</p>
      ) : (
        (t.warning || t.error) && (
          <div className="warning">
            {[t.warning, t.error].filter(Boolean).join(" · ")}
          </div>
        )
      )}
    </>
  );
}

function GapReport({
  b,
  t,
  g,
  exclude,
}: {
  b: Bench;
  t: Trace;
  g: NonNullable<Summary["timing"]>;
  exclude: boolean;
}) {
  const [offset, set] = useState(0);
  const elapsed = t.points.elapsed;
  const metrics = [
    ["Mean rate", rateText(g.rate) + " Sa/s"],
    ["Mean interval", gapText(g.mean)],
    ["Median", gapText(g.median)],
    ["Longest", gapText(g.max)],
    ["95th percentile", gapText(g.p95)],
    ["99th percentile", gapText(g.p99)],
    ["> 2× median", num(g.over2)],
    ["> 5× median", num(g.over5)],
  ];
  return (
    <>
      <dl className="analysisMetrics">
        {metrics.map(([caption, value]) => (
          <div key={caption}>
            <dt>{caption}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <div className="deskRow">
        <b>Intervals to inspect</b>
        <Pager count={g.rights.length} offset={offset} set={set} />
      </div>
      <div className="scrollTable">
        <table className="analysisTable" aria-label="Intervals to inspect">
          <thead>
            <tr>
              <th>Readings</th>
              <th>End time</th>
              <th>Interval</th>
              <th>× median</th>
              <th>Marker</th>
              <th>Plot</th>
            </tr>
          </thead>
          <tbody>
            {Array.from(g.rights.subarray(offset, offset + pageSize), (i) => {
              const seconds = elapsed[i] - elapsed[i - 1];
              const samples = "#" + num(i) + " → #" + num(i + 1);
              const marker = [
                i === g.longest ? "Longest" : "",
                t.pauseEnds?.has(i) ? "Pause" : "",
              ]
                .filter(Boolean)
                .join(" · ");
              return (
                <tr key={i}>
                  <td>{samples}</td>
                  <td>{valueText(elapsed[i], "s", 7)}</td>
                  <td>{gapText(seconds)}</td>
                  <td>{Number((seconds / g.median).toPrecision(4))}</td>
                  <td>{marker || "—"}</td>
                  <td>
                    <button
                      className="outline"
                      aria-label={"Locate " + samples}
                      {...tip(
                        hint(
                          "Locate interval",
                          "Select this trace and zoom the Time plot to both readings.",
                          t.visible
                            ? undefined
                            : "This will show the hidden trace.",
                        ),
                      )}
                      onClick={() => b.locateInterval(i, t)}
                    >
                      <LocateFixed /> Locate
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p>
        {exclude
          ? "Shows the longest remaining interval and gaps above twice the new median. Rate uses the total duration of retained intervals."
          : "Shows the longest interval, gaps above twice the median and intervals with recorded pauses. Statistics include pauses."}{" "}
        A long interval alone cannot establish missing readings.
      </p>
    </>
  );
}

function Batch({
  b,
  rows,
  results,
  selected,
  set,
}: {
  b: Bench;
  rows: Trace[];
  results: Map<string, Summary>;
  selected: Set<string>;
  set: (s: Set<string>) => void;
}) {
  const [offset, setOffset] = useState(0);
  const [saved, save] = useState("");
  const chosen = rows.filter((t) => selected.has(t.id));
  const disabled = b.busy || !chosen.length;
  const summary = () =>
    b.guard(async () => {
      save("");
      if (
        await b.download(
          "HappyMeasure-summary.csv",
          summaryCsv(chosen, results),
        )
      )
        save(
          "Summary saved · " +
            num(chosen.length) +
            (chosen.length === 1 ? " trace" : " traces"),
        );
    }, "Files");
  return (
    <>
      <div className="deskRow">
        <div className="deskTools analysisChooser">
          <strong>
            {num(chosen.length)} of {num(rows.length)} selected
          </strong>
          <button
            className="outline"
            onClick={() => set(new Set(rows.map((t) => t.id)))}
          >
            All
          </button>
          <button
            className="outline"
            onClick={() =>
              set(new Set(rows.filter((t) => t.visible).map((t) => t.id)))
            }
            {...tip(
              hint(
                "Shown traces",
                "Select records with their visibility switch on, including those on another axis.",
              ),
            )}
          >
            Shown
          </button>
          <button className="outline" onClick={() => set(new Set())}>
            None
          </button>
        </div>
        <Pager count={rows.length} offset={offset} set={setOffset} />
      </div>
      <div className="scrollTable">
        <table
          className="analysisTable batchTable"
          aria-label="Trace statistics"
        >
          <thead>
            <tr>
              <th>Trace</th>
              <th>State</th>
              <th>Readings</th>
              <th>Mean</th>
              <th>Std. dev.</th>
              <th>Minimum</th>
              <th>Maximum</th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(offset, offset + pageSize).map((t) => {
              const report = results.get(t.id)!;
              const s = report.signal!;
              const unit = measure(t.config);
              return (
                <tr key={t.id}>
                  <td>
                    <label
                      className="check"
                      {...tip(
                        hint(
                          "Trace " + t.no,
                          t.name || t.config.device_name,
                          t.visible ? "Shown" : "Hidden",
                        ),
                      )}
                    >
                      <input
                        type="checkbox"
                        checked={selected.has(t.id)}
                        aria-label={"Include trace " + t.no}
                        onChange={(e) => {
                          const next = new Set(selected);
                          if (e.target.checked) next.add(t.id);
                          else next.delete(t.id);
                          set(next);
                        }}
                      />
                      <b>#{t.no}</b>
                      <span>{t.name || t.config.device_name}</span>
                    </label>
                  </td>
                  <td
                    {...tip(
                      t.error || t.warning
                        ? hint(
                            "Trace " + t.no,
                            [t.error, t.warning].filter(Boolean).join(" · "),
                          )
                        : undefined,
                    )}
                  >
                    {statusLabel[t.state]}
                    {!routineStop(t) && (t.warning || t.error) && (
                      <TriangleAlert aria-label="Trace warning" />
                    )}
                  </td>
                  <td>{num(report.readings)}</td>
                  {[s.mean, s.sigma, s.min, s.max].map((n, i) => (
                    <td key={i}>{valueText(n, unit, 5)}</td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p>
        Statistics use every signed reading in each record. Standard deviation
        uses the full population. Summary CSV includes interval statistics where
        timestamps permit. Only Readings CSV saves the original measurements.
      </p>
      <div className="deskRow">
        <span className="deskNote" role="status">
          {saved}
        </span>
        <div className="deskActions">
          <button
            className="outline"
            disabled={disabled}
            onClick={() => void b.csv(chosen)}
            {...tip(
              hint(
                "Readings CSV",
                "Save all original samples from the checked traces in one measurement file.",
              ),
            )}
          >
            <Download />
            Readings CSV…
          </button>
          <button
            className="primary"
            disabled={disabled}
            onClick={() => void summary()}
            {...tip(
              hint(
                "Summary CSV",
                "Save one row per checked trace. Outstanding backup warnings remain in place.",
              ),
            )}
          >
            <Download />
            Summary CSV…
          </button>
        </div>
      </div>
    </>
  );
}

function Reports({
  b,
  rows,
  startBatch,
}: {
  b: Bench;
  rows: Trace[];
  startBatch: boolean;
}) {
  const [mode, chooseMode] = useState(modes[startBatch ? 1 : 0]);
  const [target, choose] = useState(b.current?.id);
  const [selected, set] = useState(() => new Set(rows.map((t) => t.id)));
  const batch = mode === modes[1];
  const pairs = mode === modes[2];
  const [sweepId, chooseSweep] = useState(() => {
    const usable = (t: Trace) => t.config.sweep_kind !== "TIME";
    return (
      rows.find((t) => t.id === target && usable(t)) ??
      rows.find((t) => usable(t) && t.config.hysteresis) ??
      rows.find(usable)
    )?.id;
  });
  const t = rows.find((t) => t.id === (pairs ? sweepId : target)) ?? rows[0];
  const source = useMemo(
    () => (batch ? rows : pairs ? [] : [t]),
    [rows, batch, pairs, t],
  );
  const report = useAnalysis(source, batch);
  return (
    <>
      <div className="deskRow analysisModes">
        <Seg labels={modes} value={mode} set={chooseMode} />
        {!batch && (
          <select
            aria-label={pairs ? "Sweep trace" : "Timing trace"}
            value={t.id}
            onChange={(e) => (pairs ? chooseSweep : choose)(e.target.value)}
          >
            {rows.map((r) => (
              <option key={r.id} value={r.id}>
                #{r.no} ·{" "}
                {hasSettings(r, "sweep_kind")
                  ? titleFor(r.config)
                  : "Unknown program"}{" "}
                · {r.name || r.config.device_name}
                {r.visible ? "" : " · Hidden"}
              </option>
            ))}
          </select>
        )}
        {batch && (
          <span className="deskNote">
            Select records independently of the plot.
          </span>
        )}
      </div>
      {pairs ? (
        <SweepTable key={t.id} b={b} t={t} />
      ) : report?.error ? (
        <div className="warning" role="alert">
          {report.error}
        </div>
      ) : !report?.results ? (
        <div className="deskEmpty" role="status">
          Analyzing trace {num((report?.done ?? 0) + 1)} of {num(source.length)}
          …
        </div>
      ) : batch ? (
        <Batch
          b={b}
          rows={rows}
          results={report.results}
          selected={selected}
          set={set}
        />
      ) : (
        <Intervals b={b} t={t} key={t.id} summary={report.results.get(t.id)!} />
      )}
      {b.runs.length > rows.length && (
        <p>Empty traces and traces awaiting recovery are excluded.</p>
      )}
    </>
  );
}

export function Analysis({ b, batch = false }: { b: Bench; batch?: boolean }) {
  const rows = useMemo(
    () =>
      b.runs.filter(
        (t) => t.points.length && !t.recovering && t.id !== b.incomplete?.id,
      ),
    [b.runs, b.incomplete],
  );
  if (b.active || b.starting)
    return <p>Wait for the measurement to finish before analyzing records.</p>;
  if (!rows.length)
    return (
      <div className="deskEmpty">
        <Activity />
        <strong>No readings to analyze</strong>Measure, restore or import a
        trace. Recover any incomplete display first.
      </div>
    );
  return <Reports b={b} rows={rows} startBatch={batch} />;
}
