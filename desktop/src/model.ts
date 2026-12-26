import type { Samples } from "./samples";
import type { PlotTrace } from "./TracePlot";
export type Kind = "STEP" | "TIME" | "ADAPTIVE";
export const defaults = {
  mode: "VOLT" as "VOLT" | "CURR",
  sweep_kind: "STEP" as Kind,
  start: -0.2,
  stop: 0.65,
  step: 0.01,
  compliance: 0.001,
  nplc: 1,
  delay_s: 0,
  port: "",
  baud_rate: 57600,
  terminal: "REAR",
  sense_mode: "2W",
  device_name: "Device 01",
  // Comment in the desktop UI. Keep the existing CSV, preset and engine key.
  operator: "",
  debug: true,
  debug_model: "Linear resistor 10 kΩ",
  output_off_after_run: true,
  hysteresis: false,
  constant_value: 0.1,
  duration_s: 10,
  continuous_time: false,
  interval_s: 0.5,
  auto_source_range: true,
  auto_measure_range: true,
  source_range: 2,
  measure_range: 0.01,
  range_settle_delay_ms: 300,
  discard_after_range_change: 2,
  adaptive_segments: "-0.2, 0.4, 0.02\n0.4, 0.65, 0.005",
  adaptive_logic: "values = logspace(1e-3, 1, 31)",
  adaptive_remove_duplicates: true,
  fast_acquisition: false,
  custom_acquisition: false,
  zero_refresh_before_run: true,
  autozero_during_run: false,
  digital_filter: false,
  digital_filter_count: 2,
  concurrent_measurement: false,
  display_during_run: true,
  measurement_only_read: true,
  range_telemetry: false,
  source_write_each_sample: false,
  trigger_delay_s: 0,
};
export type Config = typeof defaults;
export type Patch = (update: Partial<Config>) => void;
export type Connection = {
  label: string;
  debug: boolean;
  fast: boolean;
  identityKey?: string;
  model?: string;
  currentRangesA?: number[];
  voltageRangesV?: number[];
};
export type Plan = {
  total: number | null;
  rangeCompliance?: number;
  lastScheduledS?: number;
  values: number[];
  positions?: number[];
  min?: number;
  max?: number;
  last?: number;
};
export type Recovery = {
  engineId?: string;
  pending: { runId: string; name: string; error: string; writing?: boolean }[];
  outputAlert: string;
};
export type RangeEvent = {
  after_points: number;
  action: string;
  range_A?: number;
  provenance?: string;
};
export type PauseEvent = { start_s: number; end_s: number };
export type RangeInfo = {
  autorange: boolean | null;
  actual_range_A: number | null;
  allowedRangesA?: number[];
  telemetry: boolean;
  provenance?: "telemetry" | "cached" | "configured" | "unknown";
  warning?: string;
};
export type Checkpoint = {
  saved: number;
  ageS: number | null;
  lagging: boolean;
  error: string;
};
export type DeviceInfo = {
  engineId?: string;
  interrupted?: string;
  models: string[];
  ports: string[];
  portDescriptions?: Record<string, string>;
  version: string;
};
export type Status =
  | "unknown"
  | "idle"
  | "running"
  | "paused"
  | "stopping"
  | "completed"
  | "stopped"
  | "error";
export type Trace = Omit<PlotTrace, "points"> & {
  points: Samples;
  config: Config;
  knownSettings?: string[];
  configIssue?: string;
  visible: boolean;
  no: string;
  state: Status;
  total: number | null;
  warning?: string;
  range?: RangeInfo;
  pausePending?: boolean;
  activeElapsedS?: number;
  readings?: import("./readingStatus").ReadingProgress;
  catchingUp?: boolean;
  checkpoint?: Checkpoint & { pending: number };
  backupError?: string;
  backupPending?: boolean;
  backedUp?: boolean;
  exported?: boolean;
  loadedFrom?: "CSV" | "Backup" | "Workspace";
  origin?: string;
  recovering?: boolean;
  started?: string;
  error?: string;
  rangeEvents?: RangeEvent[];
  pauseEvents?: PauseEvent[];
  elapsedBasis?: string;
  plan?: Plan;
};
export const palette = [
  "#007d78",
  "#e4703c",
  "#4271cc",
  "#9260cf",
  "#bf467c",
  "#9a7e14",
];
export const statusLabel = {
  unknown: "Unknown",
  idle: "Ready",
  running: "Running",
  paused: "Paused",
  stopping: "Stopping",
  completed: "Complete",
  stopped: "Stopped",
  error: "Error",
};
export const kinds = { STEP: "Step", TIME: "Time", ADAPTIVE: "Adaptive" };
export const num = (n: number) => n.toLocaleString("en-US");
export const source = (c: Config) => (c.mode === "VOLT" ? "V" : "A");
export const measure = (c: Config) => (c.mode === "VOLT" ? "A" : "V");
export const wire = (c: Config) =>
  (c.terminal === "REAR" ? "Rear" : "Front") +
  " · " +
  c.sense_mode[0] +
  "-wire";
