import { useId, useRef } from "react";
import type { PlotFormat } from "./plotExport";
import { tip } from "./help/tip";
import { plotHelp, viewTip } from "./help/analysis";
import {
  ArrowDownToLine,
  Expand,
  Shrink,
  Columns2,
  BetweenVerticalStart,
  Eye,
  EyeOff,
  Maximize,
  Settings2,
} from "lucide-react";
import type { Trace } from "./model";
import type { Bench } from "./useBench";
import type { PlotView } from "./plotMath";
import type { PlotCursors } from "./plotCursors";
import "./plotToolbar.css";
const views: PlotView[] = ["Linear", "Log", "V/I", "dV/dI", "Time"];

type Tools = {
  b: Bench;
  mode: Trace["mode"];
  hasData: boolean;
  cursors: PlotCursors;
  toggle: (view: PlotView) => void;
  exportPlot: (format: PlotFormat) => void;
  preview?: () => void;
  next?: () => void;
  split: boolean;
};

export function PlotToolbar({
  b,
  mode,
  hasData,
  cursors,
  toggle,
  exportPlot,
  preview,
  next,
  split,
}: Tools) {
  return (
    <div className="plotBar row">
      <div
        className="row viewButtons"
        role="group"
        aria-label="Plot views · Select one or more"
      >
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
      {preview && (
        <button
          {...tip(plotHelp.preview)}
          className="nextPreview"
          onClick={preview}
        >
          Preview
        </button>
      )}
      {next && (
        <button
          className="nextPreview"
          {...tip(split ? plotHelp.back : plotHelp.next)}
          aria-label="Preview next program"
          aria-pressed={split}
          onClick={next}
        >
          <Columns2 />
          <span>
            Next<span> program</span>
          </span>
        </button>
      )}
      <div className="row controls" role="group" aria-label="Plot tools">
        <button
          {...tip(plotHelp.cursors)}
          aria-label="A/B cursors"
          aria-pressed={cursors.active}
          disabled={!b.plot || (!hasData && !cursors.active)}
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
        </button>
        <SavePlot disabled={!b.plot || !hasData} save={exportPlot} />
        <button
          {...tip(plotHelp.options)}
          aria-label="Plot options"
          onClick={() => b.open("Plot options")}
        >
          <Settings2 />
        </button>
        <button
          className="plot-toggle"
          aria-label={b.plot ? "Hide plot" : "Show plot"}
          {...tip(b.plot ? plotHelp.hide : plotHelp.show)}
          onClick={() => b.setPlot(!b.plot)}
        >
          {b.plot ? <Eye /> : <EyeOff />}
        </button>
        {b.canFocus && (hasData || b.plotFocus) && (
          <button
            className="plotFocus"
            aria-label={b.plotFocus ? "Exit plot focus" : "Focus plots"}
            aria-pressed={b.plotFocus}
            {...tip(b.plotFocus ? plotHelp.restore : plotHelp.focus)}
            onClick={() => b.setPlotFocus(!b.plotFocus)}
          >
            {b.plotFocus ? <Shrink /> : <Expand />}
            <span>{b.plotFocus ? "Exit focus" : "Focus"}</span>
          </button>
        )}
      </div>
    </div>
  );
}

// A top-layer popover stays outside scrollable chart cells and never
// intercepts the live Escape / Stop shortcut. The trigger keeps its footprint.
function SavePlot({
  disabled,
  save,
}: {
  disabled: boolean;
  save: Tools["exportPlot"];
}) {
  const id = useId();
  const menu = useRef<HTMLDivElement>(null);
  return (
    <>
      <button
        disabled={disabled}
        {...tip(plotHelp.export)}
        aria-label="Save plot"
        popoverTarget={id}
        onClick={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          menu.current!.style.top =
            Math.min(innerHeight - 140, box.bottom + 5) + "px";
          menu.current!.style.right =
            Math.max(8, innerWidth - box.right) + "px";
        }}
      >
        <ArrowDownToLine />
        <span>Save plot</span>
      </button>
      <div
        popover="auto"
        role="group"
        aria-label="Plot format"
        ref={menu}
        id={id}
        className="plotFormats"
      >
        {(["png", "svg", "pdf"] as const).map((format) => (
          <button
            key={format}
            aria-label={"Save " + format.toUpperCase()}
            disabled={disabled}
            onClick={() => {
              menu.current?.hidePopover();
              requestAnimationFrame(() => save(format));
            }}
          >
            <b>{format.toUpperCase()}</b>
            {format === "png"
              ? "Image"
              : format === "svg"
                ? "Vector image"
                : "Vector document"}
          </button>
        ))}
      </div>
    </>
  );
}
