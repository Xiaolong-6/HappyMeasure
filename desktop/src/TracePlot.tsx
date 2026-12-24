import { tip } from "./help/tip";
import { plotHelp } from "./help/analysis";
import { RotateCcw } from "lucide-react";
import type { PlotCursors } from "./plotCursors";
import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { paint, type ChartOptions, type CursorAnchor } from "./plotCanvas";
import { needsPointIndex, type Extent } from "./plotMath";

export type { XYPoint, PlotTrace, PlotView } from "./plotMath";

interface PlotProps extends ChartOptions {
  fitKey: number;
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

function mount(
  base: HTMLCanvasElement,
  overlay: HTMLCanvasElement,
  initial: PlotProps,
  setManual: (manual: boolean) => void,
) {
  let options = initial;
  let axis = axisKey(initial);
  let zoom: Extent | null = null;
  let linked: CursorAnchor | undefined;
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
    if (origin !== overlay && group() === key && !drag && !pointer) {
      linked = value;
      chart?.cursor(null, value);
    }
  }

  // Coalesce updates until the next frame. A press must see the committed
  // traces even if the frame after a view or visibility change is pending.
  function flushPaint() {
    if (!repaint) return false;
    repaint = false;
    chart = paint(base, overlay, options, zoom);
    return true;
  }
  // Cursor-only changes touch the overlay, excluded from image export.
  function request(full = false) {
    if (disposed) return;
    repaint ||= full;
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      const painted = flushPaint();
      if (pointer) broadcast(chart?.cursor(pointer));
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
    chart?.cursor(null);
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
    } else {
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
    if (options.cursors?.active) {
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
      options = next;
      axis = nextAxis;
      if (reset) fit();
      else request(true);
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
  const chart = useRef<ReturnType<typeof mount> | undefined>(undefined);
  useLayoutEffect(() => {
    const controller = mount(
      canvasRef.current!,
      overlay.current!,
      props,
      setManual,
    );
    chart.current = controller;
    return () => controller.destroy();
  }, [canvasRef]);
  useLayoutEffect(() => chart.current?.refresh(props));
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
      {manual && (
        <button
          className="resumeFit"
          {...tip(plotHelp.resume)}
          onClick={() => chart.current?.fit()}
        >
          <RotateCcw />
          {view === "Time" ? "Time held" : "Zoomed"} · Fit
        </button>
      )}
    </>
  );
}
