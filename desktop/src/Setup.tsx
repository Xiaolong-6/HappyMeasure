import { useState, type ReactNode } from "react";
import {
  ChevronDown,
  ChevronUp,
  Maximize2,
  Minimize2,
  Plus,
  Trash2,
  Undo2,
} from "lucide-react";
import type { Bench } from "./useBench";
import {
  defaults,
  estimate,
  fmt,
  kinds,
  measure,
  num,
  parse,
  programEnd,
  shownSettings,
  hasSettings,
  type Trace,
  source,
  type Config,
  type Kind,
  type Patch,
} from "./model";

export function Field({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  );
}

export function Check({
  label,
  on,
  set,
}: {
  label: string;
  on: boolean;
  set: (v: boolean) => void;
}) {
  return (
    <label className="check">
      <input
        type="checkbox"
        checked={on}
        onChange={(e) => set(e.target.checked)}
      />
      <span>{label}</span>
    </label>
  );
}

export function Seg({
  labels,
  value,
  set,
  disabled = [],
}: {
  labels: string[];
  value: string;
  set: (s: string) => void;
  disabled?: string[];
}) {
  return (
    <div className="seg">
      {labels.map((s) => (
        <button
          type="button"
          key={s}
          aria-pressed={value === s}
          className={value === s ? "active" : ""}
          disabled={disabled.includes(s)}
          onClick={() => set(s)}
        >
          {s}
        </button>
      ))}
    </div>
  );
}

// Keep typed strings while editing. Send a number in base units to the draft
// immediately. An empty field or unrecognized unit must inhibit Start.
function Quantity({
  label,
  value,
  unit = "",
  set,
  disabled = false,
  integer = false,
}: {
  label: string;
  value: number;
  unit?: string;
  set: (n: number) => void;
  disabled?: boolean;
  integer?: boolean;
}) {
  const [buffer, write] = useState<{
    raw: string;
    parsed: number;
    unit: string;
  }>();
  const valid = Number.isFinite(value);
  const raw =
    buffer && buffer.unit === unit && Object.is(value, buffer.parsed)
      ? buffer.raw
      : valid
        ? fmt(value, unit)
        : "";
  return (
    <Field label={label}>
      <input
        className="quantity"
        inputMode="text"
        autoComplete="off"
        spellCheck={false}
        aria-invalid={!valid}
        style={!valid ? { borderColor: "#d34d48" } : undefined}
        title={
          unit
            ? "Base unit " + unit + " · SI prefixes accepted with unit"
            : undefined
        }
        disabled={disabled}
        value={raw}
        onFocus={(e) => e.target.select()}
        onBlur={() => {
          if (valid) write(undefined);
        }}
        onChange={(e) => {
          const text = e.target.value;
          const n = parse(text.replace("−", "-"), unit);
          const parsed = integer && !Number.isInteger(n) ? NaN : n;
          write({ raw: text, parsed, unit });
          set(parsed);
        }}
      />
    </Field>
  );
}

export function Spark({
  values,
  positions,
  fill = false,
}: {
  values: number[];
  positions?: number[];
  fill?: boolean;
}) {
  if (!values.length || !values.every(Number.isFinite)) return null;
  let lo = Infinity,
    hi = -Infinity;
  for (const v of values) {
    lo = Math.min(lo, v);
    hi = Math.max(hi, v);
  }
  const w = fill ? 300 : 66,
    h = fill ? 94 : 27;
  const Y = (v: number) =>
    hi === lo ? h / 2 : 5 + ((hi - v) / (hi - lo)) * (h - 10);
  const line =
    values.length === 1
      ? "3," + h / 2 + " " + (w - 3) + "," + h / 2
      : values
          .map(
            (v, i) =>
              (
                3 +
                ((positions?.[i] ?? i) /
                  (positions?.at(-1) ?? values.length - 1)) *
                  (w - 6)
              ).toFixed(2) +
              "," +
              Y(v).toFixed(2),
          )
          .join(" ");
  return (
    <svg
      viewBox={"0 0 " + w + " " + h}
      style={{
        width: fill ? "100%" : w,
        height: h,
        display: "block",
        flexShrink: 0,
      }}
      preserveAspectRatio="none"
      aria-label="Source program"
      role="img"
    >
      {fill &&
        [0.25, 0.5, 0.75].map((p) => (
          <line
            key={p}
            x1={3}
            x2={w - 3}
            y1={p * h}
            y2={p * h}
            stroke="currentColor"
            strokeOpacity=".13"
          />
        ))}
      {fill && lo < 0 && hi > 0 && (
        <line
          x1={3}
          x2={w - 3}
          y1={Y(0)}
          y2={Y(0)}
          stroke="currentColor"
          strokeDasharray="3,3"
          opacity=".45"
        />
      )}
      <polyline
        points={line}
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />
      <circle cx={3} cy={Y(values[0])} r={2.5} fill="currentColor" />
      <circle
        cx={w - 3}
        cy={Y(values[values.length - 1])}
        r={2.5}
        fill="currentColor"
      />
    </svg>
  );
}

