import { tip } from "./help/tip";
import { plotHelp } from "./help/analysis";
import { BoundsEditor, SharedReading, type Reading } from "./PlotInspect";
import {
  intervalBounds,
  sweepTurn,
  type SweepFilter,
  type TimeJump,
  type Rulers,
} from "./plotTools";
import { RotateCcw, ChartNoAxesColumn, Axis3d } from "lucide-react";
import type { PlotCursors } from "./plotCursors";
import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { paint, type ChartOptions, type CursorAnchor } from "./plotCanvas";
import { needsPointIndex, type Extent } from "./plotMath";

export type { XYPoint, PlotTrace, PlotView } from "./plotMath";

interface PlotProps extends ChartOptions {
  fitKey: number;
  timeJump?: TimeJump;
  onTimeJump?: () => void;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  cursorGroup?: string;
  scrollable?: boolean;
  cursors?: PlotCursors;
  onSelectTrace?: (id: string) => void;
  onManualChange?: (held: boolean) => void;
}
type Pointer = { x: number; y: number };

function axisKey({ view, traces, sourceMode }: PlotProps) {
  const mode = sourceMode ?? traces[0]?.mode ?? "VOLT";
  return view === "Time"
    ? mode + (needsPointIndex(traces, mode) ? "-index" : "-seconds")
    : mode;
}

function canShare({ view, traces, sourceMode }: PlotProps) {
  const matching = traces.filter(
    (t) => t.mode === (sourceMode ?? traces[0]?.mode) && t.points.length,
  );
  return (
    matching.length > 1 ||
    (view === "Linear" && matching.length === 1 && sweepTurn(matching[0]) > 0)
  );
}

