import { useEffect, useState } from "react";
import {
  Check,
  ChartSpline,
  TableProperties,
  FileClock,
  FolderOpen,
  History,
  RefreshCw,
  Search,
} from "lucide-react";
import { call } from "./bridge";
import { dataHelp } from "./help/actions";
import { hint, tip } from "./help/tip";
import { fmt, num, recordedKinds, statusLabel } from "./model";
import { InstrumentCsv } from "./InstrumentCsv";
import { FileInput } from "./TraceTable";
import type { Bench } from "./useBench";
import "./restore.css";

type Summary = {
  device: string;
  program: keyof typeof recordedKinds | null;
  state: "unknown" | "completed" | "stopped" | "error";
  count: number | null;
};
type Item = Summary & {
  name: string;
  size: number;
  saved: string;
  unavailable?: boolean;
  interrupted?: boolean;
};
type Preview = Summary & {
  count: number;
  mode: "VOLT" | "CURR";
  traces: number;
  curve: [number, number][];
};
const batchLimit = 24;
const program = (item: Summary) =>
  item.program ? recordedKinds[item.program] : "Unknown";
const label = (item: Item) => item.device || item.name;
const failure = (e: unknown) =>
  e instanceof Error
    ? e.message
    : "Cannot read the backup. Try refreshing the list.";

function Curve({ data }: { data: Preview }) {
  const x = data.curve.map((p) => p[0]),
    y = data.curve.map((p) => p[1]);
  const left = Math.min(...x),
    right = Math.max(...x),
    low = Math.min(...y),
    high = Math.max(...y);
  const xUnit =
      data.program === "TIME" ? "s" : data.mode === "VOLT" ? "V" : "A",
    yUnit = data.mode === "VOLT" ? "A" : "V";
  // A single setpoint or flat reading is centered on its own axis.
  const fraction = (v: number, min: number, max: number) => {
    if (max === min) return 0.5;
    return Number.isFinite(max - min)
      ? (v - min) / (max - min)
      : (v / 2 - min / 2) / (max / 2 - min / 2);
  };
  const coordinates = data.curve.map(([a, b]) => [
    6 + 348 * fraction(a, left, right),
    118 - 110 * fraction(b, low, high),
  ]);
  const title =
    (yUnit === "A" ? "Current" : "Voltage") +
    " vs " +
    (xUnit === "s" ? "time" : xUnit === "V" ? "voltage" : "current");
  return (
    <div className="backupPlot">
      <div className="deskRow">
        <strong>{title}</strong>
        <span>{fmt(high, yUnit)}</span>
      </div>
      <svg
        viewBox="0 0 360 126"
        preserveAspectRatio="none"
        role="img"
        aria-label={title + " preview"}
      >
        <path
          d="M0 1H360M0 32H360M0 63H360M0 94H360M0 125H360M1 0V126M90 0V126M180 0V126M270 0V126M359 0V126"
          fill="none"
          stroke="var(--edge)"
        />
        <polyline
          points={coordinates.map((p) => p.join(",")).join(" ")}
          fill="none"
          stroke="var(--teal)"
          strokeWidth={2}
          vectorEffect="non-scaling-stroke"
        />
        {coordinates.length <= 50 &&
          coordinates.map(([cx, cy], i) => (
            <circle key={i} cx={cx} cy={cy} r="2.6" fill="var(--teal)" />
          ))}
      </svg>
      <div className="deskRow">
        <span>
          {fmt(left, xUnit)}
          {left !== right && " … " + fmt(right, xUnit)}
        </span>
        <span>{fmt(low, yUnit)}</span>
      </div>
    </div>
  );
}

