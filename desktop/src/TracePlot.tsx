import { useLayoutEffect, useRef, type RefObject } from "react";
import { paint, type ChartOptions } from "./plotCanvas";
import type { Extent } from "./plotMath";

export type { XYPoint, PlotTrace, PlotView } from "./plotMath";

interface PlotProps extends ChartOptions {
  fitKey: number;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  cursorGroup?: string;
}
type Pointer = { x: number; y: number };

function mount(
  base: HTMLCanvasElement,
  overlay: HTMLCanvasElement,
  initial: PlotProps,
) {
  let options = initial;
  let zoom: Extent | null = null;
  let chart: ReturnType<typeof paint>;
  let drag: { from: Pointer; original: NonNullable<typeof chart> } | undefined;
  let pointer: Pointer | null = null;
  let frame = 0;
  let repaint = false;
  let disposed = false;
  function group() {
    const axis =
      options.view === "Time"
        ? "time"
        : (options.traces[0]?.mode ?? options.sourceMode);
    return options.cursorGroup ? options.cursorGroup + "-" + axis : "";
  }
  function broadcast(value?: number) {
    if (group())
      window.dispatchEvent(
        new CustomEvent("hm-plot-cursor", {
          detail: { origin: overlay, group: group(), value },
        }),
      );
  }
  function receive(event: Event) {
    const { origin, group: key, value } = (event as CustomEvent).detail;
    if (origin !== overlay && group() === key && !drag && !pointer)
      chart?.cursor(null, value);
  }

  // At most one paint per animation frame. Cursor-only changes touch the
  // overlay canvas, which is intentionally excluded from image export.
  function request(full = false) {
    if (disposed) return;
    repaint ||= full;
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      if (repaint) chart = paint(base, overlay, options, zoom);
      repaint = false;
      if (pointer) broadcast(chart?.cursor(pointer));
    });
  }
  function position(event: MouseEvent) {
    const rect = overlay.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }
  function leave() {
    pointer = null;
    chart?.cursor(null);
    broadcast();
  }
  function down(event: PointerEvent) {
    if (!chart || event.button !== 0) return;
    const from = position(event);
    if (!chart.inside(from)) return;
    leave();
    drag = { from, original: chart };
    overlay.setPointerCapture(event.pointerId);
    overlay.style.cursor = "grabbing";
  }
  function move(event: PointerEvent) {
    const p = position(event);
    if (drag) {
      zoom = drag.original.zoomAt(drag.from, 1, {
        x: p.x - drag.from.x,
        y: p.y - drag.from.y,
      });
      request(true);
    } else {
      pointer = p;
      request();
    }
  }
  function release() {
    drag = undefined;
    overlay.style.cursor = "crosshair";
  }
  function wheel(event: WheelEvent) {
    if (drag || !chart || !event.deltaY) return;
    const p = position(event);
    const next = chart.zoomAt(p, event.deltaY > 0 ? 1.25 : 0.8);
    if (!next) return;
    event.preventDefault();
    zoom = next;
    pointer = p;
    request(true);
  }
  function fit() {
    zoom = null;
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
  overlay.addEventListener("pointerleave", leave);
  overlay.addEventListener("lostpointercapture", release);
  overlay.addEventListener("dblclick", fit);
  overlay.addEventListener("wheel", wheel, { passive: false });
  void document.fonts.ready.then(resize);
  return {
    refresh(next: PlotProps) {
      const reset =
        next.fitKey !== options.fitKey ||
        next.view !== options.view ||
        next.lastN !== options.lastN ||
        next.traces[0]?.mode !== options.traces[0]?.mode;
      options = next;
      if (reset) fit();
      else request(true);
    },
    destroy() {
      disposed = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("resize", resize);
      window.removeEventListener("hm-plot-cursor", receive);
      overlay.removeEventListener("pointermove", move);
      overlay.removeEventListener("pointerdown", down);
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
  const overlay = useRef<HTMLCanvasElement>(null);
  const chart = useRef<ReturnType<typeof mount> | undefined>(undefined);
  useLayoutEffect(() => {
    const controller = mount(canvasRef.current!, overlay.current!, props);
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
          traces
            .map((t) => t.name + " (" + t.points.length + " points)")
            .join(", ")
        }
      />
      <canvas
        ref={overlay}
        aria-hidden="true"
        style={{ ...fill, cursor: "crosshair", touchAction: "none" }}
      />
    </>
  );
}