function mount(
  base: HTMLCanvasElement,
  overlay: HTMLCanvasElement,
  initial: PlotProps,
  setManual: (manual: boolean) => void,
  tools: HTMLDivElement,
  setReading: (reading: Reading) => void,
  setShared: (shared: boolean) => void,
) {
  let options = initial;
  let axis = axisKey(initial);
  let zoom: Extent | null = null;
  let linked: CursorAnchor | undefined;
  let shared = false;
  let direction: SweepFilter = "Both";
  let chosen: CursorAnchor | undefined;
  function setZoom(next: Extent | null) {
    const changed = !!next !== !!zoom;
    zoom = next;
    if (changed) {
      setManual(!!zoom);
      options.onManualChange?.(!!zoom);
    }
  }
  let chart: ReturnType<typeof paint>;
  let drag:
    | {
        id: number;
        moved: boolean;
        from: Pointer;
        original: NonNullable<typeof chart>;
      }
    | undefined;
  let pointer: Pointer | null = null;
  let frame = 0;
  let repaint = false;
  let disposed = false;
  function group() {
    return options.cursorGroup ? options.cursorGroup + "-" + axis : "";
  }
  function broadcast(value?: CursorAnchor) {
    if (group())
      window.dispatchEvent(
        new CustomEvent("hm-plot-cursor", {
          detail: { origin: overlay, group: group(), value },
        }),
      );
  }
  function receive(event: Event) {
    const { origin, group: key, value } = (event as CustomEvent).detail;
    if (!shared && origin !== overlay && group() === key && !drag && !pointer) {
      linked = value;
      chart?.cursor(null, value);
    }
  }

  // Coalesce updates until the next frame. A press must see the committed
  // traces even if the frame after a view or visibility change is pending.
  function flushPaint() {
    if (!repaint) return false;
    repaint = false;
    chart = paint(base, overlay, options, zoom, base, tools.offsetWidth);
    return true;
  }
  function compare(step = 0) {
    chart?.cursor(null);
    const reading = chart?.inspect(chosen, step, direction);
    if (reading) chosen = reading.anchor;
    setReading(reading);
  }
  function toggleShared() {
    leave();
    shared = !shared;
    direction = "Both";
    chosen = undefined;
    setShared(shared);
    if (shared) {
      base.scrollIntoView({ block: "nearest" });
      flushPaint();
      compare();
    } else {
      chart?.cursor(null);
      setReading(undefined);
    }
  }
  // Cursor-only changes touch the overlay, excluded from image export.
  function request(full = false) {
    if (disposed) return;
    repaint ||= full;
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      const painted = flushPaint();
      if (shared) compare();
      else if (pointer) broadcast(chart?.cursor(pointer));
      else if (painted) chart?.cursor(null, linked);
    });
  }
  function position(event: MouseEvent) {
    const rect = overlay.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }
  function leave() {
    pointer = null;
    linked = undefined;
    if (!shared) chart?.cursor(null);
    broadcast();
  }
  function down(event: PointerEvent) {
    if (event.button !== 0 || drag) return;
    if (options.scrollable && event.pointerType === "touch") return;
    if (flushPaint()) chart?.cursor(null, linked);
    if (!chart) return;
    const from = position(event);
    if (!chart.inside(from)) return;
    leave();
    drag = { id: event.pointerId, moved: false, from, original: chart };
    overlay.setPointerCapture(event.pointerId);
    overlay.style.cursor = "grabbing";
  }
  function move(event: PointerEvent) {
    const p = position(event);
    if (drag) {
      if (event.pointerId !== drag.id) return;
      if (!drag.moved && Math.hypot(p.x - drag.from.x, p.y - drag.from.y) < 4)
        return;
      drag.moved = true;
      const next = drag.original.zoomAt(drag.from, 1, {
        x: p.x - drag.from.x,
        y: p.y - drag.from.y,
      });
      if (next) setZoom(next);
      request(true);
    } else if (!shared) {
      linked = undefined;
      pointer = p;
      request();
    }
  }
  function up(event: PointerEvent) {
    if (!drag || event.pointerId !== drag.id) return;
    const { moved, original } = drag;
    release();
    if (moved) return;
    const p = position(event);
    if (shared) {
      const hit = original.pickSample(p);
      if (hit) {
        chosen = {
          id: hit.s.trace.id,
          index: hit.s.start + hit.i,
          x: hit.s.x[hit.i],
        };
        compare();
        tools
          .querySelector<HTMLButtonElement>(".toggleShared")
          ?.focus({ preventScroll: true });
      }
    } else if (options.cursors?.active) {
      const hit = original.pickSample(p);
      if (hit) {
        options.cursors.pin(hit.s.trace.id, hit.s.start + hit.i);
        options.onSelectTrace?.(hit.s.trace.id);
      }
    } else if (options.onSelectTrace) {
      const id = original.pickCurve(p);
      if (id) options.onSelectTrace(id);
    }
  }
  function release() {
    drag = undefined;
    overlay.style.cursor = "crosshair";
  }
  function wheel(event: WheelEvent) {
    if (drag || !chart || !event.deltaY) return;
    if (options.scrollable && !event.shiftKey) return;
    const p = position(event);
    const next = chart.zoomAt(p, event.deltaY > 0 ? 1.25 : 0.8);
    if (!next) return;
    event.preventDefault();
    setZoom(next);
    pointer = p;
    request(true);
  }
  function fit() {
    setZoom(null);
    release();
    request(true);
  }

  const observer = new ResizeObserver(() => request(true));
  observer.observe(base);
  observer.observe(tools);
  const resize = () => request(true);
  window.addEventListener("resize", resize);
  window.addEventListener("hm-plot-cursor", receive);
  overlay.addEventListener("pointermove", move);
  overlay.addEventListener("pointerdown", down);
  overlay.addEventListener("pointerup", up);
  overlay.addEventListener("pointerleave", leave);
  overlay.addEventListener("lostpointercapture", release);
  overlay.addEventListener("dblclick", fit);
  overlay.addEventListener("wheel", wheel, { passive: false });
  void document.fonts.ready.then(resize);
  return {
    fit,
    getRulers() {
      flushPaint();
      return chart?.rulers;
    },
    apply(next: Extent) {
      leave();
      setZoom(next);
      request(true);
    },
    toggleShared,
    filter(value: SweepFilter) {
      direction = value;
      flushPaint();
      compare();
    },
    step(n: number) {
      flushPaint();
      compare(n);
    },
    refresh(next: PlotProps) {
      const nextAxis = axisKey(next);
      const reset =
        next.fitKey !== options.fitKey ||
        next.view !== options.view ||
        next.lastN !== options.lastN ||
        nextAxis !== axis;
      if (nextAxis !== axis) {
        broadcast();
        linked = undefined;
      }
      if (
        shared &&
        (nextAxis !== axis ||
          next.cursors?.active ||
          !canShare(next) ||
          (chosen && !next.traces.some((t) => t.id === chosen?.id)))
      )
        toggleShared();
      options = next;
      axis = nextAxis;
      if (reset) fit();
      else request(true);
      if (next.view === "Time" && next.timeJump) {
        const jump = next.timeJump;
        const trace = next.traces.find((t) => t.id === jump.id);
        const target =
          trace && intervalBounds(trace, jump, axis.endsWith("-index"));
        if (target) {
          leave();
          setZoom(target);
          base.scrollIntoView({ block: "nearest" });
          request(true);
        }
        next.onTimeJump?.();
      }
    },
    destroy() {
      disposed = true;
      if (zoom) options.onManualChange?.(false);
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("resize", resize);
      window.removeEventListener("hm-plot-cursor", receive);
      overlay.removeEventListener("pointermove", move);
      overlay.removeEventListener("pointerdown", down);
      overlay.removeEventListener("pointerup", up);
      overlay.removeEventListener("pointerleave", leave);
      overlay.removeEventListener("lostpointercapture", release);
      overlay.removeEventListener("dblclick", fit);
      overlay.removeEventListener("wheel", wheel);
      leave();
    },
  };
}