const scales: Record<string, number> = {
  p: 1e-12,
  n: 1e-9,
  µ: 1e-6,
  μ: 1e-6,
  u: 1e-6,
  m: 1e-3,
  "": 1,
  k: 1e3,
  M: 1e6,
};
// Accept the full SI input vocabulary of saved lab notes. Meter labels
// retain their compact display scale independently of the editor.
const inputScales: Record<string, number> = {
  ...scales,
  q: 1e-30,
  r: 1e-27,
  y: 1e-24,
  z: 1e-21,
  a: 1e-18,
  f: 1e-15,
  c: 1e-2,
  d: 1e-1,
  da: 1e1,
  h: 1e2,
  G: 1e9,
  T: 1e12,
  P: 1e15,
  E: 1e18,
  Z: 1e21,
  Y: 1e24,
  R: 1e27,
  Q: 1e30,
};
export function parse(text: string, unit: string) {
  const m = text
    .trim()
    .replaceAll("−", "-")
    .match(
      /^([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)\s*(?:([a-zA-Zµμ]{0,2})([AVsΩ]))?$/,
    );
  if (!m || (m[3] && m[3] !== unit)) return NaN;
  const factor = inputScales[m[2] ?? ""];
  if (factor === undefined) return NaN;
  // Shift decimal digits before parsing. Multiplying parsed floats makes
  // equivalent entries such as "5 µA" and "5e-6 A" compare unequal.
  const [mantissa, exponent = "0"] = m[1].toLowerCase().split("e");
  const shift = Math.round(Math.log10(factor));
  const result = Number(mantissa + "e" + (Number(exponent) + shift));
  return !Number.isFinite(result) || (result === 0 && /[1-9]/.test(mantissa))
    ? NaN
    : result;
}
export function parts(n: number, unit: string, digits = false) {
  if (!Number.isFinite(n)) return ["—", unit];
  const p =
    !n || !unit
      ? ""
      : (Object.keys(scales)
          .reverse()
          .find((k) => Math.abs(n) >= scales[k]) ?? "p");
  const v = n / scales[p];
  return [
    digits
      ? (v < 0 ? "−" : "+") +
        Math.abs(v).toFixed(
          Math.max(0, 4 - Math.floor(Math.log10(Math.max(1, Math.abs(v))))),
        )
      : String(+v.toPrecision(10)),
    (p === "u" ? "µ" : p) + unit,
  ];
}
export const fmt = (n: number, u: string) => parts(n, u).join(" ").trim();
// An imported trace can identify an archived program that Setup cannot run.
export const recordedKinds = {
  ...kinds,
  MANUAL_OUTPUT: "Manual output (read-only)",
};
export const titleFor = (c: Config) =>
  (recordedKinds[c.sweep_kind] ?? "Unknown") +
  (c.sweep_kind !== "TIME"
    ? ""
    : c.fast_acquisition
      ? " · Fast"
      : c.custom_acquisition
        ? " · Custom"
        : "");
export const span = (c: Config) =>
  c.sweep_kind === "TIME"
    ? fmt(c.constant_value, source(c))
    : c.sweep_kind === "STEP"
      ? fmt(c.start, source(c)) + " → " + fmt(c.stop, source(c))
      : c.sweep_kind === "ADAPTIVE"
        ? "Custom sequence"
        : "Recorded";
export function normalize(c: Config) {
  const time = c.sweep_kind === "TIME",
    fast = time && c.fast_acquisition;
  return {
    ...c,
    // Preserve unfinished entries in the draft. Only inactive fields get
    // neutral values in the wire snapshot, never an active source or limit.
    ...(c.sweep_kind === "STEP"
      ? {}
      : {
          start: Number.isFinite(c.start) ? c.start : 0,
          stop: Number.isFinite(c.stop) ? c.stop : 0,
          step: Number.isFinite(c.step) ? c.step : 1,
        }),
    ...(!time && !Number.isFinite(c.constant_value)
      ? { constant_value: 0 }
      : {}),
    ...(!time || c.continuous_time ? { duration_s: defaults.duration_s } : {}),
    ...(!time || fast ? { interval_s: defaults.interval_s } : {}),
    ...(!time || !c.custom_acquisition ? { trigger_delay_s: 0 } : {}),
    ...(!time || !c.custom_acquisition || !c.digital_filter
      ? { digital_filter_count: 2 }
      : {}),
    ...(c.auto_measure_range && !Number.isFinite(c.measure_range)
      ? { measure_range: 0 }
      : {}),
    ...(c.auto_source_range && !Number.isFinite(c.source_range)
      ? { source_range: 0 }
      : {}),
    fast_acquisition: fast,
    custom_acquisition: time && c.custom_acquisition,
    hysteresis: !time && c.hysteresis,
    continuous_time: time && c.continuous_time,
    nplc: fast ? 0.1 : c.nplc,
    delay_s: fast ? 0 : c.delay_s,
    output_off_after_run: true,
    autorange: c.auto_measure_range,
    device_name: c.device_name.trim() || "Device",
  };
}
export function estimate(c: Config, n: number | null, lastScheduledS?: number) {
  if (c.sweep_kind === "TIME") {
    if (c.continuous_time) return "Until stopped";
    if (c.fast_acquisition) return fmt(c.duration_s, "s");
    // The engine stops after its final scheduled read. Duration is a
    // scheduling window, not a guarantee of how long output stays on.
    if (lastScheduledS == null) return "—";
    return n === 1 ? "One sample" : "Last at " + fmt(lastScheduledS, "s");
  }
  if (n == null) return "—";
  const sec = (c.nplc / 50 + c.delay_s + 0.055 + 560 / c.baud_rate) * n;
  return (
    "≈ " + (sec >= 60 ? (sec / 60).toFixed(1) + " min" : sec.toFixed(1) + " s")
  );
}
export const prefs = {
  dark: false,
  scale: 100,
  font: "Inter Variable",
  openPanel: false,
  markers: false,
  lastN: 5000,
  refresh: 150,
  record: true,
  autoBackup: true,
  autoUpdates: true,
  columns: ["Source", "Limit", "Points", "Time"],
};
export type Prefs = typeof prefs;
export const traceColumns = [
  "Comment",
  "Mode",
  "Source",
  "Limit",
  "Points",
  "Time",
  "NPLC",
] as const;

// Keep valid choices independently. A broken display preference must not
// turn off backups, change the instrument, or prevent the first render.
export function normalizePreferences(raw: unknown): Prefs {
  const result = { ...prefs, columns: [...prefs.columns] };
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return result;
  const data = raw as Record<string, unknown>;
  for (const key of [
    "dark",
    "openPanel",
    "markers",
    "record",
    "autoBackup",
    "autoUpdates",
  ] as const) {
    const value = data[key];
    if (typeof value === "boolean") result[key] = value;
  }
  for (const [key, min, max] of [
    ["scale", 85, 125],
    ["refresh", 100, 1000],
    ["lastN", 0, 10_000_000],
  ] as const) {
    const value = data[key];
    if (
      typeof value === "number" &&
      Number.isInteger(value) &&
      value >= min &&
      value <= max
    )
      result[key] = value;
  }
  if (
    typeof data.font === "string" &&
    /^[\p{L}\p{M}\p{N} ._-]{1,100}$/u.test(data.font) &&
    data.font.trim()
  )
    result.font = data.font.trim();
  if (Array.isArray(data.columns)) {
    const selected = new Set(data.columns);
    if (selected.has("Operator")) selected.add("Comment");
    const valid = traceColumns.filter((name) => selected.has(name));
    if (valid.length || !data.columns.length) result.columns = valid;
  }
  return result;
}

type Preset = { name: string; config: Config };

// Never fill in missing source or protection values from defaults. The
// engine still validates units, limits and plan consistency before Start.
function validPreset(item: unknown): item is Preset {
  if (!item || typeof item !== "object") return false;
  const { name, config: c } = item as Partial<Preset>;
  if (typeof name !== "string" || !name.trim() || !c || typeof c !== "object")
    return false;
  return (
    (Object.keys(defaults) as (keyof Config)[]).every((key) => {
      const v = c[key];
      return (
        typeof v === typeof defaults[key] &&
        (typeof v !== "number" || Number.isFinite(v))
      );
    }) &&
    ["VOLT", "CURR"].includes(c.mode) &&
    ["STEP", "TIME", "ADAPTIVE"].includes(c.sweep_kind) &&
    ["REAR", "FRON"].includes(c.terminal) &&
    ["2W", "4W"].includes(c.sense_mode) &&
    c.output_off_after_run === true
  );
}

export function readPresets() {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem("hm:presets");
    const parsed: unknown = raw === null ? [] : JSON.parse(raw);
    if (Array.isArray(parsed)) {
      const items = parsed.filter(validPreset);
      return { items, damaged: items.length !== parsed.length, raw };
    }
  } catch {
    // Includes disabled browser storage and truncated JSON.
  }
  return { items: [] as Preset[], damaged: true, raw };
}

