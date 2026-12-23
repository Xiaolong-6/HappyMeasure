import { memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  ArrowDownToLine,
  ChartNoAxesCombined,
  Check,
  GitCompareArrows,
  Pin,
  Copy,
  BetweenVerticalStart,
  ChevronDown,
  ChevronUp,
  Columns3,
  Download,
  Ellipsis,
  Eye,
  EyeOff,
  FileDown,
  FileUp,
  Layers,
  ListChecks,
  Maximize,
  Settings2,
  Table2,
} from "lucide-react";
import { TracePlot, type PlotView } from "./TracePlot";
import {
  fmt,
  hasSettings,
  measure,
  num,
  source,
  span,
  statusLabel,
  storageState,
  titleFor,
  type Trace,
} from "./model";
import { plotMode, sampleRate, timingIssue } from "./plotMath";
import type { Bench } from "./useBench";
import { compareSettings } from "./comparison";
import { usePlotCursors, CursorReadout, type PlotCursors } from "./plotCursors";
import "./charts.css";
const views: PlotView[] = ["Linear", "Log", "V/I", "dV/dI", "Time"];
function Plot({
  b,
  view,
  visible,
  mode,
  scrollable,
  cursors,
  highlightId,
  selectedId,
  setHeldTime,
}: {
  b: Bench;
  view: PlotView;
  visible: Trace[];
  mode: Trace["mode"];
  scrollable: boolean;
  cursors: PlotCursors;
  highlightId?: string;
  selectedId?: string;
  setHeldTime: (value: boolean) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const traces = b.settings.dark
    ? visible.map((t) => ({
        ...t,
        color: t.color === "#007d78" ? "#53e1c4" : t.color,
      }))
    : visible;
  return (
    <div className="plotArea">
      <TracePlot
        view={view}
        traces={traces}
        fitKey={b.fit}
        sourceMode={mode}
        scrollable={scrollable}
        dark={b.settings.dark}
        canvasRef={canvas}
        lastN={view === "Time" ? b.settings.lastN : 0}
        cursorGroup="workbench"
        cursors={cursors}
        highlightId={highlightId}
        selectedId={selectedId}
        onSelectTrace={b.active ? undefined : b.select}
        onManualChange={view === "Time" ? setHeldTime : undefined}
        emptyState={
          b.outputFault
            ? {
                title: "Acquisition interrupted",
                hint: "No valid readings to display.",
              }
            : b.incomplete
              ? {
                  title: "Trace incomplete",
                  hint: "Retry recovery to retrieve the readings.",
                }
              : b.active
                ? {
                    title: "Waiting for a reading",
                    hint: "Acquisition in progress",
                  }
                : b.current?.state === "error"
                  ? {
                      title: "Measurement failed",
                      hint: "Open Details for the recorded error.",
                    }
                  : b.runs.length
                    ? {
                        title: visible.length
                          ? "No readings"
                          : "No visible traces",
                        hint: visible.length
                          ? "Select a trace to inspect its details."
                          : "Use the eye beside a trace to show it.",
                      }
                    : undefined
        }
        markers={b.settings.markers}
      />
    </div>
  );
}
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
              await b.ingest("import", { csv: await file.text() });
            } catch (e) {
              b.error(e);
            }
        }}
      />
      <button
        title="Import CSV"
        onClick={() => ref.current?.click()}
        disabled={b.busy || !!b.active}
      >
        <FileUp />
        <span>Import CSV</span>
      </button>
    </>
  );
}
function recordedSpan({ config, points, total }: Trace) {
  if (config.sweep_kind !== "STEP") return span(config);
  if (!points.length) return "—";
  const u = source(config);
  const path = [fmt(points[0][0], u)];
  const turn = config.hysteresis && total ? (total - 1) / 2 : 0;
  if (turn > 0 && Number.isInteger(turn) && turn < points.length - 1)
    path.push(fmt(points[turn][0], u));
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
    <span className={"traceNotice " + r.state} title={reason || label}>
      {label}
    </span>
  );
}

