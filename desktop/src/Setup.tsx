import { tip, type Tip } from "./help/tip";
import {
  setupHelp,
  programHelp,
  profileHelp,
  rangeHelp,
  nplcHelp,
  sequenceHelp,
  sequenceField,
  duplicatesHelp,
  durationHelp,
  customHelp,
  filterHelp,
  editorHelp,
  terminalHelp,
  senseHelp,
} from "./help/measurement";
import { useState, type ReactNode } from "react";
import {
  ChevronDown,
  ChevronUp,
  Maximize2,
  Minimize2,
  Undo2,
} from "lucide-react";
import { SegmentRows, rowLimit } from "./SegmentRows";
import "./setup.css";
import { Electrical, Quantity, RunLabels, SweepFields } from "./SetupInputs";
import { DraftChanges } from "./CompareSettings";
import type { Bench } from "./useBench";
import {
  defaults,
  estimate,
  fmt,
  kinds,
  measure,
  num,
  programEnd,
  source,
  type Config,
  type Kind,
  type Patch,
} from "./model";

export function Field({
  label,
  help,
  children,
}: {
  label: string;
  children: ReactNode;
  help?: Tip;
}) {
  return (
    <label className="field" {...tip(help)}>
      <span>{label}</span>
      {children}
    </label>
  );
}

export function Check({
  label,
  on,
  set,
  help,
}: {
  label: string;
  help?: Tip;
  on: boolean;
  set: (v: boolean) => void;
}) {
  return (
    <label className="check" {...tip(help)}>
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
  icons,
  help,
}: {
  labels: string[];
  value: string;
  set: (s: string) => void;
  disabled?: string[];
  icons?: Record<string, string>;
  help?: Partial<Record<string, Tip>>;
}) {
  return (
    <div className="seg">
      {labels.map((s) => (
        <button
          type="button"
          key={s}
          {...tip(help?.[s])}
          aria-pressed={value === s}
          className={value === s ? "active" : ""}
          disabled={disabled.includes(s)}
          onClick={() => set(s)}
        >
          {icons?.[s] && (
            <svg aria-hidden className="modeShape" viewBox="0 0 20 16">
              <path
                d={icons[s]}
                fill="none"
                stroke="currentColor"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          )}
          {s}
        </button>
      ))}
    </div>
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
      ? ""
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
      {values.length === 1 ? (
        <circle cx={w / 2} cy={h / 2} r={3.5} fill="currentColor" />
      ) : (
        <>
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
        </>
      )}
    </svg>
  );
}

type Edit = { c: Config; patch: Patch };
function Adaptive({ b }: { b: Bench }) {
  const { config: c, patch, adaptiveEditor, rememberAdaptive } = b;
  // A whitespace-only field selects Logic in the engine. A comment-only
  // segment instead fails validation, so clearing Text can never run Logic.
  const empty = "# Empty segment list";
  const text = c.adaptive_segments.trim() ? c.adaptive_segments : "";
  const rows = text.split(/\r?\n/).map((line) => line.split(","));
  const unit = source(c);
  // Comments and nonstandard rows always remain round-trippable in Text.
  const table =
    rows.length <= rowLimit &&
    rows.every((r) => r.length === 3) &&
    !text.includes("#");
  const tableDisabled = text !== "" && text !== empty && !table;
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
      <div className="sequenceSwitch between">
        <strong>Sequence</strong>
        <Seg
          labels={["Rows", "Text", "Logic"]}
          value={view}
          set={change}
          disabled={tableDisabled ? ["Rows"] : []}
          help={sequenceHelp(tableDisabled)}
        />
      </div>
      {view === "Rows" ? (
        <SegmentRows rows={rows} unit={unit} update={update} />
      ) : view === "Text" ? (
        <Field
          label={"Start, stop, step · " + unit + " per row"}
          help={sequenceField(false, unit)}
        >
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
          <Field
            label={"Source values · " + unit}
            help={sequenceField(true, unit)}
          >
            <textarea
              rows={4}
              spellCheck={false}
              value={c.adaptive_logic}
              onChange={(e) => patch({ adaptive_logic: e.target.value })}
            />
          </Field>
          <small className="muted">
            Use a numeric list or values = linspace(start, stop, count) or
            logspace with a positive integer count.
          </small>
        </>
      )}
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
      <summary {...tip(setupHelp.custom)}>Custom acquisition</summary>
      <div className="stack">
        {flags.map(([key, label]) => (
          <Check
            key={key}
            label={label}
            help={customHelp[key]}
            on={c[key]}
            set={(v) => patch({ [key]: v })}
          />
        ))}
        <div className="pair">
          <Quantity
            label="Filter count"
            help={filterHelp(c.digital_filter)}
            value={c.digital_filter_count}
            integer
            disabled={!c.digital_filter}
            set={(v) => patch({ digital_filter_count: v })}
          />
          <Quantity
            label="Trigger delay"
            help={setupHelp.trigger}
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
  const profiles = profileHelp(canFast);
  const profile = c.fast_acquisition
    ? "Fast"
    : c.custom_acquisition
      ? "Custom"
      : "Standard";
  return (
    <>
      <Seg
        labels={["Standard", "Fast", "Custom"]}
        help={profiles}
        value={profile}
        disabled={canFast ? [] : ["Fast", "Custom"]}
        set={(v) =>
          patch({
            fast_acquisition: v === "Fast",
            custom_acquisition: v === "Custom",
          })
        }
      />
      <div
        className={"parameterBank " + (c.fast_acquisition ? "pair" : "triple")}
      >
        <Quantity
          label="Bias"
          help={setupHelp.bias}
          unit={source(c)}
          value={c.constant_value}
          set={(v) => patch({ constant_value: v })}
        />
        <Quantity
          label="Duration"
          help={durationHelp(c)}
          unit="s"
          value={c.duration_s}
          disabled={c.continuous_time}
          set={(v) => patch({ duration_s: v })}
        />
        {!c.fast_acquisition && (
          <Quantity
            label="Interval"
            help={setupHelp.interval}
            unit="s"
            value={c.interval_s}
            set={(v) => patch({ interval_s: v })}
          />
        )}
      </div>
      <div className="timePolicy between">
        <Check
          label="Run until stopped"
          help={setupHelp.continuous}
          on={c.continuous_time}
          set={(v) => patch({ continuous_time: v })}
        />
        <small
          {...tip(c.fast_acquisition ? profiles.Fast : setupHelp.scheduled)}
        >
          {c.fast_acquisition ? "Best effort" : "Scheduled"}
        </small>
      </div>
      {c.custom_acquisition && <Custom c={c} patch={patch} />}
    </>
  );
}