export function savePresets(items: Preset[]) {
  const { damaged, raw } = readPresets();
  if (damaged) {
    // Retain original text before replacing a partially readable list.
    try {
      if (raw === null) throw Error("Storage unavailable");
      localStorage.setItem("hm:presets:recovery:" + crypto.randomUUID(), raw);
    } catch {
      window.dispatchEvent(new Event("hm-storage-failed"));
      return false;
    }
  }
  return save("presets", items);
}

export function loadPreferences() {
  return normalizePreferences(load<unknown>("prefs", null));
}
export function load<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem("hm:" + key) || "null") ?? fallback;
  } catch {
    return fallback;
  }
}
export function save(key: string, value: unknown) {
  try {
    localStorage.setItem("hm:" + key, JSON.stringify(value));
    return true;
  } catch {
    window.dispatchEvent(new Event("hm-storage-failed"));
    return false;
  }
}

export function rangeLabel(
  r: RangeInfo | undefined,
  c: Config,
): [string, string] {
  if (r?.provenance === "unknown") return ["Range", "Unknown"];
  // A cached pre-run autorange value can be far below a later reading.
  // Never present it as the active scale when telemetry is suppressed.
  if (r?.autorange && (!r.telemetry || r.provenance === "cached"))
    return ["Range", "Auto · value not reported"];
  if (r?.actual_range_A) {
    const tag =
      r.provenance === "configured"
        ? "Set range"
        : r.provenance === "cached" || !r.telemetry
          ? "Cached range"
          : "Range";
    return [tag, fmt(r.actual_range_A, "A")];
  }
  return [
    "Initial range",
    c.auto_measure_range ? "Auto" : fmt(c.measure_range, measure(c)),
  ];
}
// Imported files may contain only the measured columns. In that case the
// decoder's internal defaults must never appear as recorded settings.
export function hasSettings(t: Trace | undefined, ...keys: (keyof Config)[]) {
  const known = t?.knownSettings;
  return known ? keys.every((key) => known.includes(key)) : !t?.configIssue;
}