const fill = {
  position: "absolute",
  inset: 0,
  width: "100%",
  height: "100%",
} as const;

export function TracePlot(props: PlotProps) {
  const { canvasRef, view, traces } = props;
  const plotted = traces.filter(
    (t) => t.points.length && t.mode === (props.sourceMode ?? traces[0]?.mode),
  );
  const overlay = useRef<HTMLCanvasElement>(null);
  const [manual, setManual] = useState(false);
  const [shared, setShared] = useState(false);
  const [reading, setReading] = useState<Reading>();
  const [editing, edit] = useState<Rulers>();
  const tools = useRef<HTMLDivElement>(null);
  const axis = axisKey(props);
  useLayoutEffect(
    () => edit(undefined),
    [axis, props.fitKey, props.lastN, view, !plotted.length],
  );
  const chart = useRef<ReturnType<typeof mount> | undefined>(undefined);
  useLayoutEffect(() => {
    const controller = mount(
      canvasRef.current!,
      overlay.current!,
      props,
      setManual,
      tools.current!,
      setReading,
      setShared,
    );
    chart.current = controller;
    return () => controller.destroy();
  }, [canvasRef]);
  useLayoutEffect(() => chart.current?.refresh(props), [props]);
  return (
    <>
      <canvas
        ref={canvasRef}
        style={fill}
        role="img"
        aria-label={
          view +
          " plot. " +
          plotted
            .map(
              (t) =>
                (t.no ? "Trace " + t.no + " · " : "") +
                t.name +
                " (" +
                t.points.length +
                " points)",
            )
            .join(", ")
        }
      />
      <canvas
        ref={overlay}
        aria-hidden="true"
        style={{
          ...fill,
          cursor: "crosshair",
          touchAction: props.scrollable ? "pan-y" : "none",
        }}
      />
      {shared && (
        <SharedReading
          reading={reading}
          filter={(value) => chart.current?.filter(value)}
          step={(n) => chart.current?.step(n)}
          close={() => chart.current?.toggleShared()}
        />
      )}
      <div className="axisTools" ref={tools}>
        {manual && (
          <button
            className="resumeFit"
            {...tip(plotHelp.resume)}
            onClick={() => chart.current?.fit()}
          >
            <RotateCcw />
            <span>{view === "Time" ? "Time held" : "Zoomed"} ·</span> Fit
          </button>
        )}
        {canShare(props) && (
          <button
            className="toggleShared"
            aria-label="Shared X cursor"
            aria-pressed={shared}
            disabled={props.cursors?.active}
            {...tip({
              title: "Shared X cursor",
              body: props.cursors?.active
                ? "Turn off A/B to compare readings across traces."
                : "Click a sample to compare readings at the same X. Linear separates the two legs of a single return sweep.",
              shortcut: "← → step along the selected curve",
            })}
            onClick={() => chart.current?.toggleShared()}
            onKeyDown={(e) => {
              if (shared && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
                e.preventDefault();
                chart.current?.step(e.key === "ArrowRight" ? 1 : -1);
              }
            }}
          >
            <ChartNoAxesColumn />
            <span>Shared X</span>
          </button>
        )}
        {plotted.length > 0 && (
          <div>
            <button
              aria-label="Axis limits"
              aria-expanded={!!editing}
              {...tip({
                title: "Axis limits",
                body: "Set X and Y limits for this plot. Fit axes restores automatic scaling.",
              })}
              onClick={() =>
                edit(editing ? undefined : chart.current?.getRulers())
              }
            >
              <Axis3d />
              <span>Axes</span>
            </button>
            {editing && (
              <BoundsEditor
                rulers={editing}
                close={() => edit(undefined)}
                apply={(value) => {
                  chart.current?.apply(value);
                  edit(undefined);
                }}
              />
            )}
          </div>
        )}
      </div>
    </>
  );
}
