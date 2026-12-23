import { useEffect, useRef, useState } from "react";
import {
  ArrowDownToLine,
  ChartNoAxesCombined,
  Check,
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
  Maximize,
  Settings2,
  Table2,
} from "lucide-react";
import { TracePlot, type PlotView } from "./TracePlot";
import { fmt, measure, num, source, span, titleFor, type Trace } from "./model";
import type { Bench } from "./useBench";
const views: PlotView[] = ["Linear", "Log", "V/I", "dV/dI", "Time"];
function Plot({
  b,
  view,
  visible,
}: {
  b: Bench;
  view: PlotView;
  visible: Trace[];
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
        sourceMode={b.config.mode}
        dark={b.settings.dark}
        canvasRef={canvas}
        lastN={view === "Time" ? b.settings.lastN : 0}
        cursorGroup="workbench"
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
const columns: Record<string, (r: Trace) => string> = {
  Operator: (r) => r.config.operator || "—",
  Mode: (r) => source(r.config) + " → " + measure(r.config),
  Source: (r) => span(r.config),
  Limit: (r) => fmt(r.config.compliance, measure(r.config)),
  Points: (r) => num(r.points.length),
  Time: (r) => (r.points.length ? r.points.at(-1)![2].toFixed(2) + " s" : "—"),
  NPLC: (r) => String(r.config.nplc),
};
export const columnNames = Object.keys(columns);
function TraceTable({ b }: { b: Bench }) {
  const [fold, collapse] = useState(false),
    t = b.current,
    root = useRef<HTMLDivElement>(null);
  const cols = columnNames.filter((k) => b.settings.columns.includes(k));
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
            disabled={!t}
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
            disabled={!t || b.busy || !!b.active}
            onClick={() => b.csv([t])}
          >
            <Download />
            <span>Export CSV</span>
          </button>
          <button
            title="Export all traces as CSV"
            disabled={b.runs.length < 2 || !!b.active || b.busy}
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
                  <th>Device</th>
                  <th>Program</th>
                  {cols.map((k) => (
                    <th key={k}>{k}</th>
                  ))}
                  <th />
                </tr>
              </thead>
              <tbody>
                {b.runs.map((r) => (
                  <tr
                    key={r.id}
                    className={r.id === t.id ? "chosen" : ""}
                    onClick={() => {
                      if (!b.active) b.select(r.id);
                    }}
                    onDoubleClick={() => {
                      if (!b.active) b.open("Details");
                    }}
                  >
                    <td>
                      <button
                        title={r.visible ? "Hide trace" : "Show trace"}
                        onClick={(e) => {
                          e.stopPropagation();
                          b.change(r.id, { visible: !r.visible });
                        }}
                      >
                        {r.visible ? <Eye /> : <EyeOff />}
                      </button>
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
                    <td>{titleFor(r.config)}</td>
                    {cols.map((k) => (
                      <td key={k}>{columns[k](r)}</td>
                    ))}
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
  const visible = b.runs
    .filter((r) => r.visible)
    .sort(
      (a, d) => Number(d.id === b.current?.id) - Number(a.id === b.current?.id),
    );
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
    const columns = charts.length === 1 ? 1 : 2;
    const ratio = charts[0].width / Math.max(1, charts[0].clientWidth);
    const series = visible.filter(
      (t) => t.mode === visible[0]?.mode && t.points.length,
    );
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
            disabled={!b.plot}
            title="Fit axes"
            onClick={() => b.fitSet((n) => n + 1)}
          >
            <Maximize />
            <span>Fit</span>
          </button>
          <button
            disabled={!b.plot || !visible.length}
            title="Save plot"
            onClick={exportPng}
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
      {b.plot ? (
        <div
          className={"plotGrid " + (b.views.length > 1 ? "split" : "")}
          ref={plots}
          style={{
            gridTemplateRows:
              "repeat(" + Math.ceil(b.views.length / 2) + ",minmax(0,1fr))",
          }}
        >
          {b.views.map((view) => (
            <Plot key={view} view={view} visible={visible} b={b} />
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
      <TraceTable b={b} />
      <div className="plotStatus between">
        <span>{b.device?.label ?? "Disconnected"}</span>
        {b.current ? (
          <span>
            {b.views.includes("Time") && b.settings.lastN
              ? "Last " + num(b.settings.lastN) + " in view   ·   "
              : ""}
            {num(b.current.points.length)} pts{" "}
            {b.current.points.length > 1 && b.current.points.at(-1)![2] > 0
              ? "  ·  " +
                (
                  (b.current.points.length - 1) /
                  (b.current.points.at(-1)![2] - b.current.points[0][2])
                ).toFixed(1) +
                " Sa/s"
              : ""}
          </span>
        ) : (
          <span>Drag to pan · Scroll to zoom · Double-click to fit</span>
        )}
      </div>
    </div>
  );
}