export function shownSettings(c: Config, t?: Trace) {
  function shown(value: string, ...keys: (keyof Config)[]) {
    return hasSettings(t, ...keys) ? value : "Unknown";
  }
  const range = rangeLabel(t?.range, c);
  if (!t?.range)
    range[1] = shown(
      range[1],
      "auto_measure_range",
      ...(c.auto_measure_range ? [] : ["measure_range" as const]),
    );
  return {
    shown,
    program: shown(titleFor(c), "sweep_kind"),
    route: shown(wire(c), "terminal", "sense_mode"),
    limit: shown(fmt(c.compliance, measure(c)), "compliance"),
    nplc: shown(String(c.nplc), "nplc"),
    range,
  };
}

// Keep file review, the output confirmation and history on the same
// schedule and acquisition settings. Never infer missing legacy flags.
export function timingRows(
  c: Config,
  trace?: Trace,
  plan?: Plan,
): [string, string][] {
  if (c.sweep_kind !== "TIME" || !hasSettings(trace, "sweep_kind")) return [];
  const { shown } = shownSettings(c, trace);
  const rows: [string, string][] = [
    [
      "Duration",
      c.continuous_time
        ? shown("Until stopped", "continuous_time")
        : shown(fmt(c.duration_s, "s"), "continuous_time", "duration_s"),
    ],
    [
      "Interval",
      c.fast_acquisition
        ? shown("As fast as possible", "fast_acquisition")
        : shown(fmt(c.interval_s, "s"), "fast_acquisition", "interval_s"),
    ],
  ];
  if (plan?.lastScheduledS != null)
    rows.push([
      "Last scheduled read",
      fmt(plan.lastScheduledS, "s") + (plan.total === 1 ? " · one sample" : ""),
    ]);
  if (
    trace?.loadedFrom &&
    c.fast_acquisition &&
    hasSettings(trace, "fast_acquisition")
  )
    rows.push([
      "Fast timing",
      "Recorded values. Actual integration and delay unverified.",
    ]);
  if (!c.custom_acquisition || !hasSettings(trace, "custom_acquisition"))
    return rows;
  rows.push([
    "Trigger delay",
    shown(fmt(c.trigger_delay_s, "s"), "trigger_delay_s"),
  ]);
  for (const [key, label] of [
    ["digital_filter", "Digital filter"],
    ["zero_refresh_before_run", "Refresh zero"],
    ["autozero_during_run", "Autozero"],
    ["concurrent_measurement", "Concurrent"],
    ["display_during_run", "Display"],
    ["measurement_only_read", "Read measure only"],
    ["source_write_each_sample", "Set each sample"],
    ["range_telemetry", "Range telemetry"],
  ] as const) {
    if (key === "range_telemetry" && c.mode !== "VOLT") continue;
    rows.push([label, shown(c[key] ? "On" : "Off", key)]);
    if (key === "digital_filter" && c[key] && hasSettings(trace, key))
      rows.push([
        "Filter count",
        shown(String(c.digital_filter_count), "digital_filter_count"),
      ]);
  }
  return rows;
}

