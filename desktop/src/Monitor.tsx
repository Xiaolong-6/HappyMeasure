import { useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ChevronRight,
  ShieldAlert,
  Radio,
} from "lucide-react";
import {
  atLimit,
  fmt,
  num,
  shownSettings,
  source,
  span,
  titleFor,
  type Trace,
} from "./model";
import { sampleRate, timingIssue } from "./plotMath";
import { Setup } from "./Setup";
import type { Bench } from "./useBench";

// Rows are immutable once appended. A 150 ms poll should touch only new rows.
const intervals = new WeakMap<Trace["points"], { next: number; max: number }>();
function longestInterval(t: Trace) {
  const p = t.points;
  if (p.length < 2 || timingIssue(p)) return;
  let stats = intervals.get(p);
  if (!stats || stats.next > p.length) {
    stats = { next: 1, max: 0 };
    intervals.set(p, stats);
  }
  const times = p.elapsed;
  while (stats.next < p.length) {
    const i = stats.next++;
    stats.max = Math.max(stats.max, times[i] - times[i - 1]);
  }
  return stats.max;
}
function Monitor({
  b,
  inspect,
  wide,
}: {
  b: Bench;
  inspect: () => void;
  wide: boolean;
}) {
  const t = b.current,
    c = t.config,
    { route, limit, range } = shownSettings(c, t);
  const n = t.points.length,
    last = t.points.at(-1),
    hz = sampleRate(t.points),
    gap = longestInterval(t);
  const timed = c.sweep_kind === "TIME";
  const percent = t.total
    ? n / t.total
    : timed && !c.continuous_time
      ? (t.activeElapsedS ?? 0) / c.duration_s
      : null;
  const values = [
    ["Program", titleFor(c)],
    [timed ? "Bias" : "Requested", span(c)],
    ["Wiring", route],
    ["Limit set", limit],
    [range[0], range[1]],
  ];
  const live = t.state === "running" && !t.pausePending && b.output === true;
  return (
    <aside className={"monitor" + (wide ? " wide" : "")}>
      <div className="between">
        <strong>Monitor</strong>
        <button onClick={inspect} className="inspect">
          View setup <ChevronRight />
        </button>
      </div>
      <div className="sampleStats">
        <div className="between">
          <label>Readings</label>
          <span>
            {t.total
              ? "of " + num(t.total)
              : timed && !c.continuous_time
                ? fmt(c.duration_s, "s") + " run"
                : "Continuous"}
          </span>
        </div>
        <div className="between">
          <b>{num(n)}</b>
          <span>
            {percent !== null
              ? Math.min(percent * 100, 100).toFixed(1) + "%"
              : ""}
          </span>
        </div>
        {percent !== null && (
          <progress aria-label="Measurement progress" max={1} value={percent} />
        )}
        <dl>
          <div>
            <dt>Elapsed</dt>
            <dd>{last ? last[2].toFixed(2) + " s" : "—"}</dd>
          </div>
          <div>
            <dt>Mean rate</dt>
            <dd>{hz === null ? "—" : hz.toFixed(1) + " Sa/s"}</dd>
          </div>
          <div title="Largest gap between received readings, including pauses">
            <dt>Longest interval</dt>
            <dd>
              {gap === undefined
                ? "—"
                : gap >= 1
                  ? gap.toFixed(3) + " s"
                  : (gap * 1e3).toFixed(2) + " ms"}
            </dd>
          </div>
        </dl>
        <small>Elapsed time and intervals include pauses.</small>
      </div>
      <div className="between">
        <strong>Active settings</strong>
        <Radio className={live ? "transmitting" : ""} aria-hidden />
      </div>
      <dl>
        {values.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      {atLimit(t) && (
        <div className="atLimit">
          <AlertTriangle />
          Last reading at or above the set limit.
        </div>
      )}
      <p>
        {c.debug ? "Simulated readings" : "Trip status unavailable"} ·{" "}
        {b.settings.autoBackup ? "Backup on finish" : "Auto backup off"}
      </p>
      {t.range?.warning && <p className="warning">{t.range.warning}</p>}
      {t.plan?.min != null &&
        t.plan?.max != null &&
        c.sweep_kind === "ADAPTIVE" && (
          <p>
            Planned bounds　{fmt(t.plan.min, source(c))} –{" "}
            {fmt(t.plan.max, source(c))}
          </p>
        )}
    </aside>
  );
}

function OutputReview({ b }: { b: Bench }) {
  return (
    <aside className="monitor recoveryGuide">
      <ShieldAlert />
      <h2>Check physical output</h2>
      <p>
        The last shutdown could not be verified. Treat the output as live until
        you check the instrument.
      </p>
      {b.recovery.outputAlert.includes("out of sync") && (
        <p>
          Serial replies arrived out of sequence. A delayed reading cannot
          confirm shutdown.
        </p>
      )}
      <div className="rule" />
      <strong>After checking</strong>
      <p>
        Record the manual check only if the instrument shows output off.
        Reconnect separately to run again.
      </p>
      <button className="outline" onClick={() => b.open("Log")}>
        View log
      </button>
    </aside>
  );
}

export function SetupSlot({
  b,
  wide,
  toggle,
}: {
  b: Bench;
  wide: boolean;
  toggle: () => void;
}) {
  const [inspect, setInspect] = useState("");
  const review = b.outputFault && !b.active;
  const monitor = !!b.active && inspect !== b.active;
  return (
    <>
      {review ? (
        <OutputReview b={b} />
      ) : monitor ? (
        <Monitor b={b} inspect={() => setInspect(b.active)} wide={wide} />
      ) : null}
      <div
        className={"setupSlot" + (wide ? " wide" : "")}
        hidden={review || monitor}
      >
        {b.active && (
          <button className="returnMonitor" onClick={() => setInspect("")}>
            <ArrowLeft />
            Back to monitor
          </button>
        )}
        <Setup b={b} wide={wide} toggle={toggle} />
      </div>
    </>
  );
}