function BackupDetails({ item }: { item: Item }) {
  const [preview, setPreview] = useState<Preview>();
  const [error, setError] = useState("");
  const [read, request] = useState(item.size <= 512 * 1024);
  useEffect(() => {
    if (!read || item.unavailable) return;
    let active = true;
    void call<Preview>("backup_preview", { name: item.name }).then(
      (data) => {
        if (active) setPreview(data);
      },
      (e) => {
        if (active) setError(failure(e));
      },
    );
    return () => {
      active = false;
    };
  }, [read, item]);
  const current = preview ?? item;
  return (
    <section className="deskDetail backupDetail" aria-label="Backup preview">
      <div className="deskRow">
        <strong>{current.device || label(item)}</strong>
        {!item.unavailable && !error && (
          <span className={"deskTag backup-" + current.state}>
            {item.interrupted ? "Interrupted" : statusLabel[current.state]}
          </span>
        )}
      </div>
      {item.unavailable ? (
        <p role="alert">
          This file is unavailable. Refresh the list or check access to the
          file.
        </p>
      ) : (
        <>
          {item.interrupted && (
            <p className="interruptionNote">
              Verify output at the instrument. Restore reads complete batches up
              to the first damaged or unfinished batch. It never resumes output.
            </p>
          )}
          <div className="deskNote">
            {program(current)} ·{" "}
            {current.count != null
              ? num(current.count) + " points"
              : "Point count unknown"}
            {preview &&
              preview.curve.length < preview.count &&
              " · Reduced preview"}
            {preview &&
              preview.traces > 1 &&
              " · First nonempty trace of " + num(preview.traces)}
          </div>
          {preview ? (
            <Curve data={preview} />
          ) : error ? (
            <div className="warning" role="alert">
              Cannot preview this backup. {error}
            </div>
          ) : !read ? (
            <div className="backupLarge">
              <button
                className="outline"
                onClick={() => request(true)}
                {...tip(
                  hint(
                    "Preview a large backup",
                    "Check the backup and draw a reduced preview. Restore keeps all recoverable readings.",
                  ),
                )}
              >
                <ChartSpline />
                Preview curve
              </button>
              <p>Large file · {(item.size / 1048576).toFixed(1)} MiB</p>
            </div>
          ) : (
            <p className="backupLarge" role="status">
              Checking backup…
            </p>
          )}
        </>
      )}
      <div className="backupFile">
        <FileClock aria-hidden="true" />
        <span>{item.name}</span>
      </div>
    </section>
  );
}

