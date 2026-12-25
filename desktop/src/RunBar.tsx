import { tip } from "./help/tip";
import { runHelp, startHelp, pauseHelp, stopHelp } from "./help/actions";
import {
  Activity,
  Timer,
  Pause,
  Play,
  RefreshCcw,
  ShieldAlert,
  Square,
} from "lucide-react";
import {
  estimate,
  fmt,
  measure,
  num,
  stepEndpoint,
  source,
  span,
  titleFor,
} from "./model";
import type { Bench } from "./useBench";
import { rateText, sampleRate } from "./plotMath";
import { rateTip } from "./help/analysis";

function DraftSummary({ b }: { b: Bench }) {
  const c = b.config,
    total = b.preview?.total;
  const end = stepEndpoint(c, b.preview);
  const target =
    end == null
      ? span(c)
      : fmt(c.start, source(c)) +
        (c.hysteresis ? " ⇄ " : " → ") +
        fmt(end, source(c));
  const label = titleFor(c) + " · " + target;
  const schedule = [
    total && !(total === 1 && c.sweep_kind === "TIME" && !c.fast_acquisition)
      ? num(total) + " pts"
      : "",
    estimate(c, total ?? null, b.preview?.lastScheduledS),
  ]
    .filter(Boolean)
    .join(" · ");
  if (b.invalid)
    return (
      <div className="summary invalidDraft">
        <b>Check setup before starting</b>
        <span title={b.invalid}>{b.invalid}</span>
      </div>
    );
  return (
    <div className="summary programSummary">
      <div>
        <Activity aria-hidden />
        <b title={label}>{label}</b>
      </div>
      <div>
        <label>Limit</label>
        <b>{fmt(c.compliance, measure(c))}</b>
      </div>
      <div>
        <Timer aria-hidden />
        <b title={b.preview ? schedule : undefined}>
          {b.preview ? schedule : "Checking…"}
        </b>
      </div>
    </div>
  );
}

function ActiveSummary({ b }: { b: Bench }) {
  const t = b.current,
    c = t.config,
    n = t.points.length;
  const seconds = t.activeElapsedS;
  const hz = sampleRate(t.points);
  const rate = (hz === null ? "—" : rateText(hz)) + " Sa/s";
  const duration =
    c.sweep_kind === "TIME" && !c.continuous_time ? c.duration_s : null;
  const attempted =
    n + (t.readings?.overflow ?? 0) + (t.readings?.invalid ?? 0);
  const fraction = t.total
    ? attempted / t.total
    : duration && seconds != null
      ? seconds / duration
      : null;
  const remaining = t.total
    ? num(Math.max(0, t.total - attempted)) + " pts left"
    : duration && seconds != null
      ? Math.max(0, duration - seconds).toFixed(1) + " s left"
      : c.continuous_time
        ? "Until stopped"
        : "—";
  const phase =
    t.state === "stopping"
      ? "Stopping"
      : t.pausePending
        ? "Pausing…"
        : t.state === "paused"
          ? b.output === true
            ? "Paused · bias held"
            : b.output === false
              ? "Paused · off"
              : "Paused · check output"
          : b.output === null && !n
            ? "Preparing"
            : "Acquiring";
  return (
    <>
      <div className={"next" + (t.state === "paused" ? " onHold" : "")}>
        <label>{phase}</label>
        <b>{seconds == null ? "—" : seconds.toFixed(2) + " s active"}</b>
      </div>
      <div {...tip(runHelp.progress)} className="summary liveProgress">
        <div className="between">
          <b>{remaining}</b>
          {fraction !== null && (
            <b>{(100 * Math.min(1, fraction)).toFixed(1)}%</b>
          )}
        </div>
        {fraction !== null && (
          <progress
            aria-label="Measurement progress"
            max={1}
            value={Math.min(1, fraction)}
          />
        )}
      </div>
      <div
        className="liveReadings"
        {...tip(rateTip(num(n) + " pts · " + rate, hz !== null))}
      >
        <b>{num(n)} pts</b>
        <span>{rate}</span>
      </div>
    </>
  );
}

export function Footer({ b }: { b: Bench }) {
  const t = b.current,
    live = !!b.active,
    paused = live && t.state === "paused";
  if (b.starting)
    return (
      <footer className="blockedFooter" role="status">
        <ShieldAlert />
        <div className="summary">
          <b>Awaiting instrument confirmation</b>
          <span>Output unknown. Check the instrument. Stop is available.</span>
        </div>
        <div className="runActions">
          <button
            {...tip(stopHelp({ mainView: true, active: true, pending: true }))}
            className="stop"
            onClick={() => b.control("stop")}
          >
            <Square fill="currentColor" />
            Stop
          </button>
        </div>
      </footer>
    );
  if (!live && (b.outputFault || b.incomplete)) {
    const fault = b.outputFault;
    return (
      <footer className="blockedFooter" role="alert">
        <ShieldAlert />
        <div className="summary">
          <b>
            {fault
              ? "Output unconfirmed"
              : "Incomplete trace · " + b.incomplete?.no}
          </b>
          <span>
            {fault
              ? "Check the instrument before reconnecting."
              : "Verify output and recover remaining readings before reconnecting."}
          </span>
        </div>
        <div className="runActions">
          <button
            {...tip(fault ? runHelp.review : runHelp.recover)}
            className="danger reviewAction"
            disabled={b.busy}
            onClick={() => (fault ? b.open("Recovery") : void b.retrySync())}
          >
            {fault ? <ShieldAlert /> : <RefreshCcw />}
            {fault ? "Review shutdown" : "Recover trace"}
          </button>
        </div>
      </footer>
    );
  }

  return (
    <footer>
      {live ? (
        <ActiveSummary b={b} />
      ) : (
        <>
          <div className="next">
            <label>Next run</label>
            <b title={b.config.device_name}>{b.config.device_name}</b>
            {b.config.operator.trim() && (
              <span className="nextComment" title={b.config.operator}>
                {b.config.operator}
              </span>
            )}
          </div>
          <DraftSummary b={b} />
        </>
      )}
      <div className="runActions">
        <button
          className="start"
          onClick={() => void b.start()}
          disabled={live || b.busy || !b.device || !b.preview || !!b.invalid}
          {...tip(
            startHelp({
              live,
              busy: b.busy,
              configured: !!b.preview,
              invalid: b.invalid,
              simulation: b.device?.debug,
            }),
          )}
        >
          <Play fill="currentColor" /> Start
        </button>
        <button
          {...tip(
            pauseHelp(
              paused,
              !live
                ? "Available during a run."
                : t?.pausePending
                  ? "Waiting for the engine to acknowledge Pause."
                  : t?.state === "stopping"
                    ? "Stop is already pending."
                    : undefined,
            ),
          )}
          className="pause"
          disabled={!live || t?.pausePending || t?.state === "stopping"}
          onClick={() => b.control(paused ? "resume" : "pause")}
        >
          {paused ? <Play /> : <Pause fill="currentColor" />}
          {paused ? "Resume" : "Pause"}
        </button>
        <button
          className="stop"
          {...tip(stopHelp({ mainView: true, active: live }))}
          disabled={!live}
          onClick={() => b.control("stop")}
        >
          <Square fill="currentColor" />
          Stop
        </button>
      </div>
    </footer>
  );
}
