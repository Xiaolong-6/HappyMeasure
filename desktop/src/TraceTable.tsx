import { tip } from "./help/tip";
import {
  traceHelp,
  csvTip,
  reuseTip,
  differenceTip,
  storageTip,
  visibilityTip,
  traceListTip,
  selectionTip,
} from "./help/analysis";
import { memo, useEffect, useRef, useState } from "react";
import {
  GitCompareArrows,
  Pin,
  Copy,
  ChevronDown,
  ChevronUp,
  Columns3,
  Download,
  Ellipsis,
  Eye,
  EyeOff,
  FileDown,
  FileUp,
  ListChecks,
  Table2,
  Archive,
  AlertTriangle,
  CircleCheck,
  FileInput as FileIcon,
  History,
  Radio,
} from "lucide-react";
import {
  fmt,
  hasSettings,
  measure,
  num,
  source,
  span,
  routineStop,
  statusLabel,
  storageState,
  titleFor,
  traceColumns,
  type Trace,
} from "./model";
import { timingIssue } from "./plotMath";
import { plotColor } from "./plotLegend";
import type { Bench } from "./useBench";
import { compareSettings } from "./comparison";
import { TraceFinder, displayState } from "./TraceFinder";
import "./traces.css";

export function FileInput({ b }: { b: Bench }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        type="file"
        hidden
        ref={ref}
        accept=".csv,text/csv"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file)
            try {
              await b.ingest("import", { file });
            } catch (e) {
              b.error(e);
            }
        }}
      />
      <button
        className="importCsv"
        aria-label="Import CSV"
        {...tip(traceHelp.import)}
        onClick={() => ref.current?.click()}
        disabled={b.busy || !!b.active}
      >
        <FileUp />
        <span>Import CSV</span>
      </button>
    </>
  );
}
function recordedSpan(trace: Trace) {
  const { config, points, total } = trace;
  if (hasSettings(trace, "sweep_kind")) {
    if (config.sweep_kind === "TIME")
      return hasSettings(trace, "constant_value") ? span(config) : "Unknown";
    if (config.sweep_kind === "ADAPTIVE")
      return hasSettings(trace, "adaptive_segments") &&
        (config.adaptive_segments.trim() ||
          hasSettings(trace, "adaptive_logic"))
        ? span(config)
        : "Unknown";
  }
  if (!points.length) return "—";
  const u = source(config);
  const path = [fmt(points.at(0)![0], u)];
  const turn =
    hasSettings(trace, "hysteresis") && config.hysteresis && total
      ? (total - 1) / 2
      : 0;
  if (turn > 0 && Number.isInteger(turn) && turn < points.length - 1)
    path.push(fmt(points.at(turn)![0], u));
  if (points.length > 1) path.push(fmt(points.at(-1)![0], u));
  return path.join(" → ");
}

function traceNotice(r: Trace) {
  const reason = [r.error, r.warning, r.backupError].filter(Boolean).join(" ");
  if (r.state === "completed" && !reason) return null;
  const label =
    r.state === "completed"
      ? r.backupError
        ? "Backup failed"
        : "Warning"
      : r.pausePending && r.state === "running"
        ? "Pausing"
        : statusLabel[r.state];
  return (
    <span
      className={"traceNotice " + (routineStop(r) ? "routine" : r.state)}
      title={reason || label}
    >
      {label}
    </span>
  );
}

const columns: Record<(typeof traceColumns)[number], (r: Trace) => string> = {
  Comment: (r) => r.config.operator || "—",
  Mode: (r) => source(r.config) + " → " + measure(r.config),
  Source: recordedSpan,
  Limit: (r) =>
    hasSettings(r, "compliance") && r.config.compliance > 0
      ? fmt(r.config.compliance, measure(r.config))
      : "—",
  Points: (r) =>
    r.total && r.points.length !== r.total
      ? num(r.points.length) + " / " + num(r.total)
      : num(r.points.length),
  Time: (r) =>
    r.points.length && !timingIssue(r.points) && r.points.at(-1)![2] > 0
      ? r.points.at(-1)![2].toFixed(2) + " s"
      : "—",
  NPLC: (r) => (hasSettings(r, "nplc") ? String(r.config.nplc) : "—"),
};

