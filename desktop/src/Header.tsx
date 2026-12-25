import { tip } from "./help/tip";
import { commandHelp, headerHelp } from "./help/actions";
import mark from "./happymeasure.svg";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  BookOpen,
  Download,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Maximize2,
  Minimize2,
  ExternalLink,
  PlugZap,
  Search,
  Power,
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
import { plotColor } from "./plotLegend";
import { canAdjustRange, MeterRange } from "./CurrentRange";
import { openPanel } from "./panel";
import "./instrument.css";
import { actions, needsIdle } from "./menuPages";
function Commands({ b }: { b: Bench }) {
  const overflow = useRef<HTMLButtonElement>(null),
    host = useRef<HTMLDivElement>(null),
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
        if (host.current?.contains(document.activeElement))
          overflow.current?.focus({ preventScroll: true });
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
  useEffect(() => {
    if (b.modal) show(false);
  }, [b.modal]);
  const setupVisible = b.setup && !b.plotFocus;
  function act(k: string) {
    // Give native dialog focus restoration a stable target. A command in
    // More is removed from the DOM as the dialog opens.
    if (more) overflow.current?.focus({ preventScroll: true });
    show(false);
    if (k === "Plot") {
      b.setPlot(true);
      b.setSetup(false);
      return;
    }
    if (k === "Setup") {
      b.setSetup(!setupVisible);
      b.setPlot(true);
      return;
    }
    b.open(k);
  }
  const running = !!b.active || !!b.starting;
  const list = actions.map(([key, Icon]) => {
    const locked = running && needsIdle(key);
    return (
      <button
        key={key}
        className={
          (key === "Setup" && setupVisible) || (key === "Plot" && !setupVisible)
            ? "selected"
            : ""
        }
        aria-pressed={
          key === "Setup"
            ? setupVisible
            : key === "Plot"
              ? !setupVisible
              : undefined
        }
        aria-haspopup={key === "Plot" || key === "Setup" ? undefined : "dialog"}
        disabled={locked}
        {...tip(commandHelp(key, running, locked))}
        onClick={() => act(key)}
      >
        <Icon />
        {key}
      </button>
    );
  });
  const trigger = (measuring = false) => (
    <button
      ref={measuring ? undefined : overflow}
      {...tip(headerHelp.more)}
      aria-expanded={more}
      onClick={() => show(!more)}
    >
      More{more ? <ChevronUp /> : <ChevronDown />}
    </button>
  );
  return (
    <div
      ref={host}
      className="commands"
      onKeyDown={(e) => {
        if (!more || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
        const buttons = Array.from(
          e.currentTarget.querySelectorAll<HTMLButtonElement>(
            ".menu button:enabled",
          ),
        );
        if (!buttons.length) return;
        const index = buttons.findIndex((button) => button === e.target);
        if (index < 0 && e.target !== overflow.current) return;
        const last = buttons.length - 1;
        const next = new Map([
          ["ArrowDown", index === last ? 0 : index + 1],
          ["ArrowRight", index === last ? 0 : index + 1],
          ["ArrowUp", index <= 0 ? last : index - 1],
          ["ArrowLeft", index <= 0 ? last : index - 1],
          ["Home", 0],
          ["End", last],
        ]).get(e.key);
        if (next === undefined) return;
        e.preventDefault();
        buttons[next].focus({ preventScroll: true });
      }}
    >
      <div ref={probe} aria-hidden="true" inert className="measureNav">
        {list}
        {trigger(true)}
      </div>
      {list.slice(0, n)}
      {n < list.length && trigger()}
      {more && <div className="menu">{list.slice(n)}</div>}
    </div>
  );
}
export function Header({ b }: { b: Bench }) {
  const hardwareLocked =
    !!b.active || b.busy || !!b.incomplete || b.outputFault;
  return (
    <header>
      <div
        className="brand"
        title={
          b.info.version ? `HappyMeasure ${b.info.version}` : "HappyMeasure"
        }
      >
        <img src={mark} width="30" height="30" alt="" draggable={false} />
        <span>HappyMeasure</span>
      </div>
      <button
        className="hardware"
        {...tip(
          headerHelp.hardware(
            b.device && !b.device.debug && !b.device.fast
              ? b.device.label + " · Standard only"
              : b.device?.label,
            hardwareLocked,
          ),
        )}
        aria-label={"Instrument setup · " + (b.device?.label ?? "Disconnected")}
        onClick={() => b.open(b.outputFault ? "Recovery" : "Hardware")}
        disabled={hardwareLocked}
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
        {...tip(
          headerHelp.output(
            !!b.device?.debug,
            b.output,
            b.verified,
            b.outputFault,
          ),
        )}
        onClick={() => b.open(b.outputFault ? "Recovery" : "Output & wiring")}
      >
        <Power />
        Output{" "}
        {outputLabel(b.output, b.verified, !!b.device?.debug).toLowerCase()}
      </button>
      {b.updates.notify && b.updates.release && !b.active && !b.starting && (
        <button
          className="updateNotice"
          aria-label={"Update available · " + b.updates.release.version}
          {...tip(headerHelp.update(b.updates.release.version))}
          onClick={() => b.open("About")}
        >
          <Download aria-hidden="true" />
          <span>Update</span>
        </button>
      )}
      <Commands b={b} />
      <button
        className="quickTrigger"
        aria-label="Quick commands"
        aria-haspopup="dialog"
        aria-keyshortcuts="Control+k"
        disabled={b.busy}
        {...tip({
          title: "Quick commands",
          body: "Find a view or tool by name. Use the arrow keys to navigate.",
          shortcut: "Ctrl + K",
        })}
        onClick={() => b.open("Quick commands")}
      >
        <Search aria-hidden />
      </button>
    </header>
  );
}
function Ratio({ b }: { b: Bench }) {
  const t = b.current;
  const last = cursorValues(t, t.points.length - 1);
  const quotient = last?.r == null ? "— Ω" : valueText(last.r, "Ω");
  const [digits, unit] = quotient.split(" ");
  return (
    <div className="readout quotient" {...tip(headerHelp.ratio)}>
      <label>{b.active ? "V / I" : "Last V / I · calculated"}</label>
      <div className="digits">
        <span>{digits}</span>
        <small>{unit}</small>
      </div>
      <div className="subMeter">
        {!last ? (
          "Awaiting reading"
        ) : b.active ? (
          "Calculated from last sample"
        ) : (
          <>
            Point <b>{num(t.points.length)}</b>
            {last.t != null && (
              <>
                <i />
                {valueText(last.t, "s")}
              </>
            )}
          </>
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
  const prefix = pt && (!live || b.reading.historical) ? "Last " : "";
  const first = !t && b.preview?.values[0];
  const lastAtLimit = t && atLimit(t);
  const { range, route, program, limit } = shownSettings(c, t);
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
            {t && !live && t.visible && !b.starting && (
              <span className="selectedTrace">Selected </span>
            )}
            {t
              ? "Trace " + t.no
              : b.device?.debug
                ? "Simulation"
                : "Instrument"}
            {t && !t.visible ? " · hidden" : ""}
          </span>
          <em className={!t && b.invalid ? "error" : state}>
            {!b.starting && state === "completed" ? <CheckCircle2 /> : <i />}
            {b.starting
              ? "Pending"
              : t?.pausePending
                ? "Pausing"
                : t
                  ? statusLabel[state]
                  : draftState}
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
          {t ? (c.debug ? "Limit" : "Set limit") : "Planned limit"}{" "}
          <b>{limit}</b>
        </div>
      </div>
      <div className="readout measured">
        <label>
          {prefix}
          {readLabel(c, t)}
        </label>
        <Digits n={pt?.[1]} u={measure(c)} />
        <div className="subMeter">
          {lastAtLimit && (
            <b className="threshold" {...tip(headerHelp.limit)}>
              Reading ≥ limit
            </b>
          )}
          {canAdjustRange(b) ? (
            <MeterRange
              key={b.active}
              b={b}
              range={range}
              compact={!!lastAtLimit}
            />
          ) : (
            !lastAtLimit && (
              <>
                {range[0]} <b>{range[1]}</b>
              </>
            )
          )}
          {t && !c.debug && !t.configIssue && (
            <span {...tip(headerHelp.trip)} className="tripStatus">
              · Trip unknown
            </span>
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
          aria-label={enlarge ? "Reduce" : "Enlarge"}
          {...tip(enlarge ? headerHelp.reduce : headerHelp.enlarge)}
          aria-pressed={enlarge}
          onClick={toggle}
        >
          {enlarge ? <Minimize2 /> : <Maximize2 />}
        </button>
        <button
          aria-label="Open in separate window"
          {...tip(headerHelp.detach)}
          onClick={() => void openPanel().catch(b.error)}
        >
          <ExternalLink />
        </button>
        <button
          aria-label="Details"
          {...tip(headerHelp.details(!!t))}
          onClick={() => b.open("Details")}
        >
          <BookOpen />
        </button>
      </div>
    </section>
  );
}
