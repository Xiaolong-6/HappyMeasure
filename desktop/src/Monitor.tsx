import { nplcHelp } from "./help/measurement";
import { tip } from "./help/tip";
import {
  commandHelp,
  monitorHelp,
  settingsHelp,
  headerHelp,
} from "./help/actions";
import { useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ChevronRight,
  ShieldAlert,
  Activity,
  HardDrive,
  Timer,
} from "lucide-react";
import { atLimit, fmt, measure, num, source, span } from "./model";
import { rateText, sampleRate, timingIssue, valueText } from "./plotMath";
import { Setup } from "./Setup";
import type { Bench } from "./useBench";

import { intervals, gapText, recentSignal } from "./intervals";
import { IntervalLocator } from "./IntervalLocator";

function TimingChart({
  stats,
}: {
  stats: NonNullable<ReturnType<typeof intervals>>;
}) {
  const n = stats.recent.length;
  const path = stats.recent
    .map(
      (gap, i) =>
        "M" + (i + 0.5) + " 50V" + (50 - (gap / stats.peak) * 49).toFixed(2),
    )
    .join("");
  return (
    <figure {...tip(monitorHelp.chart)} className="timingChart">
      <figcaption className="between">
        <span>
          Last {num(n)} {n === 1 ? "interval" : "intervals"}
        </span>
        <span>Peak {gapText(stats.peak)}</span>
      </figcaption>
      <svg
        viewBox={"0 0 " + n + " 50"}
        preserveAspectRatio="none"
        role="img"
        aria-label={
          "Sample intervals in order, from zero to " + gapText(stats.peak)
        }
      >
        <path d={path} stroke="currentColor" fill="none" strokeWidth={0.75} />
      </svg>
    </figure>
  );
}

function Signal({ b }: { b: Bench }) {
  const t = b.current;
  const s = recentSignal(t.points);
  if (!s) return null;
  const unit = measure(t.config);
  const label = (n: number) => (Number.isFinite(n) ? valueText(n, unit) : "—");
  return (
    <section className="signalStats">
      <strong className="row">
        <Activity aria-hidden />
        {unit === "A" ? "Current" : "Voltage"} · last {s.count}{" "}
        {s.count === 1 ? "reading" : "readings"}
      </strong>
      <dl>
        <div {...tip(monitorHelp.mean)}>
          <dt>Mean</dt>
          <dd>{label(s.mean)}</dd>
        </div>
        <div {...tip(monitorHelp.sigma)}>
          <dt>Std. deviation (σ)</dt>
          <dd>{s.count > 1 ? label(s.sigma) : "—"}</dd>
        </div>
        <div {...tip(monitorHelp.span)}>
          <dt>Peak to peak</dt>
          <dd>{s.count > 1 ? label(s.span) : "—"}</dd>
        </div>
      </dl>
    </section>
  );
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
    last = t.points.at(-1),
    hz = sampleRate(t.points),
    gaps = hz === null ? undefined : intervals(t.points);
  const timed = c.sweep_kind === "TIME";
  return (
    <aside className={"monitor" + (wide ? " wide" : "")}>
      <div className="between">
        <strong>Monitor</strong>
        <button
          onClick={inspect}
          {...tip(monitorHelp.inspect)}
          className="inspect"
        >
          View setup <ChevronRight />
        </button>
      </div>
      <div className="sampleSummary between">
        <div {...tip(monitorHelp.readings)}>
          <label>Readings</label>
          <b>{num(t.points.length)}</b>
        </div>
        <div {...tip(monitorHelp.rate)}>
          <label>Mean rate</label>
          <b>
            {hz === null ? "—" : rateText(hz)} <small>Sa/s</small>
          </b>
        </div>
      </div>
      {t.checkpoint && (
        <div className="diskProgress" {...tip(monitorHelp.checkpoint)}>
          <HardDrive aria-hidden />
          <span>
            <b>{num(t.checkpoint.saved)}</b> saved
          </span>
          <span>
            <b>{num(t.checkpoint.pending)}</b> pending
          </span>
          {t.checkpoint.ageS != null && (
            <span>{t.checkpoint.ageS.toFixed(1)} s ago</span>
          )}
        </div>
      )}
      <section className="sampleStats">
        <dl>
          <div>
            <dt>Elapsed</dt>
            <dd>{last ? last[2].toFixed(2) + " s" : "—"}</dd>
          </div>
          <div {...tip(monitorHelp.latest)}>
            <dt>Latest interval</dt>
            <dd>{gapText(gaps?.recent.at(-1))}</dd>
          </div>
          <div {...tip(monitorHelp.longest)}>
            <dt>Longest interval</dt>
            <dd>
              <IntervalLocator b={b} compact />
            </dd>
          </div>
        </dl>
        {gaps && <TimingChart stats={gaps} />}
        <p>
          {timingIssue(t.points) ??
            "Elapsed time and intervals include pauses."}
        </p>
      </section>
      {timed && <Signal b={b} />}
      <strong className="row">
        <Timer aria-hidden />
        Active program
      </strong>
      <dl>
        <div>
          <dt>{timed ? "Bias" : "Requested"}</dt>
          <dd>{span(c)}</dd>
        </div>
        {timed && (
          <div>
            <dt>
              {t.plan?.lastScheduledS == null ? "Duration" : "Last scheduled"}
            </dt>
            <dd>
              {c.continuous_time
                ? "Until stopped"
                : fmt(t.plan?.lastScheduledS ?? c.duration_s, "s")}
            </dd>
          </div>
        )}
        {timed && (
          <div>
            <dt>Interval</dt>
            <dd>
              {c.fast_acquisition
                ? "As fast as possible"
                : fmt(c.interval_s, "s")}
            </dd>
          </div>
        )}
        <div {...tip(nplcHelp(c.nplc, timed && c.fast_acquisition))}>
          <dt>Integration set</dt>
          <dd>{c.nplc} NPLC</dd>
        </div>
        <div {...tip(settingsHelp.backup)}>
          <dt>Automatic backup</dt>
          <dd>
            {t.checkpoint
              ? "Time batches + final"
              : b.settings.autoBackup
                ? "On finish"
                : "Off"}
          </dd>
        </div>
      </dl>
      {atLimit(t) && (
        <div {...tip(headerHelp.limit)} className="atLimit">
          <AlertTriangle />
          Last reading at or above the set limit.
        </div>
      )}
      {!c.debug && <p>Trip status unavailable</p>}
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
      <button
        className="outline"
        {...tip(commandHelp("Log"))}
        onClick={() => b.open("Log")}
      >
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
          <button
            {...tip(monitorHelp.back)}
            className="returnMonitor"
            onClick={() => setInspect("")}
          >
            <ArrowLeft />
            Back to monitor
          </button>
        )}
        <Setup b={b} wide={wide} toggle={toggle} />
      </div>
    </>
  );
}