// The serial measurement-only path echoes the commanded source. The
// simulator instead returns its model's source, including clipping.
export function sourceLabel(c: Config, t?: Trace) {
  if (!t) return c.sweep_kind === "TIME" ? "Bias set" : "First setpoint";
  if (t.configIssue || !hasSettings(t, "sweep_kind", "debug"))
    return "Recorded source";
  if (c.debug) return "Simulated source";
  if (c.sweep_kind === "TIME") {
    if (
      !hasSettings(
        t,
        "fast_acquisition",
        "custom_acquisition",
        "measurement_only_read",
      )
    )
      return "Recorded source";
    if (c.fast_acquisition || (c.custom_acquisition && c.measurement_only_read))
      return "Source set";
  }
  return "Source readback";
}

export function readLabel(c: Config, t?: Trace) {
  const name = c.mode === "VOLT" ? "current" : "voltage";
  if (!t) return "Measure " + name;
  if (t.configIssue || !hasSettings(t, "debug")) return "Recorded " + name;
  return (c.debug ? "Simulated " : "Measured ") + name;
}

// A value at the programmed threshold is an observation, not a trip bit.
export function atLimit(t: Trace) {
  const last = t.points.at(-1),
    limit = t.config.compliance;
  return (
    !!last &&
    !t.configIssue &&
    hasSettings(t, "compliance") &&
    limit > 0 &&
    Math.abs(last[1]) >= limit
  );
}
export function storageState(t: Trace) {
  if (t.recovering) return "Incomplete";
  if (["running", "paused", "stopping"].includes(t.state)) return "Recording";
  if (t.backupPending) return "Saving";
  if (t.backupError) return "Save needed";
  if (t.exported) return "Exported";
  if (t.backedUp) return "Backed up";
  if (t.loadedFrom) return t.loadedFrom === "CSV" ? "Imported" : "Restored";
  return t.points.length ? "In memory" : "No data";
}
// The last point of a return sweep is the start. Check the requested stop
// against the validated turning point, including non-divisible grids.
export function stepEndpoint(c: Config, plan?: Plan) {
  if (c.sweep_kind !== "STEP") return;
  return !c.hysteresis ? plan?.last : c.start <= c.stop ? plan?.max : plan?.min;
}
export function programEnd(c: Config, plan?: Plan) {
  const end = stepEndpoint(c, plan);
  return end != null &&
    Math.abs(end - c.stop) > Math.max(Math.abs(c.step) * 1e-8, 1e-18)
    ? (c.hysteresis ? "Turn " : "Last ") + fmt(end, source(c))
    : null;
}
export function outputLabel(
  value: boolean | null,
  verified: boolean,
  sim: boolean,
) {
  return value === null
    ? "Unknown"
    : value
      ? sim
        ? "On"
        : "On · command"
      : verified
        ? "Off · verified"
        : sim
          ? "Off"
          : "Off · command";
}

// Retain the recorded status and unmodified warning in exports. A routine
// Stop is expected only for a known, open-ended Time program.
export function routineStop(t: Trace) {
  return (
    t.state === "stopped" &&
    !t.error &&
    !t.backupError &&
    t.warning === "Acquisition stopped before completion." &&
    hasSettings(t, "sweep_kind", "continuous_time") &&
    t.config.sweep_kind === "TIME" &&
    t.config.continuous_time
  );
}
