import { tip } from "./help/tip";
import { editorHelp, segmentCell, segmentAction } from "./help/measurement";
import {
  useLayoutEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
} from "react";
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
  const [pasteError, warn] = useState("");
  const index = Math.min(selected, rows.length - 1);
  const grid = useRef<HTMLDivElement>(null);
  const focus = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (focus.current === null) return;
    const cell = grid.current?.querySelectorAll("input")[focus.current];
    cell?.focus();
    cell?.select();
    focus.current = null;
  });

  function apply(next: string[][], i: number, column = 0) {
    warn("");
    focus.current = i * columns.length + column;
    select(i);
    update(next);
  }
  function move(delta: number, column = 0) {
    const next = rows.slice();
    next.splice(index, 1);
    next.splice(index + delta, 0, rows[index]);
    apply(next, index + delta, column);
  }
  const last = rows.length - 1;
  const full = rows.length >= rowLimit;
  function key(e: KeyboardEvent<HTMLInputElement>, i: number, j: number) {
    if (e.nativeEvent.isComposing || e.ctrlKey || e.metaKey) return;
    if (e.key === "Enter" && !e.altKey) {
      e.preventDefault();
      const next = i * columns.length + j + (e.shiftKey ? -1 : 1);
      grid.current?.querySelectorAll("input")[next]?.focus();
    } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      const delta = e.key === "ArrowUp" ? -1 : 1;
      e.preventDefault();
      if (i + delta < 0 || i + delta > last) return;
      if (e.altKey) move(delta, j);
      else
        grid.current
          ?.querySelectorAll("input")
          [(i + delta) * columns.length + j]?.focus();
    }
  }

  // Spreadsheet blocks replace complete rows from the focused Start cell.
  // Never concatenate newlines into a single setpoint or truncate the block.
  function paste(e: ClipboardEvent<HTMLInputElement>, i: number, j: number) {
    const text = e.clipboardData.getData("text/plain");
    if (!/[\t\r\n]/.test(text.replace(/\r?\n$/, ""))) return;
    e.preventDefault();
    if (text.length > 100_000) {
      warn("Paste too large. No rows changed.");
      return;
    }
    const lines = text
      .replace(/\r\n?/g, "\n")
      .replace(/\n$/, "")
      .split("\n", rowLimit + 1);
    if (i + lines.length > rowLimit) {
      warn("Paste exceeds 100 rows. Use Text for longer sequences.");
      return;
    }
    const block = lines.map((row) => row.split("\t"));
    if (
      j !== 0 ||
      /[,#]/.test(text) ||
      block.some((r) => r.length !== columns.length)
    ) {
      warn(
        "No rows changed. Paste three tab-separated columns into Start, or use Text.",
      );
      return;
    }
    const next = rows.slice();
    next.splice(i, block.length, ...block);
    apply(next, i + block.length - 1, 2);
  }

  const actions = [
    {
      label: "Move row " + (index + 1) + " up",
      disabled: index === 0,
      icon: ArrowUp,
      action: "up" as const,
      run: () => move(-1),
    },
    {
      label: "Move row " + (index + 1) + " down",
      disabled: index === last,
      icon: ArrowDown,
      action: "down" as const,
      run: () => move(1),
    },
    {
      label: "Duplicate row " + (index + 1),
      disabled: full,
      icon: Copy,
      action: "duplicate" as const,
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
      action: "remove" as const,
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
              {...tip(editorHelp.row)}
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
                {...tip(segmentCell(columns[j], unit, v))}
                onKeyDown={(e) => key(e, i, j)}
                onPaste={(e) => paste(e, i, j)}
                value={v}
                spellCheck={false}
                autoComplete="off"
                onFocus={(e) => {
                  select(i);
                  e.target.select();
                }}
                onChange={(e) => {
                  warn("");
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
          {...tip(editorHelp.add(full))}
          disabled={full}
          onClick={() =>
            apply([...rows, [rows[last][1], "", ""]], rows.length, 1)
          }
        >
          <Plus />
          Add segment
        </button>
        <span>Row {index + 1}</span>
        {actions.map(({ label, action, disabled, icon: Icon, run }) => (
          <button
            type="button"
            key={Icon.displayName}
            {...tip(segmentAction(label, action, disabled))}
            aria-label={label}
            disabled={disabled}
            onClick={run}
          >
            <Icon />
          </button>
        ))}
      </div>
      {pasteError && (
        <small className="segmentIssue" role="status">
          {pasteError}
        </small>
      )}
      {full && (
        <small className="muted">
          Use Text to add more than {rowLimit} rows.
        </small>
      )}
    </div>
  );
}