function columnHint(k: keyof typeof columns, r: Trace) {
  if (k === "Comment") return r.config.operator || undefined;
  if (k === "NPLC" && r.loadedFrom) return "Recorded NPLC";
  if (k !== "Source") return;
  if (!hasSettings(r, "sweep_kind"))
    return "First and last recorded source values";
  if (r.config.sweep_kind === "STEP" && hasSettings(r, "start", "stop"))
    return "Recorded readbacks · requested bounds " + span(r.config);
}

export const columnNames = traceColumns;
const Difference = memo(function Difference({
  base,
  t,
  locked,
  select,
  open,
}: {
  base: Trace;
  t: Trace;
  locked: boolean;
  select: Bench["select"];
  open: Bench["open"];
}) {
  const reference = base.id === t.id;
  const { differences, unknown } = reference
    ? { differences: 0, unknown: 0 }
    : compareSettings(base, t);
  const text =
    differences === 0
      ? unknown
        ? "Partial"
        : "Same"
      : differences === 1
        ? "1 change"
        : differences + " changes";
  return (
    <button
      className="compareCell"
      {...tip(differenceTip(t, base, unknown))}
      disabled={locked || reference}
      onClick={() => {
        select(t.id);
        open("Compare settings");
      }}
    >
      {reference ? (
        <span className="isReference">Reference</span>
      ) : (
        <span>
          {text}
          {unknown && differences ? " · ?" : ""}
        </span>
      )}
    </button>
  );
});

function TraceExport({ b }: { b: Bench }) {
  const [opened, setOpened] = useState(false);
  const group = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const t = b.current;
  const visible = b.runs.filter((r) => r.visible);
  const locked = b.busy || !!b.active || !!b.starting;
  const expanded = opened && !locked;
  useEffect(() => {
    if (!expanded) {
      setOpened(false);
      return;
    }
    const outside = (e: PointerEvent) => {
      if (!group.current?.contains(e.target as Node)) setOpened(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [expanded]);

  function save(items: Trace[]) {
    setOpened(false);
    void b.csv(items);
  }

  return (
    <div
      className="traceExport"
      ref={group}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpened(false);
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape" && expanded) {
          e.preventDefault();
          setOpened(false);
          trigger.current?.focus();
        }
      }}
    >
      <button
        {...tip(csvTip(t))}
        className="export-selected"
        aria-label={
          "Export selected trace " +
          t.no +
          " as CSV" +
          (t.visible ? "" : " (hidden)")
        }
        disabled={!t?.points.length || locked || !!t.recovering}
        onClick={() => save([t])}
      >
        {t.visible ? <Download /> : <EyeOff />}
        <span>
          Export <span className="scopeId">#{t.no}</span>
        </span>
      </button>
      <button
        className="exportToggle"
        ref={trigger}
        {...tip(traceHelp.options)}
        aria-label="Export options"
        aria-expanded={expanded}
        disabled={locked || !b.runs.length}
        onClick={() => setOpened(!opened)}
      >
        {expanded ? <ChevronDown /> : <ChevronUp />}
      </button>
      {expanded && (
        <div
          className="exportOptions"
          role="group"
          aria-label="CSV export scope"
        >
          <div className="exportHint">
            CSV export · selected #{t.no}
            {!t.visible && " (hidden)"}
          </div>
          <button
            {...tip(traceHelp.visible)}
            className="export-visible"
            disabled={
              !visible.some((r) => r.points.length) ||
              visible.some((r) => r.recovering)
            }
            onClick={() => save([...visible].reverse())}
          >
            <ListChecks />
            <span>
              Export visible<small>All traces with the eye on</small>
            </span>
            <b>{visible.length}</b>
          </button>
          <button
            {...tip(traceHelp.all)}
            disabled={
              !!b.incomplete ||
              b.runs.length < 2 ||
              !b.runs.some((r) => r.points.length)
            }
            onClick={() => save([...b.runs].reverse())}
          >
            <FileDown />
            <span>
              Export all<small>Includes hidden traces</small>
            </span>
            <b>{b.runs.length}</b>
          </button>
        </div>
      )}
    </div>
  );
}

const storageIcons: Partial<
  Record<ReturnType<typeof storageState>, typeof Archive>
> = {
  Recording: Radio,
  "Backed up": Archive,
  Imported: FileIcon,
  Restored: History,
  Exported: CircleCheck,
};
function Storage({ trace: t }: { trace: Trace }) {
  const state = storageState(t);
  const attention = !!t.backupError || !!t.recovering || state === "In memory";
  const Icon = attention ? AlertTriangle : storageIcons[state];
  return (
    <td
      className={"storage" + (attention ? " attention" : "")}
      {...tip(storageTip(state, t))}
    >
      <span>
        {Icon && <Icon aria-hidden="true" />}
        {state}
      </span>
    </td>
  );
}

