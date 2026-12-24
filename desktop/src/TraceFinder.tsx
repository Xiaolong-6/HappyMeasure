import { tip } from "./help/tip";
import { traceHelp } from "./help/analysis";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import { num, source, measure, type Trace } from "./model";
import { plotColor } from "./plotLegend";
import type { Bench } from "./useBench";
import "./traceFinder.css";

export function displayState(r: Trace, b: Bench, mode: Trace["mode"]) {
  if (!r.visible) return "Hidden";
  if (!b.plot) return "Plot off";
  if (!r.points.length) return "No data";
  return r.mode === mode ? "Shown" : "Other axis";
}

const normalize = (s: string) => s.normalize("NFKC").toLowerCase().trim();

// Search is navigation, never a row filter. Eye states and CSV scope stay
// independent, including when a hidden trace is selected.
function matches(runs: Trace[], query: string) {
  const text = normalize(query);
  if (!text) return runs;
  const number = /^#?(\d+)$/.exec(text);
  const fields = text.split(/\s+/);
  const result = runs.filter((r) => {
    if (number && text.startsWith("#"))
      return Number(r.no) === Number(number[1]);
    const haystack = normalize(
      [r.name, r.config.device_name, r.config.operator].join(" "),
    );
    return fields.every((word) => haystack.includes(word));
  });
  // An unprefixed number can also occur in the specimen name.
  if (!number || text.startsWith("#")) return result;
  const exact = runs.find((r) => Number(r.no) === Number(number[1]));
  return exact ? [exact, ...result.filter((r) => r !== exact)] : result;
}

export function TraceFinder({
  b,
  mode,
  jump,
}: {
  b: Bench;
  mode: Trace["mode"];
  jump: (r: Trace) => void;
}) {
  const [open, show] = useState(false);
  const [query, search] = useState("");
  const [index, setIndex] = useState(0);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const locked = !!(b.busy || b.active || b.modal);
  const expanded = open && !locked;
  const results = expanded ? matches(b.runs, query) : [];
  const active = results[index];
  function begin() {
    b.setPlotFocus(false);
    search("");
    setIndex(0);
    show(true);
  }
  function dismiss() {
    show(false);
    trigger.current?.focus();
  }
  useEffect(() => {
    if (locked) {
      show(false);
      return;
    }
    const shortcut = (event: KeyboardEvent) => {
      if (
        !(event.ctrlKey || event.metaKey) ||
        event.altKey ||
        event.shiftKey ||
        event.defaultPrevented ||
        event.isComposing ||
        event.key.toLowerCase() !== "f"
      )
        return;
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable ||
          target.closest("input,textarea,select,dialog"))
      )
        return;
      event.preventDefault();
      begin();
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [locked]);
  useLayoutEffect(() => {
    if (expanded) input.current?.focus();
  }, [expanded]);
  useLayoutEffect(() => {
    list.current?.children[index]?.scrollIntoView({ block: "nearest" });
  }, [index, query, expanded]);

  return (
    <div
      className="traceFinder"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) show(false);
      }}
      onKeyDown={(e) => {
        if (expanded && e.key === "Escape") {
          e.preventDefault();
          dismiss();
        }
      }}
    >
      <button
        ref={trigger}
        className="openFinder"
        disabled={locked}
        {...tip(traceHelp.find)}
        aria-label="Find trace"
        aria-keyshortcuts="Control+F"
        aria-expanded={expanded}
        onClick={() => (expanded ? dismiss() : begin())}
      >
        <Search />
        <span>Find trace</span>
        <kbd>Ctrl+F</kbd>
      </button>
      {expanded && (
        <div className="findPanel">
          <div className="findBar">
            <Search />
            <input
              ref={input}
              value={query}
              autoComplete="off"
              spellCheck={false}
              placeholder="#, name, device or comment"
              aria-label="Find by trace number, name, device or comment"
              role="combobox"
              aria-controls="trace-results"
              aria-expanded="true"
              aria-autocomplete="list"
              aria-activedescendant={active ? "match-" + active.no : undefined}
              onChange={(e) => {
                search(e.target.value);
                setIndex(0);
              }}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === "Enter" && active) {
                  e.preventDefault();
                  show(false);
                  jump(active);
                }
                if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                  e.preventDefault();
                  if (results.length)
                    setIndex(
                      (index +
                        (e.key === "ArrowDown" ? 1 : -1) +
                        results.length) %
                        results.length,
                    );
                }
              }}
            />
            <small aria-live="polite">
              {num(results.length)} / {num(b.runs.length)}
            </small>
            <button
              {...tip(traceHelp.dismiss)}
              aria-label="Close trace search"
              onClick={dismiss}
            >
              <X />
            </button>
          </div>
          <div
            className="findResults"
            id="trace-results"
            role="listbox"
            aria-label="Matching traces"
            ref={list}
            onMouseDown={(e) => e.preventDefault()}
          >
            {results.map((r, i) => {
              const device = r.config.device_name;
              const fields = [
                device !== r.name ? device : "",
                r.config.operator,
                source(r.config) + " → " + measure(r.config),
                num(r.points.length) + " pts",
              ]
                .filter(Boolean)
                .join(" · ");
              return (
                <div
                  key={r.id}
                  role="option"
                  aria-selected={i === index}
                  id={"match-" + r.no}
                  onClick={() => {
                    show(false);
                    jump(r);
                  }}
                >
                  <i style={{ background: plotColor(r, b.settings.dark) }} />
                  <span>{r.no}</span>
                  <div>
                    <b title={r.name}>{r.name}</b>
                    <small title={fields}>{fields}</small>
                  </div>
                  <small>
                    {r === b.current && <strong>Selected</strong>}
                    {r === b.reference && <strong>Reference</strong>}
                    {displayState(r, b, mode)}
                  </small>
                </div>
              );
            })}
          </div>
          {!results.length && <p>No matching traces</p>}
          <div className="findHint">
            ↑ ↓ Navigate<span>Enter Select</span>
            <span>Esc Close</span>
          </div>
        </div>
      )}
    </div>
  );
}
