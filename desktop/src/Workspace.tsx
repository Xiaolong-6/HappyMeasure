import { tip } from "./help/tip";
import { plotHelp, viewTip } from "./help/analysis";
import { useLayoutEffect, useRef, useState } from "react";
import {
  ArrowDownToLine,
  ChartNoAxesCombined,
  Columns2,
  BetweenVerticalStart,
  Eye,
  EyeOff,
  Maximize,
  Settings2,
} from "lucide-react";
import { TracePlot, type PlotView } from "./TracePlot";
import type { Trace } from "./model";
import { PlotStatus, plotColor } from "./PlotStatus";
import { plotMode } from "./plotMath";
import type { Bench } from "./useBench";
import { usePlotCursors, CursorReadout, type PlotCursors } from "./plotCursors";
import "./charts.css";
import { SourcePreview } from "./SourcePreview";
import { ProgramSplit } from "./ProgramSplit";
import { TraceTable } from "./TraceTable";
export { FileInput, columnNames } from "./TraceTable";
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
        color: plotColor(t, true),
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
export function Workspace({ b }: { b: Bench }) {
  const plots = useRef<HTMLDivElement>(null);
  const [showPlan, setShowPlan] = useState(true);
  const [nextOpen, openNext] = useState(false);
  const allowPlan = !b.active && !b.outputFault && !b.incomplete;
  const canPreview = !b.runs.length && allowPlan && b.setup;
  const planning = canPreview && showPlan && b.plot;
  const nextAvailable = !!b.runs.length && allowPlan && b.plot;
  const latest = b.runs[0]?.id;
  // A new acquisition or import returns focus to data. Merely selecting
  // a different trace or revalidating the draft must leave both panes intact.
  useLayoutEffect(() => {
    openNext(false);
  }, [latest, nextAvailable]);
  const split = nextAvailable && nextOpen;
  const visible = b.runs.filter((r) => r.visible);
  const mode = plotMode(
    visible,
    b.current?.visible ? b.current.mode : (visible[0]?.mode ?? b.config.mode),
  );
  // The meter and export selection can still describe a hidden trace.
  // Label the plot statistics with a trace that actually shares its axes.
  const series = visible.filter((r) => r.mode === mode && r.points.length);
  const shown = series.find((r) => r.id === b.current?.id) ?? series[0];
  const [scrollable, setScrollable] = useState(false);
  const [heldTime, setHeldTime] = useState(false);
  const [highlight, setHighlight] = useState<string>();
  const cursors = usePlotCursors(series, b.current?.id);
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
  }, [b.plot, b.views, planning]);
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
      ctx.fillStyle = plotColor(t, b.settings.dark);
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
      {planning ? (
        <SourcePreview
          key={b.preview ? "validated" : "pending"}
          b={b}
          showPlots={() => setShowPlan(false)}
        />
      ) : (
        <ProgramSplit b={b} open={split} close={() => openNext(false)}>
          <div className="plotBar between">
            <div
              className="row viewButtons"
              role="group"
              aria-label="Plot views · Select one or more"
            >
              {canPreview && (
                <button
                  {...tip(plotHelp.preview)}
                  onClick={() => {
                    setShowPlan(true);
                    b.setPlot(true);
                  }}
                >
                  Preview
                </button>
              )}
              {nextAvailable && (
                <button
                  className="nextPreview"
                  {...tip(split ? plotHelp.back : plotHelp.next)}
                  aria-label="Preview next program"
                  aria-pressed={split}
                  onClick={() => openNext(!split)}
                >
                  <Columns2 />
                  <span>
                    Next<span> program</span>
                  </span>
                </button>
              )}
              {views.map((v) => (
                <button
                  key={v}
                  {...tip(viewTip(v, mode))}
                  aria-pressed={b.views.includes(v)}
                  className={"view-" + v.toLowerCase()}
                  onClick={() => toggle(v)}
                >
                  {v}
                </button>
              ))}
            </div>
            <div className="row controls" role="group" aria-label="Plot tools">
              <button
                {...tip(plotHelp.cursors)}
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
                {...tip(plotHelp.fit)}
                aria-label="Fit axes"
                onClick={() => b.fitSet((n) => n + 1)}
              >
                <Maximize />
                <span>Fit</span>
              </button>
              <button
                disabled={!b.plot || !series.length}
                {...tip(plotHelp.export)}
                aria-label="Save plot"
                onClick={() => requestAnimationFrame(exportPng)}
              >
                <ArrowDownToLine />
                <span>Save plot</span>
              </button>
              <button
                {...tip(plotHelp.options)}
                aria-label="Plot options"
                onClick={() => b.open("Plot options")}
              >
                <Settings2 />
                <span>Options</span>
              </button>
              <button
                className="plot-toggle"
                aria-label={b.plot ? "Hide plot" : "Show plot"}
                {...tip(b.plot ? plotHelp.hide : plotHelp.show)}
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
              <button
                className="outline"
                {...tip(plotHelp.show)}
                onClick={() => b.setPlot(true)}
              >
                Show plot
              </button>
            </div>
          )}
          <PlotStatus
            b={b}
            series={series}
            shown={shown}
            highlight={setHighlight}
            heldTime={heldTime}
            scrollable={scrollable}
          />
        </ProgramSplit>
      )}
      <TraceTable b={b} mode={mode} highlight={setHighlight} />
    </div>
  );
}