const columns: Record<string, (r: Trace) => string> = {
  Operator: (r) => r.config.operator || "—",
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
export const columnNames = Object.keys(columns);
const Difference = memo(function Difference({
  base,
  t,
}: {
  base: Trace;
  t: Trace;
}) {
  if (base.id === t.id) return <span className="isReference">Reference</span>;
  const { differences, unknown } = compareSettings(base, t);
  const text =
    differences === 0
      ? unknown
        ? "Partial"
        : "Same"
      : differences === 1
        ? "1 change"
        : differences + " changes";
  return (
    <span title={unknown ? unknown + " unknown settings" : undefined}>
      {text}
      {unknown && differences ? " · ?" : ""}
    </span>
  );
});

function TraceTable({
  b,
  highlight,
}: {
  b: Bench;
  highlight: (id?: string) => void;
}) {
  const [fold, collapse] = useState(false),
    t = b.current,
    root = useRef<HTMLDivElement>(null);
  const cols = columnNames.filter((k) => b.settings.columns.includes(k));
  const visible = b.runs.filter((r) => r.visible);
  const locked = b.busy || !!b.active;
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
  }, [t?.id, fold]);
  useEffect(() => {
    if (root.current) root.current.scrollTop = 0;
  }, [b.runs.length]);
  return (
    <section className={"traces " + (fold ? "fold" : "")}>
      <div className="traceBar between">
        <button className="trace-title" onClick={() => collapse(!fold)}>
          {fold ? <ChevronUp /> : <ChevronDown />}Traces{" "}
          <span>{b.runs.length}</span>
        </button>
        <div className="row">
          <button
            className="workflowAction"
            title="Copy settings to next run"
            disabled={
              !t || locked || b.outputFault || !!t.configIssue || !!t.recovering
            }
            onClick={() => b.reuse(t)}
          >
            <Copy />
            <span>Reuse setup</span>
          </button>
          <button
            className="workflowAction"
            title="Compare settings"
            disabled={locked || b.runs.length < 2}
            onClick={() => b.open("Compare settings")}
          >
            <GitCompareArrows />
            <span>Compare</span>
          </button>
          <button
            disabled={!t?.points.length}
            title="View data"
            onClick={() => b.open("View data")}
          >
            <Table2 />
            <span>View data</span>
          </button>
          <button title="Columns" onClick={() => b.open("Columns")}>
            <Columns3 />
            <span>Columns</span>
          </button>
          <FileInput b={b} />
          <button
            title="Export selected CSV"
            className="export-selected"
            disabled={!t?.points.length || locked || !!t.recovering}
            onClick={() => b.csv([t])}
          >
            <Download />
            <span>Export selected</span>
          </button>
          <button
            title="Export visible traces as CSV"
            className="export-visible"
            disabled={
              locked ||
              !visible.some((r) => r.points.length) ||
              visible.some((r) => r.recovering)
            }
            onClick={() => b.csv([...visible].reverse())}
          >
            <ListChecks />
            <span>Export visible</span>
          </button>
          <button
            title="Export all traces as CSV"
            disabled={
              !!b.incomplete ||
              b.runs.length < 2 ||
              locked ||
              !b.runs.some((r) => r.points.length)
            }
            onClick={() => b.csv([...b.runs].reverse())}
          >
            <FileDown />
            <span>Export all</span>
          </button>
        </div>
      </div>
      {!fold && (
        <div className="scrollTable" ref={root}>
          {!b.runs.length ? (
            <div className="noTraces">
              <Layers />
              Completed and live traces will appear here.
            </div>
          ) : (
            <table className="trace-table">
              <thead>
                <tr>
                  <th></th>
                  <th>Trace</th>
                  {b.reference && <th>vs {b.reference.no}</th>}
                  <th>Program</th>
                  {cols.map((k) => (
                    <th key={k}>{k}</th>
                  ))}
                  <th>Storage</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {b.runs.map((r) => (
                  <tr
                    key={r.id}
                    className={r.id === t.id ? "chosen" : ""}
                    data-state={r.state}
                    aria-selected={r.id === t.id}
                    onPointerEnter={() =>
                      highlight(r.visible ? r.id : undefined)
                    }
                    onPointerLeave={() => highlight()}
                    onClick={() => {
                      if (!b.active) b.select(r.id);
                    }}
                    onDoubleClick={() => {
                      if (!b.active) b.open("Details");
                    }}
                  >
                    <td>
                      <div className="row">
                        <button
                          title={r.visible ? "Hide trace" : "Show trace"}
                          onClick={(e) => {
                            e.stopPropagation();
                            b.change(r.id, { visible: !r.visible });
                          }}
                        >
                          {r.visible ? <Eye /> : <EyeOff />}
                        </button>
                        <button
                          className="pinTrace"
                          title={
                            b.reference === r
                              ? "Unpin reference"
                              : "Pin reference"
                          }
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
                        title={r.name}
                      >
                        <i style={{ background: r.color }} />
                        <span>{r.no}</span>
                        <b>{r.name}</b>
                      </button>
                    </td>
                    {b.reference && (
                      <td>
                        <button
                          className="compareCell"
                          title={
                            "Compare trace " +
                            r.no +
                            " with reference " +
                            b.reference.no
                          }
                          disabled={locked || b.reference === r}
                          onClick={() => {
                            b.select(r.id);
                            b.open("Compare settings");
                          }}
                        >
                          <Difference base={b.reference} t={r} />
                        </button>
                      </td>
                    )}
                    <td>
                      {hasSettings(r, "sweep_kind")
                        ? titleFor(r.config)
                        : "Imported"}
                      {traceNotice(r)}
                    </td>
                    {cols.map((k) => (
                      <td
                        key={k}
                        title={
                          k === "Source" &&
                          r.config.sweep_kind === "STEP" &&
                          hasSettings(r, "sweep_kind", "start", "stop")
                            ? "Recorded readbacks · requested bounds " +
                              span(r.config)
                            : undefined
                        }
                      >
                        {columns[k](r)}
                      </td>
                    ))}
                    <td
                      className={
                        "storage" +
                        (r.backupError ||
                        r.recovering ||
                        storageState(r) === "In memory"
                          ? " attention"
                          : "")
                      }
                      title={
                        r.exported && r.backedUp
                          ? "Exported and backed up"
                          : r.backupError || storageState(r)
                      }
                    >
                      {storageState(r)}
                    </td>
                    <td>
                      <button
                        title="Trace actions"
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
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </section>
  );
}
export function Workspace({ b }: { b: Bench }) {
  const plots = useRef<HTMLDivElement>(null);
  const visible = b.runs.filter((r) => r.visible);
  const mode = plotMode(
    visible,
    b.current?.visible ? b.current.mode : (visible[0]?.mode ?? b.config.mode),
  );
  // The meter and export selection can still describe a hidden trace.
  // Label the plot statistics with a trace that actually shares its axes.
  const series = visible.filter((r) => r.mode === mode && r.points.length);
  const shown = series.find((r) => r.id === b.current?.id) ?? series[0];
  const hz = shown ? sampleRate(shown.points) : null;
  const windowed =
    b.plot &&
    b.views.includes("Time") &&
    b.settings.lastN > 0 &&
    shown?.points.length > b.settings.lastN;
  const [scrollable, setScrollable] = useState(false);
  const [heldTime, setHeldTime] = useState(false);
  const [highlight, setHighlight] = useState<string>();
  const cursors = usePlotCursors(series);
  useLayoutEffect(() => {
    const grid = plots.current;
    if (!grid) {
      setScrollable(false);
      return;
    }
    const update = () =>
      setScrollable(grid.scrollHeight > grid.clientHeight + 1);
    const observer = new ResizeObserver(update);
    observer.observe(grid);
    for (const cell of grid.children) observer.observe(cell);
    update();
    return () => observer.disconnect();
  }, [b.plot, b.views]);
  function toggle(v: PlotView) {
    const next = b.views.includes(v)
      ? b.views.filter((k) => k !== v)
      : [...b.views, v];
    if (next.length) b.setViews(next);
    b.setPlot(true);
  }
  function exportPng() {
    const charts = Array.from(
      plots.current?.querySelectorAll<HTMLCanvasElement>(
        ".plotArea canvas:first-of-type",
      ) ?? [],
    );
    if (!charts.length) return;
    const dest = document.createElement("canvas");
    const width = Math.max(...charts.map((c) => c.width)),
      height = Math.max(...charts.map((c) => c.height));
    const columns =
      charts.length > 1 &&
      charts[0].clientWidth * 1.5 < plots.current!.clientWidth
        ? 2
        : 1;
    const ratio = charts[0].width / Math.max(1, charts[0].clientWidth);
    const cells = Math.max(1, Math.floor((columns * width) / (230 * ratio)));
    const legendHeight = series.length
      ? Math.ceil((Math.ceil(series.length / cells) * 25 + 14) * ratio)
      : 0;
    dest.width = columns * width;
    dest.height = Math.ceil(charts.length / columns) * height + legendHeight;
    const ctx = dest.getContext("2d")!;
    ctx.fillStyle = b.settings.dark ? "#16232e" : "#ffffff";
    ctx.fillRect(0, 0, dest.width, dest.height);
    charts.forEach((canvas, i) =>
      ctx.drawImage(
        canvas,
        (i % columns) * width,
        Math.floor(i / columns) * height,
      ),
    );
    ctx.scale(ratio, ratio);
    ctx.font = '550 12px "Inter Variable", sans-serif';
    const cell = dest.width / ratio / cells;
    series.forEach((t, i) => {
      const x = (i % cells) * cell + 18,
        y =
          (dest.height - legendHeight) / ratio +
          20 +
          Math.floor(i / cells) * 25;
      ctx.fillStyle =
        b.settings.dark && t.color === "#007d78" ? "#53e1c4" : t.color;
      ctx.fillRect(x, y - 5, 20, 3);
      ctx.fillStyle = b.settings.dark ? "#edf4fa" : "#243947";
      ctx.fillText(t.no + "   " + t.name, x + 28, y, cell - 60);
    });
    dest.toBlob((blob) => {
      if (blob) void b.download("HappyMeasure-plot.png", blob);
      else b.error("Unable to render the chart image.");
    });
  }
  return (
    <div className="workspace">
      <div className="plotBar between">
        <div className="row viewButtons">
          {views.map((v) => (
            <button
              key={v}
              aria-pressed={b.views.includes(v)}
              className={"view-" + v.toLowerCase()}
              onClick={() => toggle(v)}
            >
              <i>{b.views.includes(v) && <Check />}</i>
              {v}
            </button>
          ))}
        </div>
        <div className="row controls">
          <button
            title="A/B cursors"
            aria-label="A/B cursors"
            aria-pressed={cursors.active}
            disabled={!b.plot || (!series.length && !cursors.active)}
            onClick={cursors.toggle}
          >
            <BetweenVerticalStart />
            <span>A/B</span>
          </button>
          <button
            disabled={!b.plot}
            title="Fit axes"
            onClick={() => b.fitSet((n) => n + 1)}
          >
            <Maximize />
            <span>Fit</span>
          </button>
          <button
            disabled={!b.plot || !visible.some((r) => r.points.length)}
            title="Save plot"
            onClick={() => requestAnimationFrame(exportPng)}
          >
            <ArrowDownToLine />
            <span>Save plot</span>
          </button>
          <button title="Plot options" onClick={() => b.open("Plot options")}>
            <Settings2 />
            <span>Options</span>
          </button>
          <button
            className="plot-toggle"
            title={b.plot ? "Hide plot" : "Show plot"}
            onClick={() => b.setPlot(!b.plot)}
          >
            {b.plot ? <Eye /> : <EyeOff />}
          </button>
        </div>
      </div>
      {b.plot && <CursorReadout cursors={cursors} />}
      {b.plot ? (
        <div
          className={"plotGrid " + (b.views.length > 1 ? "split" : "")}
          ref={plots}
          tabIndex={scrollable ? 0 : undefined}
          role="region"
          aria-label={
            scrollable
              ? "Plots · Scroll for more · Shift + wheel to zoom"
              : "Plots"
          }
        >
          {b.views.map((view) => (
            <Plot
              key={view}
              view={view}
              visible={visible}
              mode={mode}
              scrollable={scrollable}
              cursors={cursors}
              selectedId={shown?.id}
              highlightId={highlight}
              setHeldTime={setHeldTime}
              b={b}
            />
          ))}
        </div>
      ) : (
        <div className="noPlot">
          <ChartNoAxesCombined />
          <h2>Plot hidden</h2>
          <p>All readings are still recorded.</p>
          <button className="outline" onClick={() => b.setPlot(true)}>
            Show plot
          </button>
        </div>
      )}
      <TraceTable b={b} highlight={setHighlight} />
      <div className="plotStatus between">
        {b.loading ? (
          <strong role="status">{b.loading}</strong>
        ) : (
          <span title={b.device?.label ?? "Disconnected"}>
            {scrollable
              ? "Scroll for plots · Shift + wheel to zoom"
              : (b.device?.label ?? "Disconnected")}
          </span>
        )}
        {shown ? (
          <span>
            Trace {shown.no} · {num(shown.points.length)} pts
            {hz !== null
              ? " · " + hz.toFixed(1) + " Sa/s"
              : shown.points.length > 1
                ? " · " + (timingIssue(shown.points) ?? "Rate unavailable")
                : ""}
            {heldTime
              ? " · Time view held"
              : windowed && " · Last " + num(b.settings.lastN) + " in view"}
          </span>
        ) : b.runs.length ? (
          <span>
            {visible.length
              ? b.active
                ? "No readings yet"
                : "No readings"
              : "No visible traces"}
          </span>
        ) : (
          <span>
            {scrollable
              ? "Double-click to fit"
              : "Drag to pan · Scroll to zoom · Double-click to fit"}
          </span>
        )}
      </div>
    </div>
  );
}
