import { useLayoutEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Copy, Plus, Trash2 } from "lucide-react";

const columns = ["Start", "Stop", "Step"];
export const rowLimit = 100;

// The engine parses plain base-unit text. Reorder original fields verbatim,
// including significant digits and any incomplete entries. No local planner.
export function SegmentRows({
  rows,
  unit,
  update,
}: {
  rows: string[][];
  unit: string;
  update: (next: string[][]) => void;
}) {
  const [selected, select] = useState(0);
  const index = Math.min(selected, rows.length - 1);
  const grid = useRef<HTMLDivElement>(null);
  const focus = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (focus.current === null) return;
    grid.current?.querySelectorAll("input")[focus.current]?.focus();
    focus.current = null;
  });

  function apply(next: string[][], i: number, column = 0) {
    focus.current = i * columns.length + column;
    select(i);
    update(next);
  }
  function move(delta: number) {
    const next = rows.slice();
    next.splice(index, 1);
    next.splice(index + delta, 0, rows[index]);
    apply(next, index + delta);
  }
  const last = rows.length - 1;
  const full = rows.length >= rowLimit;
  const actions = [
    {
      label: "Move row " + (index + 1) + " up",
      disabled: index === 0,
      icon: ArrowUp,
      run: () => move(-1),
    },
    {
      label: "Move row " + (index + 1) + " down",
      disabled: index === last,
      icon: ArrowDown,
      run: () => move(1),
    },
    {
      label: "Duplicate row " + (index + 1),
      disabled: full,
      icon: Copy,
      run: () => {
        const next = rows.slice();
        next.splice(index + 1, 0, rows[index]);
        apply(next, index + 1);
      },
    },
    {
      label: "Remove row " + (index + 1),
      disabled: last === 0,
      icon: Trash2,
      run: () =>
        apply(
          rows.filter((_, i) => i !== index),
          Math.min(index, last - 1),
        ),
    },
  ];
  return (
    <div
      className="segmentSheet"
      role="group"
      aria-label={"Source segments in " + unit}
    >
      <div className="segmentGrid" ref={grid}>
        <div className="segmentHead" aria-hidden>
          <span>#</span>
          {columns.map((label) => (
            <span key={label}>
              {label} <b>{unit}</b>
            </span>
          ))}
        </div>
        {rows.map((r, i) => (
          <div className="segmentLine" key={i} data-selected={i === index}>
            <button
              type="button"
              aria-pressed={i === index}
              aria-label={"Select row " + (i + 1)}
              onClick={() => select(i)}
            >
              {i + 1}
            </button>
            {r.map((v, j) => (
              <input
                key={j}
                className="quantity"
                aria-label={columns[j] + " row " + (i + 1)}
                title={v.trim() + " " + unit}
                value={v}
                spellCheck={false}
                autoComplete="off"
                onFocus={(e) => {
                  select(i);
                  e.target.select();
                }}
                onChange={(e) => {
                  const next = rows.slice();
                  next[i] = r.slice();
                  next[i][j] = e.target.value;
                  update(next);
                }}
              />
            ))}
          </div>
        ))}
      </div>
      <div className="segmentTools">
        <button
          type="button"
          disabled={full}
          onClick={() =>
            apply([...rows, [rows[last][1], "", ""]], rows.length, 1)
          }
        >
          <Plus />
          Add segment
        </button>
        <span>Row {index + 1}</span>
        {actions.map(({ label, disabled, icon: Icon, run }) => (
          <button
            type="button"
            key={Icon.displayName}
            title={label}
            aria-label={label}
            disabled={disabled}
            onClick={run}
          >
            <Icon />
          </button>
        ))}
      </div>
      {full && (
        <small className="muted">
          Use Text to add more than {rowLimit} rows.
        </small>
      )}
    </div>
  );
}
