import { useEffect, useRef, useState } from "react";
import { ArrowLeft, FileUp, Plus } from "lucide-react";
import { call } from "./bridge";
import { Field } from "./Setup";
import { hint, tip } from "./help/tip";
import type { Bench } from "./useBench";
import "./instrumentCsv.css";

type Symbol = "V" | "A" | "s";
type Table = {
  header: string[];
  first: string[];
  columns: { quantity: string; unit: string; channel: string }[];
  units: Record<Symbol, string[]>;
  families: string[];
};
type Axis = { index: number; unit: string };
const quantities: Record<Symbol, string> = {
  V: "Voltage",
  A: "Current",
  s: "Elapsed time",
};

function axis(table: Table, q: Symbol, index: number): Axis {
  const unit = table.columns[index]?.unit;
  return { index, unit: table.units[q].includes(unit) ? unit : "" };
}

function suggestions(table: Table, mode: string) {
  function pick(q: Symbol) {
    const role =
      q === "s" || !mode
        ? ""
        : mode === (q === "V" ? "VOLT" : "CURR")
          ? "source"
          : "reading";
    const choices = table.columns.flatMap((column, index) =>
      column.quantity === q || (role && column.quantity === role)
        ? [index]
        : [],
    );
    return axis(table, q, choices.length === 1 ? choices[0] : -1);
  }
  return { V: pick("V"), A: pick("A"), s: pick("s") };
}

