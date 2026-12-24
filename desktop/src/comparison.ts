import type { Config, Trace } from "./model";

type Setup = Trace | Config;
type Cell = string | null;
export type SettingRow = {
  label: string;
  left: string;
  right: string;
  status: "changed" | "equal" | "unknown";
  identity: boolean;
};

// Use the shortest round-tripping decimal representation in base units.
// Moving its decimal point as text avoids rounding two close settings to
// the same SI label, or adding digits from division by a binary prefix.
export function exactQuantity(value: number, unit = "") {
  if (!Number.isFinite(value)) return "Check input";
  if (!unit || !value) return [String(value), unit].join(" ").trim();
  const [mantissa, power] = Math.abs(value).toExponential().split("e");
  const prefix = Math.floor(+power / 3);
  if (prefix < -4 || prefix > 2) return value + " " + unit;
  const digits = mantissa.replace(".", "");
  const point = +power - prefix * 3 + 1;
  const number =
    digits.length <= point
      ? digits.padEnd(point, "0")
      : digits.slice(0, point) + "." + digits.slice(point);
  return (
    (value < 0 ? "-" : "") +
    number +
    " " +
    ["p", "n", "µ", "m", "", "k", "M"][prefix + 4] +
    unit
  );
}

// Compare configured setup, not measured readings or run outcomes. No
// defaults from the desktop's import adapter are evidence of past settings.
// A missing field is null. An absent row means a control is inactive.
function fields(input: Setup) {
  const trace = "config" in input ? input : undefined;
  const c = "config" in input ? input.config : input;
  const known = trace?.knownSettings;
  const trusted = !trace?.configIssue || !!known;
  const has = (key: keyof Config) =>
    key === "mode" || (trusted && (!known || known.includes(key)));
  const values = new Map<string, Cell>();
  function add(label: string, key: keyof Config, text?: string) {
    const value = c[key];
    const raw =
      typeof value === "boolean" ? (value ? "On" : "Off") : String(value);
    values.set(label, has(key) ? (text ?? raw) : null);
  }
  const src = c.mode === "VOLT" ? "V" : "A";
  const read = c.mode === "VOLT" ? "A" : "V";
  const kind = has("sweep_kind") ? c.sweep_kind : undefined;
  const fast = kind === "TIME" && has("fast_acquisition") && c.fast_acquisition;
  const custom =
    kind === "TIME" &&
    !fast &&
    has("fast_acquisition") &&
    has("custom_acquisition") &&
    c.custom_acquisition;
  add("Source → measure", "mode", src + " → " + read);
  add(
    "Program",
    "sweep_kind",
    { STEP: "Step", ADAPTIVE: "Adaptive", TIME: "Time" }[c.sweep_kind],
  );
  add("Compliance", "compliance", exactQuantity(c.compliance, read));
  if (kind === "STEP") {
    add("Start", "start", exactQuantity(c.start, src));
    add("Stop", "stop", exactQuantity(c.stop, src));
    add("Step", "step", exactQuantity(c.step, src));
  }
  if (kind === "ADAPTIVE") {
    if (!has("adaptive_segments")) values.set("Sequence", null);
    else {
      const segments = c.adaptive_segments.trim() !== "";
      const key = segments ? "adaptive_segments" : "adaptive_logic";
      add(
        "Sequence",
        key,
        (segments ? "Segments" : "Logic") + " (" + src + ")\n" + c[key],
      );
    }
    add("Remove duplicates", "adaptive_remove_duplicates");
  }
  if (kind === "STEP" || kind === "ADAPTIVE") add("Reverse", "hysteresis");
  if (kind === "TIME") {
    values.set(
      "Profile",
      has("fast_acquisition") && (fast || has("custom_acquisition"))
        ? fast
          ? "Fast"
          : custom
            ? "Custom"
            : "Standard"
        : null,
    );
    add("Bias", "constant_value", exactQuantity(c.constant_value, src));
    if (has("continuous_time") && !c.continuous_time)
      add("Duration", "duration_s", exactQuantity(c.duration_s, "s"));
    else add("Duration", "continuous_time", "Until stopped");
    if (has("fast_acquisition") && !fast)
      add("Interval", "interval_s", exactQuantity(c.interval_s, "s"));
    else add("Interval", "fast_acquisition", "Best effort");
  }
  add("Terminals", "terminal", c.terminal === "REAR" ? "Rear" : "Front");
  add("Sense", "sense_mode", c.sense_mode === "4W" ? "4-wire" : "2-wire");
  add(
    "Source range",
    has("auto_source_range") && !c.auto_source_range
      ? "source_range"
      : "auto_source_range",
    c.auto_source_range ? "Auto" : exactQuantity(c.source_range, src),
  );
  add(
    "Measure range",
    has("auto_measure_range") && !c.auto_measure_range
      ? "measure_range"
      : "auto_measure_range",
    c.auto_measure_range ? "Auto" : exactQuantity(c.measure_range, read),
  );
  if (c.mode === "VOLT") {
    add(
      "Range settle",
      "range_settle_delay_ms",
      exactQuantity(c.range_settle_delay_ms) + " ms",
    );
    add(
      "Discard",
      "discard_after_range_change",
      exactQuantity(c.discard_after_range_change) + " pts",
    );
  }
  // The current runner overrides the draft. A file can contain older
  // editor settings and does not prove which overrides actually ran.
  const applyFast = fast && !trace?.loadedFrom;
  add("NPLC", "nplc", exactQuantity(applyFast ? 0.1 : c.nplc));
  add("Delay", "delay_s", exactQuantity(applyFast ? 0 : c.delay_s, "s"));
  if (custom) {
    add(
      "Trigger delay",
      "trigger_delay_s",
      exactQuantity(c.trigger_delay_s, "s"),
    );
    add("Refresh zero", "zero_refresh_before_run");
    add("Autozero", "autozero_during_run");
    add("Digital filter", "digital_filter");
    if (has("digital_filter") && c.digital_filter)
      add("Filter count", "digital_filter_count");
    add("Concurrent", "concurrent_measurement");
    add("Display", "display_during_run");
    add("Measure only", "measurement_only_read");
    if (c.mode === "VOLT") add("Range telemetry", "range_telemetry");
    add("Write each sample", "source_write_each_sample");
  }
  add("Output off at end", "output_off_after_run");
  add("Connection", "debug", c.debug ? "Simulator" : "Serial");
  if (has("debug")) {
    if (c.debug) add("Model", "debug_model");
    else {
      add("Port", "port");
      add("Baud rate", "baud_rate");
    }
  }
  add("Device", "device_name");
  add("Operator", "operator");
  return { values, partial: !!known || !trusted };
}

export function compareSettings(left: Trace, right: Setup) {
  const a = fields(left),
    b = fields(right);
  const rows: SettingRow[] = [];
  let differences = 0,
    unknown = 0;
  const field = (side: ReturnType<typeof fields>, label: string) =>
    side.values.has(label)
      ? side.values.get(label)
      : side.partial
        ? null
        : undefined;
  for (const label of new Set([...a.values.keys(), ...b.values.keys()])) {
    const l = field(a, label),
      r = field(b, label);
    const identity = label === "Device" || label === "Operator";
    const status =
      l === null || r === null ? "unknown" : l === r ? "equal" : "changed";
    if (!identity && status === "changed") differences++;
    if (!identity && status === "unknown") unknown++;
    const text = (value: Cell | undefined) =>
      value === null ? "Unknown" : value || "—";
    rows.push({ label, left: text(l), right: text(r), status, identity });
  }
  return { rows, differences, unknown };
}
