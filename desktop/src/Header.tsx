import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  Activity,
  ShieldAlert,
  RefreshCcw,
  BookOpen,
  ChartSpline,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  History,
  Info,
  Maximize2,
  Minimize2,
  Monitor,
  PanelLeft,
  Pause,
  Play,
  PlugZap,
  Power,
  Settings2,
  SlidersHorizontal,
  Square,
  Unplug,
} from "lucide-react";
import {
  estimate,
  atLimit,
  readLabel,
  sourceLabel,
  programEnd,
  shownSettings,
  outputLabel,
  fmt,
  measure,
  num,
  parts,
  source,
  span,
  statusLabel,
  titleFor,
} from "./model";
import type { Bench } from "./useBench";
import { Spark } from "./Setup";
const actions = [
  ["Plot", ChartSpline],
  ["Setup", PanelLeft],
  ["Presets", SlidersHorizontal],
  ["Front panel", Monitor],
  ["Restore", History],
  ["Log", ClipboardList],
  ["Settings", Settings2],
  ["About", Info],
] as const;
import { openPanel } from "./panel";
function Commands({ b }: { b: Bench }) {
  const host = useRef<HTMLDivElement>(null),
    probe = useRef<HTMLDivElement>(null);
  const [n, setN] = useState(actions.length as number),
    [more, show] = useState(false);
  useLayoutEffect(() => {
    const fit = () => {
      const available = host.current!.clientWidth;
      const widths = Array.from(
        probe.current!.children,
        (x) => x.getBoundingClientRect().width,
      );
      const button = widths.pop()!;
      let total = widths.reduce((x, y) => x + y, 0);
      if (total > available) {
        total += button;
        while (widths.length && total > available) total -= widths.pop()!;
      }
      setN(widths.length);
      show(false);
    };
    const obs = new ResizeObserver(fit);
    obs.observe(host.current!);
    obs.observe(probe.current!);
    fit();
    return () => obs.disconnect();
  }, []);
  useEffect(() => {
    const out = (e: PointerEvent) => {
      if (!host.current?.contains(e.target as Node)) show(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (more && event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        show(false);
      }
    };
    document.addEventListener("pointerdown", out);
    document.addEventListener("keydown", escape, true);
    return () => {
      document.removeEventListener("pointerdown", out);
      document.removeEventListener("keydown", escape, true);
    };
  }, [more]);
  function act(k: string) {
    show(false);
    if (k === "Front panel") {
      void openPanel().catch(b.error);
      return;
    }
    if (k === "Plot") {
      b.setPlot(true);
      b.setSetup(false);
      return;
    }
    if (k === "Setup") {
      b.setSetup(!b.setup);
      b.setPlot(true);
      return;
    }
    b.open(k);
  }
  const list = actions.map(([key, Icon]) => (
    <button
      key={key}
      className={
        (key === "Setup" && b.setup) || (key === "Plot" && !b.setup)
          ? "selected"
          : ""
      }
      disabled={!!b.active && ["Presets", "Settings", "Restore"].includes(key)}
      onClick={() => act(key)}
    >
      <Icon />
      {key}
    </button>
  ));
  const trigger = (
    <button aria-expanded={more} onClick={() => show(!more)}>
      More{more ? <ChevronUp /> : <ChevronDown />}
    </button>
  );
  return (
    <div
      ref={host}
      className="commands"
      onKeyDown={(e) => {
        if (e.key === "Escape") show(false);
      }}
    >
      <div ref={probe} aria-hidden="true" inert className="measureNav">
        {list}
        {trigger}
      </div>
      {list.slice(0, n)}
      {n < list.length && trigger}
      {more && <div className="menu">{list.slice(n)}</div>}
    </div>
  );
}
export function Header({ b }: { b: Bench }) {
  return (
    <header>
      <div
        className="brand"
        title={
          b.info.version ? `HappyMeasure ${b.info.version}` : "HappyMeasure"
        }
      >
        <div className="mark">
          <Activity />
        </div>
        <span>HappyMeasure</span>
      </div>
      <button
        className="hardware"
        title="Hardware"
        aria-label="Hardware"
        onClick={() => b.open(b.outputFault ? "Recovery" : "Hardware")}
        disabled={!!b.active || b.busy || !!b.incomplete || b.outputFault}
      >
        {b.device ? <PlugZap /> : <Unplug />}
        {b.outputFault
          ? "Disconnected"
          : !b.device
            ? "Connect"
            : b.device.debug
              ? "Simulator"
              : b.config.port}
        <ChevronDown />
      </button>
      <button
        className={
          "output " +
          (b.output === true ? "on" : b.output === null ? "unknown" : "")
        }
        title="Output command status. Verify at the instrument."
        onClick={() => b.open(b.outputFault ? "Recovery" : "Front panel")}
      >
        <Power />
        Output{" "}
        {outputLabel(b.output, b.verified, !!b.device?.debug).toLowerCase()}
      </button>
      <Commands b={b} />
    </header>
  );
}
function Digits({ n, u }: { n?: number; u: string }) {
  const [digits, unit] = parts(n ?? NaN, u, true);
  return (
    <div className="digits">
      <span>{digits}</span>
      <small>{unit}</small>
    </div>
  );
}
export function Meter({
  b,
  enlarge,
  toggle,
}: {
  b: Bench;
  enlarge: boolean;
  toggle: () => void;
}) {
  const t = b.current,
    c = t?.config ?? b.config,
    pt = t?.points.at(-1),
    state = t?.state ?? "idle";
  const live = !!b.active;
  const prefix = live ? "" : t && pt ? "Last " : "";
  const first = !t && b.preview?.values[0];
  const lastAtLimit = t && atLimit(t);
  const {
    range: [rangeName, rangeValue],
    route,
    program,
    limit,
  } = shownSettings(c, t);
  return (
    <section
      className={
        "meter " + (enlarge ? "large" : "") + (b.outputFault ? " fault" : "")
      }
    >
      <div className="identity">
        <div className="row tagLine">
          <span>
            {t ? "Trace " + t.no : "Next run"}
            {t && !t.visible ? " · hidden" : ""}
          </span>
          <em className={state}>
            {state === "completed" ? <CheckCircle2 /> : <i />}
            {t?.pausePending ? "Pausing" : statusLabel[state]}
          </em>
        </div>
        <h1 title={t ? t.name + " · " + c.device_name : c.device_name}>
          {t?.name || c.device_name}
        </h1>
        <div className="subMeter">
          <span>{program}</span>
          <i />
          <span className="direction">
            {source(c)} → {measure(c)}
          </span>
          <i />
          {route}
        </div>
      </div>
      <div className="readout">
        <label>
          {prefix}
          {sourceLabel(c, t)}
        </label>
        <Digits
          n={pt?.[0] ?? (typeof first === "number" ? first : undefined)}
          u={source(c)}
        />
        <div className="subMeter">
          Limit set <b>{limit}</b>
        </div>
      </div>
      <div className="readout measured">
        <label>
          {prefix}
          {readLabel(c, t)}
        </label>
        <Digits n={pt?.[1]} u={measure(c)} />
        <div className="subMeter">
          {lastAtLimit ? (
            <b
              className="threshold"
              title="The reading is at or above the setting. No trip flag is reported."
            >
              Reading ≥ limit
            </b>
          ) : (
            <>
              {rangeName} <b>{rangeValue}</b>
            </>
          )}
          {t && !c.debug && !t.configIssue && (
            <span className="tripStatus">· Trip unknown</span>
          )}
        </div>
      </div>
      {!enlarge && (
        <div className="mini">
          {t && t.points.length > 2 ? (
            <Spark fill values={t.points.slice(-160).map((p) => p[1])} />
          ) : (
            <span />
          )}
        </div>
      )}
      <div className="meterActions">
        <button title={enlarge ? "Reduce" : "Enlarge"} onClick={toggle}>
          {enlarge ? <Minimize2 /> : <Maximize2 />}
        </button>
        <button title="Details" onClick={() => b.open("Details")}>
          <BookOpen />
        </button>
      </div>
    </section>
  );
}
export function Footer({ b }: { b: Bench }) {
  const t = b.current,
    live = !!b.active,
    c = live ? t.config : b.config,
    paused = live && t.state === "paused";
  const total = live ? t.total : b.preview?.total,
    n = live ? t.points.length : 0;
  const last = programEnd(c, live ? t?.plan : b.preview);
  const pct = live
    ? total
      ? n / total
      : c.sweep_kind === "TIME" && !c.continuous_time
        ? (t.activeElapsedS ?? t.points.at(-1)?.[2] ?? 0) / c.duration_s
        : 0
    : 0;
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
      {live && (
        <div className="progress">
          <div style={{ width: Math.min(100, pct * 100) + "%" }} />
        </div>
      )}
      <div className="next">
        <label>
          {!live
            ? "Next run"
            : t.state === "stopping"
              ? "Stopping"
              : t.pausePending
                ? "Pausing…"
                : paused
                  ? b.output === true
                    ? "Paused · bias held"
                    : b.output === false
                      ? "Paused · off"
                      : "Paused · check output"
                  : b.output === null && !n
                    ? "Preparing"
                    : "Acquiring"}
        </label>
        <b>{c.device_name}</b>
      </div>
      <div className="summary">
        <b>
          {titleFor(c)}
          <i />
          {last ? fmt(c.start, source(c)) + " → " + last : span(c)}
        </b>
        <span>
          Limit {fmt(c.compliance, measure(c))}
          <i />
          {live
            ? num(n) + (total ? " / " + num(total) : "") + " pts"
            : total
              ? num(total) + " pts"
              : c.fast_acquisition
                ? "Fast"
                : c.continuous_time
                  ? "Continuous"
                  : "—"}
          <i />
          {live
            ? (t.points.at(-1)?.[2] ?? 0).toFixed(2) + " s"
            : estimate(c, total ?? null)}
        </span>
      </div>
      <div className="runActions">
        <button
          className="start"
          onClick={() => (b.device ? void b.start() : b.open("Hardware"))}
          disabled={live || b.busy || !!(b.device && (!b.preview || b.invalid))}
        >
          {b.device ? <Play fill="currentColor" /> : <PlugZap />}
          {b.device ? "Start" : "Connect"}
        </button>
        <button
          className="pause"
          disabled={!live || t?.pausePending || t?.state === "stopping"}
          onClick={() => b.control(paused ? "resume" : "pause")}
        >
          {paused ? <Play /> : <Pause fill="currentColor" />}
          {paused ? "Resume" : "Pause"}
        </button>
        <button
          className="stop"
          title="Stop (Esc in main view)"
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
