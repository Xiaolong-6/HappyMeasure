import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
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
  PlugZap,
  Power,
  Settings2,
  SlidersHorizontal,
  Unplug,
} from "lucide-react";
import {
  atLimit,
  readLabel,
  sourceLabel,
  shownSettings,
  outputLabel,
  measure,
  parts,
  source,
  statusLabel,
} from "./model";
import type { Bench } from "./useBench";
import { Spark } from "./Setup";
import { cursorValues, valueText } from "./plotMath";
import { num } from "./model";
import { plotColor } from "./PlotStatus";
import "./instrument.css";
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
        <div className="mark" aria-hidden="true">
          <svg
            viewBox="0 0 32 32"
            fill="none"
            strokeLinecap="round"
            strokeLinejoin="round"
            stroke="currentColor"
          >
            <path d="M3 19h5l4-13 6 20 4-13h6" strokeWidth="2.8" />
            <circle cx="28" cy="13" r="2.1" fill="currentColor" stroke="none" />
          </svg>
        </div>
        <span>HappyMeasure</span>
      </div>
      <button
        className="hardware"
        title={b.device?.label ?? "Instrument setup"}
        aria-label={"Instrument setup · " + (b.device?.label ?? "Disconnected")}
        onClick={() => b.open(b.outputFault ? "Recovery" : "Hardware")}
        disabled={!!b.active || b.busy || !!b.incomplete || b.outputFault}
      >
        {b.device ? <PlugZap /> : <Unplug />}
        {b.outputFault ? (
          "Disconnected"
        ) : b.verifying ? (
          "Verifying…"
        ) : !b.device ? (
          "Set up instrument"
        ) : b.device.debug ? (
          "Simulator"
        ) : (
          <span className="meterName">{b.device.label}</span>
        )}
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
function Ratio({ b }: { b: Bench }) {
  const t = b.current;
  const last = cursorValues(t, t.points.length - 1);
  const quotient = last?.r == null ? "— Ω" : valueText(last.r, "Ω");
  const [digits, unit] = quotient.split(" ");
  return (
    <div
      className="readout quotient"
      title="Calculated from the displayed trace. The source column may be a setting. Undefined when current is zero."
    >
      <label>{b.active ? "" : "Last "}V / I · calculated</label>
      <div className="digits">
        <span>{digits}</span>
        <small>{unit}</small>
      </div>
      <div className="subMeter">
        {last ? (
          <>
            Point <b>{num(t.points.length)}</b>
            {last.t != null && (
              <>
                <i />
                {valueText(last.t, "s")}
              </>
            )}
          </>
        ) : (
          "Awaiting reading"
        )}
      </div>
    </div>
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
  const draftState = b.invalid
    ? "Check setup"
    : !b.preview
      ? "Checking"
      : !b.device
        ? "Offline"
        : "Ready";
  const mini = !b.plot && !enlarge && !!t && t.points.length > 2;
  const ratio = !!t && b.plot && !enlarge;
  const instrument = b.device?.label || "Disconnected";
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
        "meter" +
        (enlarge ? " large" : "") +
        (b.outputFault ? " fault" : "") +
        (mini ? " trend" : "") +
        (ratio ? " withRatio" : "")
      }
    >
      <div className="identity">
        <div className="row tagLine">
          {t && (
            <i
              className="traceInk"
              style={{ background: plotColor(t, true) }}
            />
          )}
          <span>
            {t
              ? "Trace " + t.no
              : b.device?.debug
                ? "Simulation"
                : "Instrument"}
            {t && !t.visible ? " · hidden" : ""}
          </span>
          <em className={!t && b.invalid ? "error" : state}>
            {state === "completed" ? <CheckCircle2 /> : <i />}
            {t?.pausePending ? "Pausing" : t ? statusLabel[state] : draftState}
          </em>
        </div>
        <h1 title={t ? t.name + " · " + c.device_name : instrument}>
          {t?.name || instrument}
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
      <div className="readout sourceReading">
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
      {ratio && <Ratio b={b} />}
      {mini && (
        <div className="mini">
          <Spark fill values={t.points.slice(-160).map((p) => p[1])} />
        </div>
      )}
      <div className="meterActions">
        <button
          title={enlarge ? "Reduce" : "Enlarge"}
          aria-pressed={enlarge}
          onClick={toggle}
        >
          {enlarge ? <Minimize2 /> : <Maximize2 />}
        </button>
        <button title="Details" onClick={() => b.open("Details")}>
          <BookOpen />
        </button>
      </div>
    </section>
  );
}