type Edit = { c: Config; patch: Patch };
function Adaptive({ b }: { b: Bench }) {
  const { config: c, patch, adaptiveEditor, rememberAdaptive } = b;
  // A whitespace-only field selects Logic in the engine. A comment-only
  // segment instead fails validation, so clearing Text can never run Logic.
  const empty = "# Empty segment list";
  const text = c.adaptive_segments;
  const rows = text.split(/\r?\n/).map((line) => line.split(","));
  const unit = source(c);
  // Comments and nonstandard rows always remain round-trippable in Text.
  const table =
    rows.length <= 100 &&
    rows.every((r) => r.length === 3) &&
    !text.includes("#");
  const view =
    text === ""
      ? "Logic"
      : adaptiveEditor?.textMode || !table
        ? "Text"
        : "Rows";
  function change(next: string) {
    if (next === "Logic") {
      if (text === "") return;
      rememberAdaptive({ textMode: view === "Text", segments: text });
      patch({ adaptive_segments: "" });
    } else {
      const sourceText =
        text ||
        adaptiveEditor?.segments ||
        [c.start, c.stop, c.step].join(", ");
      const segments =
        next === "Rows" && sourceText === empty ? ",," : sourceText;
      rememberAdaptive({ textMode: next === "Text", segments });
      if (segments !== text) patch({ adaptive_segments: segments });
    }
  }
  function update(next: string[][]) {
    patch({ adaptive_segments: next.map((r) => r.join(",")).join("\n") });
  }
  return (
    <>
      <Seg
        labels={["Rows", "Text", "Logic"]}
        value={view}
        set={change}
        disabled={text !== "" && text !== empty && !table ? ["Rows"] : []}
      />
      {view === "Rows" ? (
        <>
          <small className="muted">Start, stop and step in {unit}</small>
          {rows.map((r, i) => (
            <div className="row" key={i}>
              <div className="triple" style={{ flex: 1, minWidth: 0 }}>
                {r.map((v, j) => (
                  <input
                    key={j}
                    className="quantity"
                    aria-label={
                      ["Start", "Stop", "Step"][j] + " row " + (i + 1)
                    }
                    value={v}
                    onFocus={(e) => e.target.select()}
                    onChange={(e) => {
                      r[j] = e.target.value;
                      update(rows);
                    }}
                  />
                ))}
              </div>
              <button
                type="button"
                aria-label={"Remove row " + (i + 1)}
                disabled={rows.length <= 1}
                onClick={() => update(rows.filter((_, k) => k !== i))}
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}
          <button
            type="button"
            className="outline"
            onClick={() =>
              update([...rows, [rows[rows.length - 1][1], "", ""]])
            }
          >
            <Plus size={14} />
            Add segment
          </button>
        </>
      ) : view === "Text" ? (
        <Field label={"Start, stop, step · " + unit + " per row"}>
          <textarea
            rows={5}
            spellCheck={false}
            value={text === empty ? "" : text}
            onChange={(e) =>
              patch({
                adaptive_segments: e.target.value.trim()
                  ? e.target.value
                  : empty,
              })
            }
          />
        </Field>
      ) : (
        <>
          <Field label={"Source values · " + unit}>
            <textarea
              rows={4}
              spellCheck={false}
              value={c.adaptive_logic}
              onChange={(e) => patch({ adaptive_logic: e.target.value })}
            />
          </Field>
          <small className="muted">
            Use values = linspace(start, stop, count), logspace or a list of
            numbers.
          </small>
        </>
      )}
      <Check
        label="Remove duplicate points"
        on={c.adaptive_remove_duplicates}
        set={(v) => patch({ adaptive_remove_duplicates: v })}
      />
    </>
  );
}

function Custom({ c, patch }: Edit) {
  const flags = [
    ["zero_refresh_before_run", "Refresh zero before run"],
    ["autozero_during_run", "Autozero during run"],
    ["display_during_run", "Instrument display"],
    ["concurrent_measurement", "Concurrent measurement"],
    ["measurement_only_read", "Read measurement only"],
    ["range_telemetry", "Collect range telemetry"],
    ["source_write_each_sample", "Set source on every sample"],
    ["digital_filter", "Digital filter"],
  ] as const;
  return (
    <details className="options" open>
      <summary>Custom acquisition</summary>
      <div className="stack">
        {flags.map(([key, label]) => (
          <Check
            key={key}
            label={label}
            on={c[key]}
            set={(v) => patch({ [key]: v })}
          />
        ))}
        <div className="pair">
          <Quantity
            label="Filter count"
            value={c.digital_filter_count}
            integer
            disabled={!c.digital_filter}
            set={(v) => patch({ digital_filter_count: v })}
          />
          <Quantity
            label="Trigger delay"
            unit="s"
            value={c.trigger_delay_s}
            set={(v) => patch({ trigger_delay_s: v })}
          />
        </div>
      </div>
    </details>
  );
}

function Time({ c, patch, canFast }: Edit & { canFast: boolean }) {
  const profile = c.fast_acquisition
    ? "Fast"
    : c.custom_acquisition
      ? "Custom"
      : "Standard";
  return (
    <>
      <Seg
        labels={["Standard", "Fast", "Custom"]}
        value={profile}
        disabled={canFast ? [] : ["Fast", "Custom"]}
        set={(v) =>
          patch({
            fast_acquisition: v === "Fast",
            custom_acquisition: v === "Custom",
          })
        }
      />
      <div className={c.fast_acquisition ? "pair" : "triple"}>
        <Quantity
          label="Bias"
          unit={source(c)}
          value={c.constant_value}
          set={(v) => patch({ constant_value: v })}
        />
        <Quantity
          label="Duration"
          unit="s"
          value={c.duration_s}
          disabled={c.continuous_time}
          set={(v) => patch({ duration_s: v })}
        />
        {!c.fast_acquisition && (
          <Quantity
            label="Interval"
            unit="s"
            value={c.interval_s}
            set={(v) => patch({ interval_s: v })}
          />
        )}
      </div>
      <Check
        label="Run until stopped"
        on={c.continuous_time}
        set={(v) => patch({ continuous_time: v })}
      />
      {c.fast_acquisition && (
        <small className="muted">
          0.1 NPLC · Best effort, variable sample intervals
        </small>
      )}
      {c.custom_acquisition && <Custom c={c} patch={patch} />}
    </>
  );
}

function Ranges({ c, patch }: Edit) {
  return (
    <details className="options">
      <summary>Ranges &amp; timing · {c.nplc} NPLC</summary>
      <div className="stack">
        <div className="pair">
          <Quantity
            label="NPLC"
            disabled={c.fast_acquisition}
            value={c.nplc}
            set={(v) => patch({ nplc: v })}
          />
          <Quantity
            label="Delay"
            unit="s"
            disabled={c.fast_acquisition}
            value={c.delay_s}
            set={(v) => patch({ delay_s: v })}
          />
        </div>
        <div className="pair">
          <Check
            label="Auto source"
            on={c.auto_source_range}
            set={(v) => patch({ auto_source_range: v })}
          />
          <Check
            label="Auto measure"
            on={c.auto_measure_range}
            set={(v) => patch({ auto_measure_range: v })}
          />
        </div>
        <div className="pair">
          <Quantity
            label="Source range"
            unit={source(c)}
            disabled={c.auto_source_range}
            value={c.source_range}
            set={(v) => patch({ source_range: v })}
          />
          <Quantity
            label="Measure range"
            unit={measure(c)}
            disabled={c.auto_measure_range}
            value={c.measure_range}
            set={(v) => patch({ measure_range: v })}
          />
        </div>
        <div className="pair">
          <Quantity
            label="Settle (ms)"
            integer
            value={c.range_settle_delay_ms}
            set={(v) => patch({ range_settle_delay_ms: v })}
          />
          <Quantity
            label="Discard (points)"
            integer
            value={c.discard_after_range_change}
            set={(v) => patch({ discard_after_range_change: v })}
          />
        </div>
        <div className="pair">
          <Field label="Terminals">
            <select
              value={c.terminal}
              onChange={(e) => patch({ terminal: e.target.value })}
            >
              <option value="REAR">Rear</option>
              <option value="FRON">Front</option>
            </select>
          </Field>
          <Field label="Sense">
            <select
              value={c.sense_mode}
              onChange={(e) => patch({ sense_mode: e.target.value })}
            >
              <option value="2W">2-wire</option>
              <option value="4W">4-wire</option>
            </select>
          </Field>
        </div>
      </div>
    </details>
  );
}

// Keep independent voltage and current programs. A change of source cannot
// reinterpret an existing voltage setpoint as amperes, or swap the limits.
function program(c: Config): Partial<Config> {
  const {
    mode,
    start,
    stop,
    step,
    constant_value,
    compliance,
    auto_source_range,
    auto_measure_range,
    source_range,
    measure_range,
    adaptive_logic,
    adaptive_segments,
    adaptive_remove_duplicates,
  } = c;
  return {
    mode,
    start,
    stop,
    step,
    constant_value,
    compliance,
    auto_source_range,
    auto_measure_range,
    source_range,
    measure_range,
    adaptive_logic,
    adaptive_segments,
    adaptive_remove_duplicates,
  };
}
export const currentProgram: Partial<Config> = {
  mode: "CURR",
  start: 0,
  stop: 50e-6,
  step: 1e-6,
  constant_value: 0,
  compliance: 1,
  auto_source_range: true,
  auto_measure_range: true,
  source_range: 1e-4,
  measure_range: 2,
  adaptive_segments: "0, 0.00005, 0.000001",
  adaptive_logic: "values = linspace(0, 0.00005, 51)",
  adaptive_remove_duplicates: defaults.adaptive_remove_duplicates,
};

function changes(c: Config, t?: Trace): Record<string, string> {
  const { limit, route, nplc, shown } = shownSettings(c, t);
  const u = source(c);
  const result: Record<string, string> = {
    Device: c.device_name,
    Operator: c.operator || "—",
    Source: u + " → " + measure(c),
    Mode: shown(kinds[c.sweep_kind], "sweep_kind"),
    Limit: limit,
    Wiring: route,
    NPLC: nplc,
  };
  if (!hasSettings(t, "sweep_kind")) return result;
  if (c.sweep_kind === "STEP")
    Object.assign(result, {
      Start: shown(fmt(c.start, u), "start"),
      Stop: shown(fmt(c.stop, u), "stop"),
      Step: shown(fmt(c.step, u), "step"),
    });
  if (c.sweep_kind === "TIME")
    Object.assign(result, {
      Bias: shown(fmt(c.constant_value, u), "constant_value"),
      Duration: shown(
        c.continuous_time ? "Continuous" : fmt(c.duration_s, "s"),
        "continuous_time",
        "duration_s",
      ),
      Interval: shown(
        c.fast_acquisition ? "Fast" : fmt(c.interval_s, "s"),
        "fast_acquisition",
        "interval_s",
      ),
    });
  else result.Reverse = shown(c.hysteresis ? "Yes" : "No", "hysteresis");
  return result;
}

function Diff({ b }: { b: Bench }) {
  if (!b.current || b.active) return null;
  const a = changes(b.current.config, b.current),
    z = changes(b.config);
  const keys = [...new Set([...Object.keys(a), ...Object.keys(z)])].filter(
    (k) => a[k] !== z[k],
  );
  if (!keys.length) return null;
  return (
    <div className="diff">
      <table style={{ tableLayout: "fixed", width: "100%" }}>
        <thead>
          <tr>
            <th>Key changes</th>
            <th>Trace {b.current.no}</th>
            <th>Next run</th>
          </tr>
        </thead>
        <tbody>
          {keys.map((k) => (
            <tr key={k}>
              <td>{k}</td>
              <td title={a[k]}>{a[k] ?? "—"}</td>
              <td title={z[k]}>{z[k] ?? "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Preview({ b }: { b: Bench }) {
  const { config: c, preview } = b;
  const [expanded, toggle] = useState(c.sweep_kind === "ADAPTIVE");
  if (b.invalid)
    return (
      <div role="alert" className="warning">
        {b.invalid}
      </div>
    );
  if (!preview)
    return (
      <small className="muted">
        {b.active ? "Setup locked during acquisition" : "Checking program…"}
      </small>
    );
  const { total, values } = preview;
  const count = total == null ? "Open count" : num(total) + " pts";
  const unit = source(c);
  return (
    <div className="preview">
      <button
        className="between"
        style={{ width: "100%" }}
        type="button"
        aria-expanded={expanded}
        onClick={() => toggle(!expanded)}
      >
        {!expanded && <Spark positions={preview.positions} values={values} />}
        <span>
          {count} · {estimate(c, total)}
        </span>
        {expanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
      </button>
      {programEnd(c, preview) && (
        <small className="endPoint">
          {programEnd(c, preview)} · requested {fmt(c.stop, unit)}
        </small>
      )}
      {c.sweep_kind === "ADAPTIVE" &&
        preview.min != null &&
        preview.max != null && (
          <small className="between extrema">
            <span>
              Min <b>{fmt(preview.min, unit)}</b>
            </span>
            <span>
              Max <b>{fmt(preview.max, unit)}</b>
            </span>
          </small>
        )}
      {expanded && values.length > 0 && (
        <>
          <Spark positions={preview.positions} values={values} fill />
          <small className="between">
            <span>{fmt(values[0], unit)}</span>
            <span className="muted">
              {c.sweep_kind === "TIME" ? "Elapsed time" : "Point index"}
            </span>
            <span>{fmt(values[values.length - 1], unit)}</span>
          </small>
        </>
      )}
    </div>
  );
}

export function Setup({
  b,
  wide,
  toggle,
}: {
  b: Bench;
  wide: boolean;
  toggle: () => void;
}) {
  const { config: c, patch, draft } = b;
  const saved = b.programs;
  const canFast = !b.device || b.device.debug || b.device.fast;
  function switchMode(mode: Config["mode"]) {
    saved.current[c.mode] = program(draft);
    patch(
      saved.current[mode] ??
        (mode === "CURR" ? currentProgram : program(defaults)),
    );
  }
  const names = Object.keys(kinds) as Kind[];
  const locked = Boolean(b.active) || b.busy;
  const changed = Object.keys(b.baseline).some(
    (key) => draft[key as keyof Config] !== b.baseline[key as keyof Config],
  );
  return (
    <aside className={"editor" + (wide ? " wide" : "")}>
      <div className="sectionTitle between">
        <strong>Setup</strong>
        <div className="row">
          <button
            type="button"
            title="Revert setup edits"
            disabled={locked || !changed}
            onClick={() => b.replaceDraft(b.baseline)}
          >
            <Undo2 size={14} />
            Discard
          </button>
          <button type="button" className="outline" onClick={toggle}>
            {wide ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
            {wide ? "Dock" : "Expand"}
          </button>
        </div>
      </div>
      <fieldset
        className="stack"
        disabled={locked}
        style={{ padding: 0, margin: 0, border: 0, minWidth: 0 }}
      >
        <div className="modes">
          <Seg
            labels={names.map((k) => kinds[k])}
            value={kinds[c.sweep_kind]}
            set={(s) =>
              patch({ sweep_kind: names.find((k) => kinds[k] === s)! })
            }
          />
        </div>
        <div className="pair">
          <Field label="Device">
            <input
              value={draft.device_name}
              onChange={(e) => patch({ device_name: e.target.value })}
            />
          </Field>
          <Field label="Operator">
            <input
              value={draft.operator}
              placeholder="Optional"
              onChange={(e) => patch({ operator: e.target.value })}
            />
          </Field>
        </div>
        <div className="pair">
          <Field label="Source → Measure">
            <select
              value={c.mode}
              onChange={(e) => switchMode(e.target.value as Config["mode"])}
            >
              <option value="VOLT">Voltage → A</option>
              <option value="CURR">Current → V</option>
            </select>
          </Field>
          <Quantity
            label="Compliance"
            unit={measure(c)}
            value={draft.compliance}
            set={(v) => patch({ compliance: v })}
          />
        </div>
        <div className="rule" />
        {c.sweep_kind === "STEP" && (
          <div className="triple">
            <Quantity
              label="Start"
              unit={source(c)}
              value={c.start}
              set={(v) => patch({ start: v })}
            />
            <Quantity
              label="Stop"
              unit={source(c)}
              value={c.stop}
              set={(v) => patch({ stop: v })}
            />
            <Quantity
              label="Step"
              unit={source(c)}
              value={c.step}
              set={(v) => patch({ step: v })}
            />
          </div>
        )}
        {c.sweep_kind === "TIME" && (
          <Time
            c={{
              ...c,
              duration_s: draft.duration_s,
              interval_s: draft.interval_s,
            }}
            patch={patch}
            canFast={canFast}
          />
        )}
        {c.sweep_kind === "ADAPTIVE" && <Adaptive key={c.mode} b={b} />}
        {c.sweep_kind !== "TIME" && (
          <Check
            label="Forward + reverse"
            on={c.hysteresis}
            set={(v) => patch({ hysteresis: v })}
          />
        )}
        {!canFast && (c.custom_acquisition || c.fast_acquisition) && (
          <div className="warning">Choose Standard for this instrument.</div>
        )}
        <Preview key={c.sweep_kind} b={b} />
        <Ranges c={c} patch={patch} />
      </fieldset>
      <Diff b={b} />
    </aside>
  );
}