function Reverse({ c, patch }: Edit) {
  return (
    <Check
      label="Forward + reverse"
      help={setupHelp.reverse}
      on={c.hysteresis}
      set={(v) => patch({ hysteresis: v })}
    />
  );
}

function Wiring({ c, patch }: Edit) {
  return (
    <div className="pair setupRouting">
      <Field
        label="Terminals"
        help={c.terminal === "REAR" ? terminalHelp.Rear : terminalHelp.Front}
      >
        <select
          value={c.terminal}
          onChange={(e) => patch({ terminal: e.target.value })}
        >
          <option value="REAR">Rear</option>
          <option value="FRON">Front</option>
        </select>
      </Field>
      <Field
        label="Sense"
        help={c.sense_mode === "4W" ? senseHelp["4-wire"] : senseHelp["2-wire"]}
      >
        <select
          value={c.sense_mode}
          onChange={(e) => patch({ sense_mode: e.target.value })}
        >
          <option value="2W">2-wire</option>
          <option value="4W">4-wire</option>
        </select>
      </Field>
    </div>
  );
}

function Ranges({ c, patch }: Edit) {
  const ranges = rangeHelp(c);
  return (
    <details className="options">
      <summary {...tip(setupHelp.ranges)}>
        Ranges &amp; timing{" "}
        <span>
          {Number.isFinite(c.nplc) ? c.nplc : "—"} NPLC ·{" "}
          {Number.isFinite(c.delay_s) ? fmt(c.delay_s, "s") : "—"} delay
        </span>
      </summary>
      <div className="stack">
        <div className="pair">
          <Quantity
            label="NPLC"
            help={nplcHelp(c.nplc, c.fast_acquisition)}
            disabled={c.fast_acquisition}
            value={c.nplc}
            set={(v) => patch({ nplc: v })}
          />
          <Quantity
            label="Delay"
            help={ranges.delay}
            unit="s"
            disabled={c.fast_acquisition}
            value={c.delay_s}
            set={(v) => patch({ delay_s: v })}
          />
        </div>
        <div className="rangeFields">
          <div className="pair">
            <Check
              label="Auto source"
              help={setupHelp.autoSource}
              on={c.auto_source_range}
              set={(v) => patch({ auto_source_range: v })}
            />
            <Check
              label="Auto measure"
              help={setupHelp.autoMeasure}
              on={c.auto_measure_range}
              set={(v) => patch({ auto_measure_range: v })}
            />
          </div>
          <div className="pair">
            <Quantity
              label="Source range"
              help={ranges.source}
              unit={source(c)}
              disabled={c.auto_source_range}
              value={c.source_range}
              set={(v) => patch({ source_range: v })}
            />
            <Quantity
              label="Measure range"
              help={ranges.measure}
              unit={measure(c)}
              disabled={c.auto_measure_range}
              value={c.measure_range}
              set={(v) => patch({ measure_range: v })}
            />
          </div>
        </div>
        <div className="pair">
          <Quantity
            label="Settle (ms)"
            help={ranges.settle}
            integer
            value={c.range_settle_delay_ms}
            set={(v) => patch({ range_settle_delay_ms: v })}
          />
          <Quantity
            label="Discard (points)"
            help={ranges.discard}
            integer
            value={c.discard_after_range_change}
            set={(v) => patch({ discard_after_range_change: v })}
          />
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

function Preview({ b }: { b: Bench }) {
  const { config: c, preview } = b;
  const adaptive = c.sweep_kind === "ADAPTIVE";
  const [expanded, toggle] = useState(false);
  if (b.invalid)
    return (
      <div role="alert" className="warning">
        {b.invalid}
      </div>
    );
  if (!preview)
    return (
      <small
        className="muted planPending"
        data-adaptive={adaptive}
        data-expanded={expanded}
      >
        {b.active ? "Setup locked during acquisition" : "Checking program…"}
      </small>
    );
  const { total, values } = preview;
  const count =
    total == null
      ? "Variable count"
      : total === 1
        ? "1 pt"
        : num(total) + " pts";
  const unit = source(c);
  return (
    <div className="preview" data-adaptive={adaptive} data-expanded={expanded}>
      <button
        className="between"
        style={{ width: "100%" }}
        type="button"
        {...tip(setupHelp.preview)}
        aria-expanded={expanded}
        onClick={() => toggle(!expanded)}
      >
        {!expanded && <Spark positions={preview.positions} values={values} />}
        <span className="planStats">
          <span className="between">
            <strong>{count}</strong>
            <span>
              {preview.lastScheduledS === 0
                ? "At 0 s"
                : estimate(c, total, preview.lastScheduledS)}
            </span>
          </span>
          {adaptive && preview.min != null && preview.max != null && (
            <span className="between extrema">
              <span>
                Min <b>{fmt(preview.min, unit)}</b>
              </span>
              <span>
                Max <b>{fmt(preview.max, unit)}</b>
              </span>
            </span>
          )}
        </span>
        {expanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
      </button>
      {preview.lastScheduledS != null && (
        <small className="endPoint">
          {total === 1 ? "One sample at start. " : ""}No wait after the final
          read.
        </small>
      )}
      {programEnd(c, preview) && (
        <small className="endPoint">
          {programEnd(c, preview)} · requested {fmt(c.stop, unit)}
        </small>
      )}
      {expanded && values.length > 0 && (
        <>
          <Spark positions={preview.positions} values={values} fill />
          <small className="between">
            <span>{fmt(values[0], unit)}</span>
            <span className="muted">
              {preview.lastScheduledS != null
                ? "Scheduled time"
                : c.sweep_kind === "TIME"
                  ? "Elapsed time"
                  : "Point index"}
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
  const locked = Boolean(b.active || b.starting) || b.busy;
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
            {...tip(setupHelp.discard)}
            disabled={locked || !changed}
            onClick={() => b.replaceDraft(b.baseline)}
          >
            <Undo2 size={14} />
            Discard
          </button>
          <button
            type="button"
            className="outline"
            {...tip(editorHelp.size(wide))}
            onClick={toggle}
          >
            {wide ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
            {wide ? "Dock" : "Expand"}
          </button>
        </div>
      </div>
      <div className="setupBody">
        <fieldset
          className="stack"
          disabled={locked}
          style={{ padding: 0, margin: 0, border: 0, minWidth: 0 }}
        >
          <div className="modes">
            <Seg
              labels={names.map((k) => kinds[k])}
              help={programHelp}
              icons={{
                Step: "M1 13H7V8H13V3H19",
                Time: "M1 12H4V4H16V12H19",
                Adaptive: "M1 14L7 6L14 5L19 1",
              }}
              value={kinds[c.sweep_kind]}
              set={(s) =>
                patch({ sweep_kind: names.find((k) => kinds[k] === s)! })
              }
            />
          </div>
          <Electrical c={draft} patch={patch} switchMode={switchMode} />
          <section className="programControls stack">
            {c.sweep_kind === "STEP" && (
              <>
                <div className="between">
                  <strong>
                    {c.mode === "VOLT" ? "Voltage" : "Current"} sweep
                  </strong>
                  <Reverse c={c} patch={patch} />
                </div>
                <SweepFields c={c} patch={patch} />
              </>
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
            {c.sweep_kind === "ADAPTIVE" && (
              <div className="sequenceFlags">
                <Check
                  label={
                    c.adaptive_segments.trim()
                      ? "Remove duplicate points"
                      : "Remove adjacent duplicates"
                  }
                  help={duplicatesHelp(Boolean(c.adaptive_segments.trim()))}
                  on={c.adaptive_remove_duplicates}
                  set={(v) => patch({ adaptive_remove_duplicates: v })}
                />
                <Reverse c={c} patch={patch} />
              </div>
            )}
            {!canFast && (c.custom_acquisition || c.fast_acquisition) && (
              <div className="warning">
                Choose Standard for this instrument.
              </div>
            )}
            <Preview key={c.sweep_kind} b={b} />
          </section>
          <Wiring c={c} patch={patch} />
          <Ranges c={c} patch={patch} />
          <RunLabels c={draft} patch={patch} />
        </fieldset>
      </div>
      <DraftChanges b={b} />
    </aside>
  );
}
