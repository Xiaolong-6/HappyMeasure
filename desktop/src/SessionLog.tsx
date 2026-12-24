import { useState } from "react";
import {
  AlertTriangle,
  ChevronRight,
  CircleAlert,
  Copy,
  Download,
  History,
  Info,
  Search,
  Trash2,
} from "lucide-react";
import { tip } from "./help/tip";
import { settingsHelp } from "./help/actions";
import {
  categories,
  severity,
  filterEvents,
  formatEvent,
  eventGuidance,
  type LogEvent,
} from "./events";
import type { Bench } from "./useBench";
import "./sessionLog.css";

const clock = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});
const date = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit",
  month: "short",
  year: "numeric",
});
function localTime(at: string) {
  return clock.format(new Date(at));
}
function localDate(at: string) {
  return date.format(new Date(at));
}

// Keep open details on their event when the bounded list grows or rolls over.
const rowKeys = new WeakMap<LogEvent, number>();
let nextKey = 0;
function eventKey(event: LogEvent) {
  if (!rowKeys.has(event)) rowKeys.set(event, ++nextKey);
  return rowKeys.get(event)!;
}

function EventRow({ item: e }: { item: LogEvent }) {
  const advice = eventGuidance(e);
  const legacy = e.category === "Legacy";
  const Icon = legacy
    ? History
    : e.level === "Error"
      ? CircleAlert
      : e.level === "Warning"
        ? AlertTriangle
        : Info;
  const [copy, setCopy] = useState("");
  async function copyEvent() {
    try {
      await navigator.clipboard.writeText(formatEvent(e));
      setCopy("Copied");
    } catch {
      setCopy("Select the text to copy it manually.");
    }
  }
  return (
    <details className="eventRow" data-level={e.level}>
      <summary>
        <time dateTime={e.at || undefined}>
          {legacy ? "—" : localTime(e.at)}
        </time>
        <span className="eventIcon">
          <Icon />
          {legacy ? "Earlier" : e.level}
        </span>
        <span className="eventTopic">{e.category}</span>
        <span className="eventMessage">
          {e.trace && <b>#{e.trace.no}</b>}
          {e.message}
        </span>
        <ChevronRight className="eventArrow" aria-hidden />
      </summary>
      <div className="eventDetails">
        <div className="deskRow">
          <b>
            {legacy
              ? "Earlier log entry"
              : localDate(e.at) + " · " + localTime(e.at)}
            {e.trace && " · #" + e.trace.no + " " + e.trace.name}
          </b>
          <div className="deskActions">
            <small role="status">{copy}</small>
            <button onClick={copyEvent} className="outline">
              <Copy /> Copy event
            </button>
          </div>
        </div>
        <pre>{e.message}</pre>
        {advice && <p>{advice}</p>}
      </div>
    </details>
  );
}

export function SessionLog({ b }: { b: Bench }) {
  const [query, search] = useState(""),
    [level, setLevel] = useState(""),
    [topic, setTopic] = useState(""),
    [run, setRun] = useState("");
  const [clearing, confirm] = useState<LogEvent[]>();
  const traces = new Map<string, string>();
  for (const e of b.log) {
    if (e.trace)
      traces.set(
        e.trace.key,
        "#" +
          e.trace.no +
          " " +
          e.trace.name +
          " · " +
          localDate(e.at) +
          " " +
          localTime(e.at),
      );
  }
  const filtered = filterEvents(b.log, query, level, topic, run);
  const clearFilters = () => {
    search("");
    setLevel("");
    setTopic("");
    setRun("");
  };
  return (
    <>
      <div className="deskTools eventTools">
        <label className="deskSearch">
          <Search />
          <input
            aria-label="Search events"
            type="search"
            placeholder="Search events"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </label>
        <select
          aria-label="Event category"
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
        >
          <option value="">All categories</option>
          {categories
            .filter(
              (key) =>
                key !== "Legacy" || b.log.some((e) => e.category === key),
            )
            .map((key) => (
              <option key={key}>{key}</option>
            ))}
        </select>
        <select
          aria-label="Trace filter"
          value={run}
          onChange={(e) => setRun(e.target.value)}
        >
          <option value="">All traces</option>
          {run && !traces.has(run) && (
            <option value={run}>Earlier trace</option>
          )}
          {Array.from(traces, ([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </div>
      <div className="deskRow eventLevels">
        <div role="group" aria-label="Event severity">
          {["", ...severity].map((key) => (
            <button
              key={key}
              data-level={key}
              aria-pressed={key === level}
              onClick={() => setLevel(key)}
            >
              {key || "All"}
              <span>{filterEvents(b.log, query, key, topic, run).length}</span>
            </button>
          ))}
        </div>
        <span className="deskNote">
          {b.settings.record ? "Local history on" : "This session only"}
        </span>
      </div>
      <div className="eventList">
        {filtered.length > 0 ? (
          filtered.map((e) => <EventRow key={eventKey(e)} item={e} />)
        ) : (
          <div className="deskEmpty">
            <History />
            <strong>
              {b.log.length ? "No matching events" : "No events recorded"}
            </strong>
            {b.log.length ? (
              <button className="outline" onClick={clearFilters}>
                Reset filters
              </button>
            ) : (
              "Connections, measurements and backups will appear here."
            )}
          </div>
        )}
      </div>
      {clearing ? (
        <div className="deskRow clearReview">
          <div>
            <b>
              Clear {clearing.length} logged{" "}
              {clearing.length === 1 ? "event" : "events"}?
            </b>
            <p>
              This includes hidden events. Measurements and files stay intact.
            </p>
          </div>
          <div className="deskActions">
            <button onClick={() => confirm(undefined)}>Cancel</button>
            <button
              className="danger"
              onClick={() => {
                const remove = new Set(clearing);
                b.setLog((current) =>
                  current.filter((item) => !remove.has(item)),
                );
                clearFilters();
                confirm(undefined);
              }}
            >
              Confirm clear
            </button>
          </div>
        </div>
      ) : (
        <div className="deskRow logFooter">
          <button
            {...tip(settingsHelp.clear)}
            disabled={!b.log.length}
            onClick={() => confirm(b.log)}
          >
            <Trash2 /> Clear
          </button>
          <span className="deskNote">
            {filtered.length} of {b.log.length} events
          </span>
          <button
            className="outline"
            {...tip(settingsHelp.saveLog)}
            disabled={!!b.active || !!b.starting || !b.log.length}
            onClick={() =>
              b.download(
                "HappyMeasure-log.txt",
                b.log.map(formatEvent).join("\n"),
              )
            }
          >
            <Download /> Save log
          </button>
        </div>
      )}
    </>
  );
}
