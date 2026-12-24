import { tip } from "./help/tip";
import { plotHelp } from "./help/analysis";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { GripVertical } from "lucide-react";
import { SourcePreview } from "./SourcePreview";
import type { Bench } from "./useBench";
import "./programSplit.css";

const initial = 60;

// Keeping the same plot subtree mounted is what preserves its axis transform.
// Only the measured pane owns plot export, cursors and the trace legend.
export function ProgramSplit({
  b,
  open,
  close,
  children,
}: {
  b: Bench;
  open: boolean;
  close: () => void;
  children: ReactNode;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const [percent, set] = useState(initial);
  useLayoutEffect(() => {
    // When the preview replaces the chart, its opener is no longer focusable.
    if (
      open &&
      panel.current?.querySelector<HTMLElement>(".planGrip")?.offsetWidth === 0
    )
      panel.current
        ?.querySelector<HTMLButtonElement>(".closePlan")
        ?.focus({ preventScroll: true });
  }, [open]);
  function size(value: number) {
    set(Math.min(68, Math.max(46, Math.round(value))));
  }
  return (
    <div className={"plotGroup" + (open ? " withPlan" : "")} ref={panel}>
      <div
        className="readingPane"
        style={open ? { width: percent + "%" } : undefined}
      >
        {children}
      </div>
      {open && (
        <>
          <div
            className="planGrip"
            tabIndex={0}
            role="separator"
            aria-label="Resize plots and next program"
            aria-orientation="vertical"
            aria-valuenow={percent}
            aria-valuemin={46}
            aria-valuemax={68}
            {...tip(plotHelp.resize)}
            onPointerDown={(e) => {
              if (e.button === 0)
                e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onPointerMove={(e) => {
              if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
              const box = panel.current!.getBoundingClientRect();
              size(((e.clientX - box.left) * 100) / box.width);
            }}
            onDoubleClick={() => set(initial)}
            onKeyDown={(e) => {
              if (e.key === "ArrowLeft") size(percent - 2);
              else if (e.key === "ArrowRight") size(percent + 2);
              else if (e.key === "Home") size(46);
              else if (e.key === "End") size(68);
              else if (e.key === "Enter") set(initial);
              else return;
              e.preventDefault();
            }}
          >
            <GripVertical />
          </div>
          <section className="planPane" aria-label="Next program">
            <SourcePreview
              key={b.preview ? "validated" : "pending"}
              b={b}
              showPlots={() => {
                close();
                requestAnimationFrame(() =>
                  panel.current
                    ?.querySelector<HTMLButtonElement>(".nextPreview")
                    ?.focus(),
                );
              }}
              next
            />
          </section>
        </>
      )}
    </div>
  );
}