export function TraceTable({
  b,
  mode,
  highlight,
}: {
  b: Bench;
  mode: Trace["mode"];
  highlight: (id?: string) => void;
}) {
  // Opening the history during acquisition is local to that run. Finishing
  // restores the operator's previous review layout, even after a manual Stop.
  const [idleFold, setIdleFold] = useState(false);
  const [expandedRun, setExpandedRun] = useState("");
  const fold = b.active ? expandedRun !== b.active : idleFold;
  function collapse(value: boolean) {
    if (b.active) setExpandedRun(value ? "" : b.active);
    else setIdleFold(value);
  }
  const t = b.current,
    root = useRef<HTMLDivElement>(null);
  function jump(r: Trace) {
    collapse(false);
    b.select(r.id);
    requestAnimationFrame(() => {
      const row = root.current?.querySelector<HTMLButtonElement>(
        ".chosen .trace-name",
      );
      row?.focus({ preventScroll: true });
      row?.scrollIntoView({ block: "nearest" });
    });
  }
  const cols = columnNames.filter((k) => b.settings.columns.includes(k));
  const locked = b.busy || !!b.active || !!b.starting;
  useEffect(() => {
    const scroller = root.current,
      row = scroller?.querySelector("tr.chosen");
    if (!row || !scroller) return;
    const rect = row.getBoundingClientRect(),
      box = scroller.getBoundingClientRect();
    const top = box.top + (scroller.querySelector("thead")?.clientHeight ?? 0);
    if (rect.top < top) scroller.scrollTop -= top - rect.top;
    else if (rect.bottom > box.bottom)
      scroller.scrollTop += rect.bottom - box.bottom;
  }, [t?.id, fold, b.runs.length]);
  return (
    <section
      className="traces"
      aria-label="Trace history"
      data-live={!!b.active}
    >
      <div className="traceBar between">
        <div
          className="historyControls"
          role="group"
          aria-label="Trace list controls"
        >
          <button
            className="trace-title"
            {...tip(traceListTip(fold))}
            aria-expanded={!fold && !!b.runs.length}
            disabled={!b.runs.length}
            onClick={() => collapse(!fold)}
          >
            {fold ? <ChevronUp /> : <ChevronDown />}Traces{" "}
            <span>{b.runs.length}</span>
          </button>
          {!!b.runs.length && <TraceFinder b={b} mode={mode} jump={jump} />}
          <button
            className="columnPicker"
            aria-label="Columns"
            {...tip(traceHelp.columns)}
            onClick={() => b.open("Columns")}
          >
            <Columns3 />
            <span>Columns</span>
          </button>
        </div>
        <div className="traceTools">
          {!!b.runs.length && (
            <div
              className="traceAnalysis"
              role="group"
              aria-label="Trace analysis"
            >
              <button
                className="workflowAction"
                aria-label="Reuse setup"
                {...tip(reuseTip(t))}
                disabled={
                  !t ||
                  locked ||
                  b.outputFault ||
                  !!t.configIssue ||
                  !!t.recovering
                }
                onClick={() => b.reuse(t)}
              >
                <Copy />
                <span>
                  Reuse<span className="reuseDetail"> setup</span>
                </span>
              </button>
              <button
                className="workflowAction"
                aria-label="Compare settings"
                {...tip(traceHelp.compare)}
                disabled={locked || b.runs.length < 2}
                onClick={() => b.open("Compare settings")}
              >
                <GitCompareArrows />
                <span>Compare</span>
              </button>
              <button
                disabled={!t?.points.length}
                aria-label="View data"
                {...tip(traceHelp.data)}
                onClick={() => b.open("View data")}
              >
                <Table2 />
                <span>View data</span>
              </button>
            </div>
          )}
          <div className="traceFiles" role="group" aria-label="CSV files">
            <FileInput b={b} />
            {!!b.runs.length && <TraceExport b={b} />}
          </div>
        </div>
      </div>
      {!fold && !!b.runs.length && (
        <div className="scrollTable" ref={root}>
          <table className="trace-table" aria-label="Measurement traces">
            <thead>
              <tr>
                <th>Plot</th>
                <th>Trace</th>
                {b.reference && <th>vs {b.reference.no}</th>}
                <th>Program</th>
                {cols.map((k) => (
                  <th key={k} data-column={k}>
                    {k}
                  </th>
                ))}
                <th>Storage</th>
                <th aria-label="Trace actions" />
              </tr>
            </thead>
            <tbody>
              {b.runs.map((r, index) => {
                const display = displayState(r, b, mode);
                return (
                  <tr
                    key={r.id}
                    className={r.id === t.id ? "chosen" : ""}
                    data-state={r.state}
                    data-display={display}
                    data-visible={r.visible}
                    aria-selected={r.id === t.id}
                    onPointerEnter={() =>
                      highlight(display === "Shown" ? r.id : undefined)
                    }
                    onPointerLeave={() => highlight()}
                    onClick={() => {
                      if (!b.active) b.select(r.id);
                    }}
                    onDoubleClick={(e) => {
                      const action = (e.target as HTMLElement).closest(
                        "button",
                      );
                      if (
                        !b.active &&
                        (!action || action.classList.contains("trace-name"))
                      )
                        b.open("Details");
                    }}
                  >
                    <td>
                      <div className="row">
                        <button
                          className="eye"
                          {...tip(visibilityTip(r.visible, display))}
                          aria-pressed={r.visible}
                          aria-label={
                            (r.visible ? "Hide trace " : "Show trace ") +
                            r.no +
                            " · " +
                            display
                          }
                          onClick={(e) => {
                            e.stopPropagation();
                            b.change(r.id, { visible: !r.visible });
                          }}
                        >
                          {r.visible ? <Eye /> : <EyeOff />}
                          {display !== "Shown" && <small>{display}</small>}
                        </button>
                        <button
                          className="pinTrace"
                          aria-label={
                            (b.reference === r
                              ? "Unpin reference "
                              : "Pin reference ") + r.no
                          }
                          {...tip(
                            b.reference === r ? traceHelp.unpin : traceHelp.pin,
                          )}
                          aria-pressed={b.reference === r}
                          onClick={(e) => {
                            e.stopPropagation();
                            b.setReference(b.reference === r ? "" : r.id);
                          }}
                        >
                          <Pin />
                        </button>
                      </div>
                    </td>
                    <td data-count={r.points.length}>
                      <button
                        disabled={!!b.active}
                        className="trace-name"
                        {...tip(selectionTip(r))}
                        aria-current={r.id === t.id ? "true" : undefined}
                        aria-label={
                          "Trace " +
                          r.no +
                          " " +
                          r.name +
                          (r.visible ? "" : " (hidden)")
                        }
                        onKeyDown={(event) => {
                          const targets: Record<string, number> = {
                            ArrowDown: index + 1,
                            ArrowUp: index - 1,
                            Home: 0,
                            End: b.runs.length - 1,
                          };
                          const next = targets[event.key];
                          if (!Number.isInteger(next)) return;
                          event.preventDefault();
                          if (!b.runs[next]) return;
                          b.select(b.runs[next].id);
                          root.current
                            ?.querySelectorAll<HTMLButtonElement>(".trace-name")
                            [next]?.focus({ preventScroll: true });
                        }}
                      >
                        <i
                          style={{ background: plotColor(r, b.settings.dark) }}
                        />
                        <span>{r.no}</span>
                        <b>{r.name}</b>
                      </button>
                    </td>
                    {b.reference && (
                      <td>
                        <Difference
                          base={b.reference}
                          t={r}
                          locked={locked}
                          select={b.select}
                          open={b.open}
                        />
                      </td>
                    )}
                    <td className="traceField">
                      {hasSettings(r, "sweep_kind")
                        ? titleFor(r.config)
                        : "Imported"}
                      {traceNotice(r)}
                    </td>
                    {cols.map((k) => (
                      <td
                        key={k}
                        className="traceField"
                        data-column={k}
                        title={columnHint(k, r)}
                      >
                        {columns[k](r)}
                      </td>
                    ))}
                    <Storage trace={r} />
                    <td>
                      <button
                        {...tip(traceHelp.actions)}
                        aria-label={"Trace actions " + r.no}
                        disabled={!!b.active}
                        onClick={() => {
                          b.select(r.id);
                          b.open("Trace actions");
                        }}
                      >
                        <Ellipsis />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
