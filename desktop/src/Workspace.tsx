import { useLayoutEffect, useRef, useState } from "react";
import { ChartNoAxesCombined } from "lucide-react";
import { tip } from "./help/tip";
import { plotHelp } from "./help/analysis";
import { plotImage, type PlotFormat } from "./plotExport";
import { PlotToolbar } from "./PlotToolbar";
import { TracePlot, type PlotView } from "./TracePlot";
import type { Trace } from "./model";
import { PlotStatus } from "./PlotStatus";
import { plotColor } from "./plotLegend";
import { plotMode } from "./plotMath";
import type { Bench } from "./useBench";
import { usePlotCursors, CursorReadout, type PlotCursors } from "./plotCursors";
import "./charts.css";
import { SourcePreview } from "./SourcePreview";
import { ProgramSplit } from "./ProgramSplit";
import { TraceTable } from "./TraceTable";
export { FileInput, columnNames } from "./TraceTable";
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
        timeJump={view === "Time" ? b.timeJump : undefined}
        onTimeJump={() => b.jumpTo(undefined)}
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
  const cursors = usePlotCursors(series, b.current?.id, b.timeJump);
  useLayoutEffect(() => {
    if (b.timeJump) openNext(false);
  }, [b.timeJump]);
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
  async function exportPlot(format: PlotFormat) {
    if (!plots.current) return;
    try {
      const file = await plotImage(
        plots.current,
        series,
        b.settings.dark,
        format,
      );
      await b.download("HappyMeasure-plot." + format, file);
    } catch (reason) {
      b.error(reason instanceof Error ? reason.message : String(reason));
    }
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
          <PlotToolbar
            b={b}
            mode={mode}
            hasData={!!series.length}
            cursors={cursors}
            toggle={toggle}
            exportPlot={exportPlot}
            preview={
              canPreview
                ? () => {
                    setShowPlan(true);
                    b.setPlot(true);
                  }
                : undefined
            }
            next={nextAvailable ? () => openNext(!split) : undefined}
            split={split}
          />
          {b.plot && (
            <CursorReadout
              cursors={cursors}
              compare={
                b.active ||
                b.starting ||
                b.incomplete?.id === cursors.target?.id ||
                b.busy
                  ? undefined
                  : b.compareInterval
              }
            />
          )}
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