export function Restore({ b }: { b: Bench }) {
  const [mapping, map] = useState(false);
  const [names, setNames] = useState<string[]>(),
    [items, setItems] = useState<Item[]>([]);
  const [active, focus] = useState(""),
    [selected, select] = useState<string[]>([]);
  const [query, search] = useState(b.newInterruption ? "Interrupted" : ""),
    [day, filter] = useState("");
  const [error, setError] = useState(""),
    [revision, refresh] = useState(0);
  const [limit, show] = useState(batchLimit);
  const needle = query.trim().toLowerCase();
  const matches = items.filter(
    (item) =>
      (!day || item.saved?.startsWith(day)) &&
      (!needle ||
        [item.device, item.name].some((v) =>
          v?.toLowerCase().includes(needle),
        )),
  );
  const rows = matches.slice(0, limit);
  const current = rows.find((item) => item.name === active) ?? rows[0];
  const more = !!names && items.length < names.length;
  const scanning = more && matches.length < limit;
  useEffect(() => {
    let live = true;
    void call<{ names: string[] }>("backups").then(
      (data) => {
        if (live) setNames(data.names);
      },
      (e) => {
        if (live) setError(failure(e));
      },
    );
    return () => {
      live = false;
    };
  }, [revision]);
  // One bounded page at a time, and only while a query still needs matches.
  useEffect(() => {
    if (!names || !scanning || error) return;
    let live = true;
    void call<{ items: Item[] }>("backup_summaries", {
      names: names.slice(items.length, items.length + batchLimit),
    }).then(
      (data) => {
        if (live) setItems((old) => [...old, ...data.items]);
      },
      (e) => {
        if (live) setError(failure(e));
      },
    );
    return () => {
      live = false;
    };
  }, [names, items.length, scanning, error]);
  function reset() {
    focus("");
    select([]);
    show(batchLimit);
  }
  function clear() {
    search("");
    filter("");
    reset();
  }
  function reload() {
    reset();
    setNames(undefined);
    setError("");
    setItems([]);
    refresh((v) => v + 1);
  }
  const busy = b.busy || !!b.active;
  const many = selected.length > 0;
  if (mapping) return <InstrumentCsv b={b} back={() => map(false)} />;
  return (
    <>
      <div className="deskTools backupTools">
        <label className="deskSearch">
          <Search />
          <input
            type="search"
            aria-label="Search backups"
            placeholder="Search device or file"
            value={query}
            onChange={(e) => {
              search(e.target.value);
              reset();
            }}
          />
        </label>
        <label className="backupDate">
          Saved
          <input
            type="date"
            aria-label="Backup date"
            value={day}
            onChange={(e) => {
              filter(e.target.value);
              reset();
            }}
            {...tip(
              hint(
                "Backup date",
                "Filter by the recorded export date or the file date for older backups.",
              ),
            )}
          />
        </label>
        <button
          className="outline"
          disabled={busy}
          onClick={reload}
          {...tip(dataHelp.refresh)}
        >
          <RefreshCw />
          Refresh
        </button>
        <div className="deskActions backupFiles">
          <FileInput b={b} />
          <button
            className="outline"
            disabled={busy || !!b.incomplete || b.outputFault}
            onClick={() => map(true)}
            {...tip(
              hint(
                "Instrument CSV",
                "Select source, reading and time columns from a local SMU file. No connection is needed.",
              ),
            )}
          >
            <TableProperties /> Instrument CSV
          </button>
          <button
            className="outline"
            disabled={busy || !!b.incomplete || b.outputFault}
            onClick={() => b.open("Experiment workspace")}
            {...tip(
              hint(
                "Experiment workspace",
                "Save or open a session with its traces and plot settings.",
              ),
            )}
          >
            <FolderOpen /> Workspace
          </button>
        </div>
      </div>
      {error && (
        <div role="alert" className="warning">
          {error}
        </div>
      )}
      {current ? (
        <div className="deskSplit backupSplit">
          <div className="deskList">
            <div className="backupHead deskRow">
              <strong>
                Backups{" "}
                <span>
                  {num(rows.length)}
                  {names && names.length > rows.length
                    ? " of " + num(names.length)
                    : ""}
                </span>
              </strong>
              {day || query ? (
                <button onClick={clear}>Clear filters</button>
              ) : (
                <span>Saved · Program · Points</span>
              )}
            </div>
            <div className="backupRows">
              {rows.map((item) => {
                const checked = selected.includes(item.name);
                return (
                  <div
                    key={item.name}
                    className={
                      "backupEntry" + (current === item ? " viewing" : "")
                    }
                  >
                    <input
                      aria-label={"Select " + item.name}
                      type="checkbox"
                      checked={checked}
                      disabled={
                        busy ||
                        item.unavailable ||
                        (!checked && selected.length >= batchLimit)
                      }
                      onChange={() => {
                        focus(item.name);
                        select(
                          checked
                            ? selected.filter((s) => s !== item.name)
                            : [...selected, item.name],
                        );
                      }}
                      {...tip(
                        hint(
                          "Select for batch restore",
                          "Check up to 24 files. Changing the filters clears the batch.",
                        ),
                      )}
                    />
                    <button
                      className="backupOpen"
                      aria-pressed={current === item}
                      onClick={() => focus(item.name)}
                    >
                      <span>
                        <b>{label(item)}</b>
                        <small>
                          {item.saved?.replace("T", " ") || "Date unknown"} ·{" "}
                          {program(item)}
                        </small>
                      </span>
                      <span>
                        <b>{item.count == null ? "—" : num(item.count)}</b>
                        <small className={"backup-" + item.state}>
                          {item.unavailable
                            ? "Unavailable"
                            : item.interrupted
                              ? "Interrupted"
                              : statusLabel[item.state]}
                        </small>
                      </span>
                    </button>
                  </div>
                );
              })}
              {!error &&
                (scanning ? (
                  <div className="deskNote" role="status">
                    Searching…
                  </div>
                ) : (
                  (more || matches.length > limit) && (
                    <button
                      className="backupMore"
                      onClick={() => show((n) => n + batchLimit)}
                    >
                      Show more backups
                    </button>
                  )
                ))}
            </div>
          </div>
          <BackupDetails key={current.name} item={current} />
        </div>
      ) : (
        !error && (
          <div className="deskEmpty" role="status">
            <History />
            {!names || scanning ? (
              <strong>Reading backups…</strong>
            ) : day || query ? (
              <>
                <strong>No matching backups</strong>
                <button className="outline" onClick={clear}>
                  Clear filters
                </button>
              </>
            ) : (
              <>
                <strong>No local backups yet</strong>Backups appear here after a
                measurement. You can also import a CSV.
              </>
            )}
          </div>
        )
      )}
      {current && (
        <div className="deskRow backupFooter">
          <span className="deskNote">
            {many
              ? selected.length +
                " selected · up to " +
                batchLimit +
                " per batch"
              : "Restoring adds traces and keeps your current setup."}
          </span>
          <div className="deskActions">
            {many && (
              <button onClick={() => select([])} disabled={busy}>
                Clear selection
              </button>
            )}
            <button
              className="primary"
              disabled={busy || (!many && current.unavailable)}
              onClick={() =>
                void b.ingest(
                  "restore",
                  many ? { names: selected } : { name: current.name },
                )
              }
              {...tip(
                many
                  ? hint(
                      "Restore selected backups",
                      "Check the selected files together and review duplicates before adding traces.",
                    )
                  : dataHelp.restore,
              )}
            >
              {many ? <Check /> : <History />}
              {many
                ? "Restore selected (" + selected.length + ")"
                : "Restore trace"}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
