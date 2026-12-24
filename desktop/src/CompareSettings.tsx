import { tip } from "./help/tip";
import { traceHelp, draftTip, pickerTip } from "./help/analysis";
import { useState } from "react";
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Pin,
  PinOff,
} from "lucide-react";
import { compareSettings, type SettingRow } from "./comparison";
import { num, statusLabel, type Trace } from "./model";
import type { Bench } from "./useBench";
import "./comparison.css";

export function SettingsTable({
  rows,
  left,
  right,
}: {
  rows: SettingRow[];
  left: string;
  right: string;
}) {
  return (
    <table className="settingsTable">
      <thead>
        <tr>
          <th>Setting</th>
          <th>{left}</th>
          <th>{right}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.label} data-setting={r.status}>
            <td>{r.label}</td>
            <td>{r.left}</td>
            <td>{r.right}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function tally(n: number) {
  return n === 1 ? "1 change" : n + " changes";
}

function Picker({
  label,
  trace,
  choices,
  choose,
}: {
  label: string;
  trace: Trace;
  choices: Trace[];
  choose: (t: Trace) => void;
}) {
  return (
    <div className="comparePicker">
      <label className="field" {...tip(pickerTip(label))}>
        <span>
          <i style={{ background: trace.color }} />
          {label}
        </span>
        <select
          value={trace.id}
          onChange={(e) =>
            choose(choices.find((t) => t.id === e.target.value)!)
          }
        >
          {choices.map((t) => (
            <option value={t.id} key={t.id}>
              Trace {t.no} · {t.name}
            </option>
          ))}
        </select>
      </label>
      <small>
        {statusLabel[trace.state]} · {num(trace.points.length)} pts
        {trace.started && " · " + trace.started.replace("T", " ").slice(0, 19)}
      </small>
    </div>
  );
}

// Keep the comparison local. Picking another pair must not change the
// visible traces, selected curve, or the next physical measurement.
export function CompareSettings({ b }: { b: Bench }) {
  const alt = b.runs.find((t) => t.id !== b.current?.id);
  const [a, setA] = useState((b.reference ?? alt)?.id);
  const [z, setZ] = useState(
    b.reference?.id === b.current?.id ? alt?.id : b.current?.id,
  );
  const [showAll, toggle] = useState(false);
  const left = b.runs.find((t) => t.id === a),
    right = b.runs.find((t) => t.id === z);
  if (!left || !right || left.id === right.id)
    return <p>Choose two traces to compare their settings.</p>;
  const pinned = a === b.reference?.id;
  const { rows, differences, unknown } = compareSettings(left, right);
  const altered = rows.filter((r) => r.status !== "equal");
  const count = differences
    ? tally(differences)
    : unknown
      ? "Partial comparison"
      : "Same setup";
  return (
    <section className="compareSettings">
      <div className="pair">
        <Picker
          label="Reference trace"
          trace={left}
          choices={b.runs}
          choose={(t) => {
            if (t.id === z) setZ(a);
            setA(t.id);
          }}
        />
        <Picker
          label="Compare trace"
          trace={right}
          choices={b.runs}
          choose={(t) => {
            if (t.id === a) setA(z);
            setZ(t.id);
          }}
        />
      </div>
      <div className="between">
        <button
          type="button"
          className="outline"
          aria-pressed={pinned}
          {...tip(pinned ? traceHelp.unpin : traceHelp.pin)}
          onClick={() => b.setReference(pinned ? "" : left.id)}
        >
          {pinned ? <PinOff /> : <Pin />}
          {pinned ? "Unpin" : "Pin"} trace {left.no}
        </button>
        <strong>
          {count}
          {unknown > 0 && " · " + unknown + " unknown"}
        </strong>
      </div>
      {unknown > 0 && (
        <p className="warning">
          Unknown settings are missing or could not be verified. They are
          excluded from the count.
        </p>
      )}
      <div
        className="settingsScroll"
        key={left.id + ":" + right.id + ":" + showAll}
      >
        <SettingsTable
          rows={showAll || !altered.length ? rows : altered}
          left={"Trace " + left.no}
          right={"Trace " + right.no}
        />
      </div>
      {!!altered.length && (
        <label className="check" {...tip(traceHelp.matches)}>
          <input
            type="checkbox"
            checked={showAll}
            onChange={(e) => toggle(e.target.checked)}
          />
          Show matching settings
        </label>
      )}
      <p>
        Counts cover the initial measurement setup. Device names and comments,
        readings and live adjustments are excluded. A dash means blank or
        inactive.
      </p>
      {[left, right].some((t) => t.loadedFrom && t.config.fast_acquisition) && (
        <p>
          Fast files show recorded NPLC and delay. Actual timing may differ.
        </p>
      )}
    </section>
  );
}

function FirstChange({ row }: { row: SettingRow }) {
  // A single adaptive program can be 100 kB. Show full text only on demand.
  if (row.label === "Sequence") return <>Sequence changed</>;
  return (
    <>
      {row.label} {row.left} <ArrowRight /> <b>{row.right}</b>
    </>
  );
}

export function DraftChanges({ b }: { b: Bench }) {
  const [open, expand] = useState(false);
  const trace = b.current;
  if (b.active) return null;
  if (!trace)
    return b.origin ? (
      <div className="draftOrigin" title={b.origin}>
        From {b.origin}
      </div>
    ) : null;
  const { rows, differences, unknown } = compareSettings(trace, b.config);
  const changed = rows.filter((r) => r.status === "changed");
  const first =
    changed.find((row) => !row.identity) ?? (unknown ? undefined : changed[0]);
  const review = rows.filter((r) => r.status !== "equal");
  const source = "Trace " + trace.no;
  const caption = unknown
    ? "Partial setup"
    : differences
      ? tally(differences)
      : changed.length
        ? "Same setup"
        : "Details";
  const origin = b.origin && b.origin !== source ? "From " + b.origin : "";
  return (
    <section className="draftChanges" data-matched={!review.length && !origin}>
      <button
        type="button"
        {...tip(draftTip(source, origin))}
        aria-expanded={open}
        className="between"
        onClick={() => expand(!open)}
      >
        <span>
          {review.length ? (
            <>
              <strong>Next run vs {source}</strong>
              <small>
                {first ? (
                  <FirstChange row={first} />
                ) : (
                  "Some settings are unknown"
                )}
              </small>
            </>
          ) : (
            <strong>
              <Check /> Next run matches {source}
            </strong>
          )}
        </span>
        <span>
          <span>
            {caption}
            {origin && <small>{origin}</small>}
          </span>
          {open ? <ChevronDown /> : <ChevronUp />}
        </span>
      </button>
      {open && (
        <div className="settingsScroll" key={trace.id}>
          <SettingsTable
            rows={review.length ? review : rows}
            left={source}
            right="Next run"
          />
          {unknown > 0 && <p>Unknown settings are missing or unverified.</p>}
          {trace.loadedFrom && trace.config.fast_acquisition && (
            <p>
              Fast file values are recorded settings. The next run uses the
              current profile.
            </p>
          )}
          {changed.some((row) => row.identity) && (
            <p>Device names and comments are excluded from the change count.</p>
          )}
        </div>
      )}
    </section>
  );
}
