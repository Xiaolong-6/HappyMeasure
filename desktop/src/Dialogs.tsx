import { reuseTip } from "./help/analysis";
import { tip } from "./help/tip";
import {
  commandHelp,
  columnHelp,
  dataHelp,
  headerHelp,
  runHelp,
  rangeHelp,
  settingsHelp,
  stopHelp,
} from "./help/actions";
import { Appearance, Classic, Duplicates, Recovery } from "./DeskTools";
import { Updates } from "./Updates";
import { InstrumentSetup, InstrumentHeading, Wiring } from "./InstrumentSetup";
import { TimeWindow } from "./PlotStatus";
import { CompareSettings } from "./CompareSettings";
import { openPanel } from "./panel";
import { statusLabel, type Plan } from "./model";
import { useEffect, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Check as Tick,
  Download,
  FileText,
  RefreshCw,
  Save,
  Square,
  Trash2,
  X,
} from "lucide-react";
import { Check, Field, Seg } from "./Setup";
import { columnNames, FileInput } from "./Workspace";
import { call } from "./bridge";
import {
  connectionFields,
  sourceLabel,
  readLabel,
  storageState,
  outputLabel,
  atLimit,
  shownSettings,
  timingRows,
  hasSettings,
  fmt,
  readPresets,
  measure,
  num,
  palette,
  savePresets,
  source,
  span,
  titleFor,
  wire,
  type Config,
  type Trace,
} from "./model";
import type { Bench } from "./useBench";
type Props = { b: Bench };
function Details({
  c,
  plan,
  trace,
}: {
  c: Config;
  plan?: Plan;
  trace?: Trace;
}) {
  const { shown, program, limit, route, nplc } = shownSettings(c, trace);
  const knownProgram = hasSettings(trace, "sweep_kind");
  const bounds =
    c.sweep_kind === "STEP"
      ? shown(span(c), "start", "stop")
      : c.sweep_kind === "TIME"
        ? shown(span(c), "constant_value")
        : span(c);
  const rows = [
    ["Device", c.device_name],
    ["Operator", shown(c.operator || "—", "operator")],
    ["Program", program],
    [
      "Source",
      knownProgram
        ? source(c) + " · " + bounds
        : source(c) + " → " + measure(c),
    ],
    ["Compliance", limit],
    ...(trace
      ? [
          ["Source column", sourceLabel(c, trace)],
          ["Reading", readLabel(c, trace)],
          ["Compliance trip", "Not reported"],
          ["Storage", storageState(trace)],
          ...(trace.origin ? [["Setup based on", trace.origin]] : []),
        ]
      : []),
    ["Terminals", route],
    ["Integration", hasSettings(trace, "nplc") ? nplc + " NPLC" : "Unknown"],
    ["Delay", shown(fmt(c.delay_s, "s"), "delay_s")],
    [
      "Source range",
      c.auto_source_range
        ? shown("Auto", "auto_source_range")
        : shown(
            fmt(c.source_range, source(c)),
            "auto_source_range",
            "source_range",
          ),
    ],
    [
      "Read range",
      c.auto_measure_range
        ? shown("Auto", "auto_measure_range")
        : shown(
            fmt(c.measure_range, measure(c)),
            "auto_measure_range",
            "measure_range",
          ),
    ],
    [
      "Instrument",
      c.debug
        ? shown(c.debug_model, "debug", "debug_model")
        : shown(
            c.port + " · " + c.baud_rate + " baud",
            "debug",
            "port",
            "baud_rate",
          ),
    ],
  ];
  if (plan?.min != null && plan.max != null && plan.last != null) {
    rows.push(
      [
        "Planned points",
        plan.total == null ? "Variable count" : num(plan.total),
      ],
      [
        "Minimum / maximum",
        fmt(plan.min, source(c)) + " / " + fmt(plan.max, source(c)),
      ],
      ["Final setpoint", fmt(plan.last, source(c))],
    );
  }
  if (c.sweep_kind === "TIME") rows.push(...timingRows(c, trace, plan));
  else if (knownProgram)
    rows.push([
      "Direction",
      shown(c.hysteresis ? "Forward + reverse" : "Forward", "hysteresis"),
    ]);
  if (knownProgram && c.sweep_kind === "STEP")
    rows.push(["Step", shown(fmt(c.step, source(c)), "step")]);
  if (knownProgram && c.sweep_kind === "ADAPTIVE") {
    const segments = c.adaptive_segments.trim() !== "";
    rows.push(
      [
        "Sequence",
        segments
          ? shown(c.adaptive_segments, "adaptive_segments")
          : shown(
              c.adaptive_logic || "Unknown",
              "adaptive_segments",
              "adaptive_logic",
            ),
      ],
      [
        "Remove duplicates",
        shown(
          c.adaptive_remove_duplicates
            ? segments
              ? "Across segments"
              : "Adjacent only"
            : "Off",
          "adaptive_remove_duplicates",
          "adaptive_segments",
        ),
      ],
    );
  }
  return (
    <div className="detailList">
      {rows.map(([k, v]) => (
        <div key={k}>
          <span>{k}</span>
          <b>{v}</b>
        </div>
      ))}
    </div>
  );
}
function Presets({ b }: Props) {
  const [{ items, damaged }, set] = useState(readPresets);
  const [name, edit] = useState("");
  function update(v: typeof items) {
    if (!savePresets(v)) return false;
    set({ items: v, damaged: false, raw: null });
    return true;
  }
  return (
    <>
      {damaged && (
        <p role="alert">
          Some presets could not be read. The original data will be preserved
          before saving changes.
        </p>
      )}
      <Field help={dataHelp.preset} label="Preset name">
        <input value={name} onChange={(e) => edit(e.target.value)} />
      </Field>
      <button
        className="primary"
        {...tip(dataHelp.save)}
        disabled={
          !name.trim() ||
          !b.preview ||
          items.some((x) => x.name === name.trim())
        }
        onClick={() => {
          if (update([{ name: name.trim(), config: b.config }, ...items]))
            edit("");
        }}
      >
        <Save />
        Save current setup
      </button>
      <p>
        Loading a preset keeps the connected instrument and updates the next
        run.
      </p>
      {items.map((item) => (
        <div key={item.name} className="between listItem">
          <div>
            <b>{item.name}</b>
            <p>
              {titleFor(item.config)} · {span(item.config)}
            </p>
          </div>
          <div className="row">
            <button
              className="outline"
              {...tip(dataHelp.load)}
              onClick={() => {
                b.replaceDraft(
                  {
                    ...item.config,
                    ...connectionFields(b.draft),
                  },
                  "Preset · " + item.name,
                );
                b.setSetup(true);
                b.open("");
              }}
            >
              Load
            </button>
            <button
              aria-label="Delete preset"
              {...tip(dataHelp.delete)}
              onClick={() => update(items.filter((x) => x !== item))}
            >
              <Trash2 />
            </button>
          </div>
        </div>
      ))}
    </>
  );
}
function Restore({ b }: Props) {
  const [names, set] = useState<string[]>();
  async function refresh() {
    try {
      set((await call<{ names: string[] }>("backups")).names);
    } catch (e) {
      b.error(e);
    }
  }
  useEffect(() => {
    void refresh();
  }, []);
  return (
    <>
      <div className="between">
        <FileInput b={b} />
        <button {...tip(dataHelp.refresh)} onClick={refresh}>
          <RefreshCw />
          Refresh
        </button>
      </div>
      <p>
        Open a recovery file as a new trace. Your current setup is preserved.
      </p>
      {names?.length === 0 && <b>No local backups yet.</b>}
      {names?.map((name) => (
        <button
          key={name}
          disabled={b.busy}
          className="listItem"
          {...tip(dataHelp.restore)}
          onClick={() => b.ingest("restore", { name })}
        >
          <FileText />
          {name}
        </button>
      ))}
    </>
  );
}
function Data({ t }: { t: Trace }) {
  const [offset, set] = useState(0);
  return (
    <>
      <div className="between">
        <b>
          {t.name} · {num(t.points.length)} points
        </b>
        <div className="row">
          <button
            className="outline"
            {...tip(dataHelp.previous)}
            disabled={!offset}
            onClick={() => set(offset - 100)}
          >
            Previous
          </button>
          <button
            className="outline"
            {...tip(dataHelp.next)}
            disabled={offset + 100 >= t.points.length}
            onClick={() => set(offset + 100)}
          >
            Next
          </button>
        </div>
      </div>
      <div className="dataTable">
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>Elapsed (s)</th>
              <th>Source ({source(t.config)})</th>
              <th>Read ({measure(t.config)})</th>
            </tr>
          </thead>
          <tbody>
            {t.points.slice(offset, offset + 100).map(([s, m, e], i) => (
              <tr key={offset + i}>
                <td>{offset + i + 1}</td>
                <td>{e.toFixed(7)}</td>
                <td>{s.toPrecision(10)}</td>
                <td>{m.toPrecision(10)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
function TraceActions({ b }: Props) {
  const t = b.current,
    [confirm, set] = useState(false);
  return (
    <>
      <Field help={dataHelp.legend} label="Legend name">
        <input
          value={t.name}
          onChange={(e) => b.change(t.id, { name: e.target.value })}
        />
      </Field>
      <div className="row">
        {palette.map((color) => (
          <button
            key={color}
            style={{ background: color, color: "white", width: 32 }}
            aria-label={"Trace color " + color}
            {...tip(dataHelp.color(color))}
            onClick={() => b.change(t.id, { color })}
          >
            {color === t.color && <Tick />}
          </button>
        ))}
      </div>
      <button
        className="outline"
        {...tip(headerHelp.details(true))}
        onClick={() => b.open("Details")}
      >
        Recorded settings
      </button>
      <button
        className="outline"
        {...tip(dataHelp.backup)}
        disabled={!t.points.length || !!t.recovering}
        onClick={async () => {
          await b.retryBackup(t.id);
        }}
      >
        Back up now
      </button>
      {t.configIssue && <div className="warning">{t.configIssue}</div>}
      <button
        className="outline"
        disabled={b.outputFault || !!t.configIssue || !!t.recovering}
        {...tip(reuseTip(t))}
        onClick={() => b.reuse(t)}
      >
        Copy settings to next run
      </button>
      {storageState(t) === "In memory" && (
        <div className="warning">
          No saved copy. Removing this trace discards its readings.
        </div>
      )}
      <button
        className="danger"
        {...tip(dataHelp.remove(confirm))}
        disabled={!!t.backupError || !!t.recovering}
        onClick={() => (confirm ? void b.remove(t.id) : set(true))}
      >
        <Trash2 />
        {confirm ? "Confirm removal from session" : "Remove trace"}
      </button>
    </>
  );
}
function FrontPanel({ b }: Props) {
  const t = b.current,
    [range, set] = useState(0.001);
  return (
    <>
      <div className="between">
        <b>{b.device?.label ?? "Disconnected"}</b>
        <span>
          Output{" "}
          {outputLabel(b.output, b.verified, !!b.device?.debug).toLowerCase()}
        </span>
      </div>
      <p>Verify physical output on the instrument.</p>
      <button
        className="outline"
        {...tip(commandHelp("Front panel"))}
        onClick={() =>
          void openPanel()
            .then(() => b.open(""))
            .catch(b.error)
        }
      >
        Open separate front panel
      </button>
      <Wiring c={b.active ? t.config : b.config} />
      <span>
        {wire(b.active ? t.config : b.config)} ·{" "}
        {b.active ? "Current run" : "Next run"}
      </span>
      {b.active && t.mode === "VOLT" && (
        <>
          <div className="rule" />
          <b>Live current range</b>
          <div className="row">
            <button
              className="outline"
              {...tip(rangeHelp.auto)}
              onClick={() => b.control("range", { action: "auto" })}
            >
              Auto
            </button>
            <button
              className="outline"
              disabled={!t.range?.telemetry || !t.range.actual_range_A}
              {...tip(
                rangeHelp.lock(
                  !!t.range?.telemetry && !!t.range.actual_range_A,
                ),
              )}
              onClick={() => b.control("range", { action: "lock" })}
            >
              Lock current
            </button>
            <select
              {...tip(rangeHelp.fixed)}
              aria-label="Fixed current range"
              value={range}
              onChange={(e) => set(+e.target.value)}
            >
              {Array.from({ length: 12 }, (_, i) =>
                Number("1e" + (i - 12)),
              ).map((v) => (
                <option key={v} value={v}>
                  {fmt(v, "A")}
                </option>
              ))}
            </select>
            <button
              className="outline"
              {...tip(rangeHelp.apply(fmt(range, "A")))}
              onClick={() =>
                b.control("range", { action: "fixed", value: range })
              }
            >
              Apply
            </button>
          </div>
          {t.range?.warning && <div className="warning">{t.range.warning}</div>}
        </>
      )}
      {!b.active && (
        <button
          className="primary"
          {...tip(headerHelp.hardware(b.device?.label, false))}
          onClick={() => b.open("Hardware")}
        >
          Hardware <ArrowRight />
        </button>
      )}
    </>
  );
}
function Body({ b }: Props) {
  const t = b.current,
    c = b.config,
    p = b.settings;
  const patch = (u: Partial<typeof p>) =>
    b.setSettings((v) => ({ ...v, ...u }));
  switch (b.modal) {
    case "Classic import":
      return <Classic b={b} />;
    case "Compare settings":
      return <CompareSettings b={b} />;
    case "Recovery":
      return <Recovery b={b} />;
    case "Import review":
      return <Duplicates b={b} />;
    case "Hardware":
      return b.outputFault ? <Recovery b={b} /> : <InstrumentSetup b={b} />;
    case "Details":
      return (
        <>
          <b>{t ? "Trace " + t.no : "Next run"}</b>
          <Details c={t?.config ?? c} plan={t ? t.plan : b.preview} trace={t} />
          {t?.configIssue && <div className="warning">{t.configIssue}</div>}
          {t && (
            <>
              <b>
                {statusLabel[t.state]} · {num(t.points.length)}
                {t.total != null ? " / " + num(t.total) : ""} points
              </b>
              {t.started && <span>First reading · {t.started}</span>}
              {t.elapsedBasis && (
                <span>
                  Elapsed time · {t.elapsedBasis.replaceAll("_", " ")}
                </span>
              )}
              {t.pauseEvents?.map((e, i) => (
                <span key={"p" + i}>
                  Pause · {fmt(e.start_s, "s")} → {fmt(e.end_s, "s")}
                </span>
              ))}
              {t.rangeEvents?.map((e, i) => (
                <span key={"r" + i}>
                  After {e.after_points} pts · {e.action.replaceAll("_", " ")} ·{" "}
                  {e.range_A != null ? fmt(e.range_A, "A") : "—"} ·{" "}
                  {e.provenance ?? "unknown"}
                </span>
              ))}
              {t.error && <div className="warning">{t.error}</div>}
            </>
          )}
          {t && atLimit(t) && (
            <div className="warning">
              The last reading is at or above the set limit. No trip flag is
              reported.
            </div>
          )}
          {t?.warning && <div className="warning">{t.warning}</div>}
        </>
      );
    case "Review output":
      return (
        <>
          <div className="warning">
            <AlertTriangle />
            Starting will enable physical output. Verify the wiring, source and
            compliance before continuing.
          </div>
          <Details c={c} plan={b.preview} />
          <div className="between">
            <button className="outline" onClick={() => b.open("")}>
              Cancel
            </button>
            <button
              className="danger"
              disabled={b.busy || !b.preview || b.outputFault || !!b.incomplete}
              {...tip(runHelp.confirm)}
              onClick={() => b.start(true)}
            >
              Enable output and start
            </button>
          </div>
        </>
      );
    case "Front panel":
      return <FrontPanel b={b} />;
    case "Presets":
      return <Presets b={b} />;
    case "Restore":
      return <Restore b={b} />;
    case "View data":
      return <Data t={t} />;
    case "Trace actions":
      return <TraceActions b={b} />;
    case "Columns":
      return (
        <>
          {columnNames.map((k) => (
            <Check
              key={k}
              help={columnHelp[k]}
              label={k}
              on={p.columns.includes(k)}
              set={(on) =>
                patch({
                  columns: on
                    ? [...p.columns, k]
                    : p.columns.filter((x) => x !== k),
                })
              }
            />
          ))}
        </>
      );
    case "Settings":
    case "Plot options":
      return (
        <>
          {b.modal === "Settings" && (
            <>
              <b>Appearance</b>
              <Appearance b={b} />
              <Seg
                help={settingsHelp.theme}
                labels={["Light", "Dark"]}
                value={p.dark ? "Dark" : "Light"}
                set={(s) => patch({ dark: s === "Dark" })}
              />
              <Check
                help={settingsHelp.record}
                label="Keep session log on this PC"
                on={p.record}
                set={(record) => patch({ record })}
              />
              <Check
                help={settingsHelp.backup}
                label="Back up completed measurements"
                on={p.autoBackup}
                set={(autoBackup) => patch({ autoBackup })}
              />
              <span className="muted">
                Stopped or interrupted measurements still save partial data when
                available.
              </span>
              <Check
                help={settingsHelp.autoUpdates}
                label="Check GitHub for updates daily when idle"
                on={p.autoUpdates}
                set={(autoUpdates) => patch({ autoUpdates })}
              />
              <div className="rule" />
            </>
          )}
          <Check
            help={settingsHelp.markers}
            label="Show point markers"
            on={p.markers}
            set={(markers) => patch({ markers })}
          />
          <Field label="Time view">
            <TimeWindow value={p.lastN} change={(lastN) => patch({ lastN })} />
          </Field>
          <Field help={settingsHelp.refresh} label="Display refresh">
            <select
              value={p.refresh}
              onChange={(e) => patch({ refresh: +e.target.value })}
            >
              {Array.from(new Set([100, 150, 250, 500, 1000, p.refresh])).map(
                (n) => (
                  <option key={n} value={n}>
                    {n} ms
                  </option>
                ),
              )}
            </select>
          </Field>
          <p>
            Display settings leave sampling and full-resolution CSV exports
            unchanged.
          </p>
        </>
      );
    case "Log":
      return (
        <>
          <div className="between">
            <button
              className="outline"
              {...tip(settingsHelp.saveLog)}
              disabled={!!b.active}
              onClick={() =>
                b.download("HappyMeasure-log.txt", b.log.join("\n"))
              }
            >
              <Download />
              Save log
            </button>
            <button {...tip(settingsHelp.clear)} onClick={() => b.setLog([])}>
              Clear
            </button>
          </div>
          <pre>{b.log.join("\n") || "No events recorded."}</pre>
        </>
      );
    default:
      return (
        <>
          <div className="row">
            <div className="mark">
              <Activity />
            </div>
            <h2>HappyMeasure {b.info.version}</h2>
          </div>
          <p>
            General-purpose I–V and time measurements for Keithley source
            meters.
          </p>
          <p>
            React · TypeScript · Tauri
            <br />
            Python measurement engine
          </p>
          <Updates b={b} />
          <p className="warning">
            Development build. Hardware qualification is pending. Confirm output
            at the instrument before handling a device.
          </p>
        </>
      );
  }
}
export function Dialogs({ b }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const hardware = b.modal === "Hardware" && !b.outputFault;
  const held = (hardware && b.busy) || b.updates.installing;
  const close = () =>
    held
      ? undefined
      : b.modal === "Import review"
        ? void b.ingest("resolve_import", { action: "cancel" })
        : b.open("");
  useEffect(() => {
    const d = ref.current!;
    if (b.modal) {
      d.showModal();
      d.scrollTop = 0;
    } else d.close();
  }, [b.modal]);
  return (
    <dialog
      ref={ref}
      aria-label={hardware ? "Instrument setup" : b.modal}
      className={hardware ? "instrumentDialog" : ""}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      {b.modal && (
        <div className="dialogBody" key={b.modal}>
          <div className="between dialogHead">
            {hardware ? <InstrumentHeading b={b} /> : <h2>{b.modal}</h2>}
            <button
              aria-label="Close"
              {...tip(dataHelp.close)}
              disabled={held}
              onClick={close}
            >
              <X />
            </button>
          </div>
          <div className="stack content">
            <Body b={b} />
            {b.loading && <strong role="status">{b.loading}</strong>}
            {b.problem && (!hardware || b.problem !== b.connectionError) && (
              <div className="warning">{b.problem}</div>
            )}
          </div>
          {b.active && (
            <div className="dialogStop">
              <button
                className="danger"
                {...tip(stopHelp({ active: true }))}
                onClick={() => b.control("stop")}
              >
                <Square />
                Stop measurement
              </button>
            </div>
          )}
        </div>
      )}
    </dialog>
  );
}