function MapColumns({
  file,
  table,
  line,
  b,
}: {
  file: File;
  table: Table;
  line: number;
  b: Bench;
}) {
  const [mode, setMode] = useState("");
  const [device, setDevice] = useState("");
  const [time, setTime] = useState(false);
  const [family, setFamily] = useState(table.families[0]);
  const [columns, setColumns] = useState(() => suggestions(table, ""));
  const chosen = (["V", "A", "s"] as const).filter(
    (q) => q !== "s" || time || columns.s.index >= 0,
  );
  const distinct =
    new Set(chosen.map((q) => columns[q].index)).size === chosen.length;
  const channels = new Set(
    chosen.map((q) => table.columns[columns[q].index]?.channel).filter(Boolean),
  );
  const complete =
    mode && chosen.every((q) => columns[q].index >= 0 && columns[q].unit);
  const empty = chosen.some(
    (q) => columns[q].index >= 0 && !table.first[columns[q].index].trim(),
  );
  const conflict = empty
    ? "A selected column has an empty first value."
    : !complete
      ? ""
      : !distinct
        ? "Select a different column for each quantity."
        : channels.size > 1
          ? "Select columns from the same SMU channel."
          : "";
  const mapping = {
    header: table.header,
    line,
    mode,
    device,
    time,
    family,
    ...columns,
    s: columns.s.index < 0 ? null : columns.s,
  };
  return (
    <>
      <div className="csvSettings">
        <Field
          label="Device (optional)"
          help={hint(
            "Device",
            "Use a sample identifier to distinguish runs from the same SMU. An empty field uses the instrument label.",
          )}
        >
          <input
            value={device}
            onChange={(e) => setDevice(e.target.value)}
            placeholder={family}
            maxLength={100}
          />
        </Field>
        <Field
          label="Instrument label"
          help={hint(
            "Instrument label",
            "Stored as your label for this trace. The file cannot verify a connected device.",
          )}
        >
          <select value={family} onChange={(e) => setFamily(e.target.value)}>
            {table.families.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </Field>
        <Field
          label="Source direction"
          help={hint(
            "Source direction",
            "Identify which quantity the instrument sourced. Changing this resets the mapping suggestions.",
          )}
        >
          <select
            value={mode}
            onChange={(e) => {
              setMode(e.target.value);
              setColumns(suggestions(table, e.target.value));
            }}
          >
            <option value="">Select source…</option>
            <option value="VOLT">Source V · Measure A</option>
            <option value="CURR">Source A · Measure V</option>
          </select>
        </Field>
        <Field
          label="Trace type"
          help={hint(
            "Trace type",
            "Time requires increasing elapsed values. Select I–V for a sweep even if it includes timestamps.",
          )}
        >
          <select
            value={time ? "TIME" : "IV"}
            onChange={(e) => setTime(e.target.value === "TIME")}
          >
            <option value="IV">I–V</option>
            <option value="TIME">Time</option>
          </select>
        </Field>
      </div>
      <div className="instrumentColumns">
        <span>Quantity</span>
        <span>File column</span>
        <span>File unit</span>
        <span>First value</span>
        {(["V", "A", "s"] as const).map((q) => {
          const { index, unit } = columns[q];
          const label = quantities[q];
          const fixed = table.columns[index]?.unit;
          const invalid = !!fixed && !table.units[q].includes(fixed);
          return (
            <div key={q}>
              <strong>{label}</strong>
              <select
                aria-label={label + " column"}
                value={index}
                onChange={(e) =>
                  setColumns({
                    ...columns,
                    [q]: axis(table, q, +e.target.value),
                  })
                }
              >
                <option value="-1">
                  {q === "s" && !time ? "Omit" : "Select column…"}
                </option>
                {table.header.map((name, i) => (
                  <option key={i} value={i}>
                    {i + 1} · {name || "Unnamed"}
                  </option>
                ))}
              </select>
              <select
                aria-label={label + " unit"}
                value={unit}
                disabled={index < 0 || !!fixed}
                onChange={(e) =>
                  setColumns({
                    ...columns,
                    [q]: { index, unit: e.target.value },
                  })
                }
              >
                <option value="">
                  {invalid ? "Conflict" : index < 0 ? "—" : "Unit…"}
                </option>
                {table.units[q].map((u) => (
                  <option key={u}>{u}</option>
                ))}
              </select>
              <code>
                {index < 0 ? "—" : table.first[index].trim() || "Empty"}
              </code>
            </div>
          );
        })}
      </div>
      {conflict && (
        <div role="alert" className="warning">
          {conflict}
        </div>
      )}
      <div className="deskRow backupFooter">
        <div className="deskNote">
          Only mapped columns are kept in V, A and s. Check status flags in the
          original file.
        </div>
        <button
          className="primary"
          disabled={!complete || !!conflict}
          onClick={() => void b.ingest("import", { file, mapping })}
          {...tip(
            hint(
              "Add trace",
              "Check every row and add a read-only record. Keep the original file for status flags and extra columns.",
            ),
          )}
        >
          <Plus /> Add trace
        </button>
      </div>
    </>
  );
}

export function InstrumentCsv({ b, back }: { b: Bench; back: () => void }) {
  const picker = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File>();
  const [line, setLine] = useState("1");
  const [table, setTable] = useState<Table>();
  const [error, setError] = useState("");
  useEffect(() => {
    if (!file || !line) return;
    let live = true;
    async function read(file: File) {
      const size = 65536;
      const text = await file.slice(0, size).text();
      // The last physical row of a sliced file may be incomplete.
      const prefix =
        file.size <= size
          ? text
          : text.slice(0, Math.max(0, text.lastIndexOf("\n")));
      if (!live) return;
      const value = await call<Table>("instrument_columns", {
        prefix,
        line: +line,
      });
      if (live) setTable(value);
    }
    void read(file).catch((e) => {
      if (live)
        setError(e instanceof Error ? e.message : "Cannot read this file.");
    });
    return () => {
      live = false;
    };
  }, [file, line]);
  function reset() {
    setError("");
    setTable(undefined);
    b.setProblem("");
  }
  return (
    <fieldset
      className="instrumentCsv"
      disabled={b.busy || !!b.active || !!b.incomplete || b.outputFault}
    >
      <div className="deskRow">
        <button
          className="outline"
          onClick={() => {
            reset();
            back();
          }}
        >
          <ArrowLeft /> Back to backups
        </button>
        <strong>Instrument CSV</strong>
        <span className="deskTag">Analysis only</span>
      </div>
      <div className="deskNote">
        Choose a UTF-8 CSV from a Keithley, Keysight or other SMU. Your
        connection and next run stay unchanged.
      </div>
      <div className="csvPicker">
        <input
          type="file"
          accept=".csv,text/csv"
          hidden
          ref={picker}
          onChange={(e) => {
            const data = e.target.files?.[0];
            e.target.value = "";
            if (!data) return;
            reset();
            setFile(data);
            setLine("1");
          }}
        />
        <button
          autoFocus
          className="outline"
          onClick={() => picker.current?.click()}
        >
          <FileUp /> Choose CSV…
        </button>
        <span>{file?.name ?? "No file selected"}</span>
        {file && (
          <label
            {...tip(
              hint(
                "Header row",
                "Choose the row with the column names, after any preamble. The next row must contain the first reading.",
              ),
            )}
          >
            Header row{" "}
            <input
              type="number"
              min={1}
              max={100}
              value={line}
              onChange={(e) => {
                reset();
                setLine(e.target.value);
              }}
            />
          </label>
        )}
      </div>
      {error && (
        <div role="alert" className="warning">
          {error}
        </div>
      )}
      {file && table && (
        <MapColumns file={file} table={table} line={+line} b={b} />
      )}
    </fieldset>
  );
}
