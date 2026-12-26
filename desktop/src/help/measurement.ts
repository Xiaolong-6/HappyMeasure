import {
  fmt,
  measure,
  source as sourceUnit,
  type Config,
  type Connection,
} from "../model.ts";
import { fixedRanges } from "../instrumentProfile.ts";
import { hint, type Tip } from "./tip.ts";

// Explanations for the current editor only. Never infer that a requested
// setting was applied or that an instrument verified the connected leads.
export const programHelp = {
  Step: hint(
    "Step",
    "Sweep the source in equal increments and record the response at each setpoint.",
  ),
  Time: hint(
    "Time",
    "Hold a fixed bias and record readings over time. Choose a scheduled interval or Fast acquisition.",
  ),
  Adaptive: hint(
    "Adaptive",
    "Program a sequence with varying step sizes. Use finer spacing where the response changes rapidly.",
  ),
};

export function profileHelp(canFast: boolean) {
  const hardware = canFast
    ? undefined
    : "Only Standard is available for this instrument. Use a simulator or a verified 2401 for this profile.";
  return {
    Standard: hint(
      "Standard",
      "Schedule readings at the chosen interval using the instrument’s standard acquisition settings.",
    ),
    Fast: hint(
      "Fast",
      "Read as quickly as the meter and connection allow. Sample spacing varies. The source column records the commanded bias.",
      hardware ?? "0.1 NPLC · No software delay · No per-reading range queries",
    ),
    Custom: hint(
      "Custom",
      "Keep a scheduled interval and choose how the meter handles zero correction, filtering, triggering and data transfer.",
      hardware,
    ),
  };
}

export const setupHelp = {
  direction: hint(
    "Source → Measure",
    "Choose which quantity to set and which to read. Each direction keeps its own source values, ranges and compliance limit.",
  ),
  start: hint(
    "Start",
    "The first source setpoint. A higher start than stop runs the sweep downward.",
  ),
  stop: hint(
    "Stop",
    "Requested end of the forward sweep. The last point can fall short if the step size does not divide the span.",
  ),
  step: hint(
    "Step size",
    "Spacing between setpoints. Smaller increments give more detail and take more time. The endpoints determine direction.",
  ),
  swap: hint(
    "Swap start and stop",
    "Reverse the requested endpoints while keeping the same step size.",
  ),
  reverse: hint(
    "Forward + reverse",
    "Retrace the programmed values back to the first setpoint to compare both directions. The turning point is visited once.",
  ),
  bias: hint(
    "Bias",
    "Source value held during Time acquisition. A pause after output starts can keep this bias applied.",
  ),
  interval: hint(
    "Interval",
    "Target time between scheduled readings. Integration, delays and communication can make actual readings farther apart.",
  ),
  continuous: hint(
    "Run until stopped",
    "Remove the duration limit. Use Stop to end the run. The full trace stays in memory as it grows.",
  ),
  scheduled: hint(
    "Scheduled readings",
    "Readings are scheduled from zero at the selected interval. Actual timing depends on the instrument and connection.",
  ),
  custom: hint(
    "Custom acquisition",
    "Tune the meter for the next Time run. Extra queries, filtering and zero correction can increase time between samples.",
  ),
  trigger: hint(
    "Trigger delay",
    "Delay applied by the instrument during triggering. This is separate from the software wait before each read request.",
  ),
  ranges: hint(
    "Ranges & timing",
    "Choose the source and measurement scales, integration time and settling behavior for the next run.",
  ),
  autoSource: hint(
    "Automatic source range",
    "Let the instrument choose a source range for the requested levels. Turn this off to select one fixed scale.",
  ),
  autoMeasure: hint(
    "Automatic measurement range",
    "Let the instrument adjust the measurement scale as the signal changes. A range change can slow acquisition.",
  ),
  preview: hint(
    "Source program",
    "Expand or collapse the validated plan. Check the planned endpoints and number of samples before starting.",
  ),
  discard: hint(
    "Discard setup edits",
    "Revert changes to the draft, including inactive sequence edits. Recorded traces stay intact.",
  ),
  device: hint(
    "Device",
    "Name the device under test for the next trace. A trailing number enables the +1 button.",
  ),
  comment: hint(
    "Comment",
    "Save a note with this trace, such as temperature or sample condition. You can search for it in Find trace.",
  ),
};

export function complianceHelp(mode: Config["mode"]) {
  return mode === "VOLT"
    ? hint(
        "Current compliance",
        "Current limit while sourcing voltage. At this limit the meter may reduce the applied voltage.",
      )
    : hint(
        "Voltage compliance",
        "Voltage limit while sourcing current. At this limit the meter may deliver less current than requested.",
      );
}

export function nplcHelp(nplc: number, fast: boolean) {
  // Aperture estimate only. No assumption about local mains frequency,
  // instrument overhead, software delays or the actual sampling cadence.
  const setting = fast ? 0.1 : nplc;
  const ms = (hz: number) => Number(((setting * 1000) / hz).toPrecision(3));
  return hint(
    "NPLC",
    "Integration time in power line cycles. Higher values can reduce noise but slow acquisition.",
    Number.isFinite(setting) && setting >= 0.01 && setting <= 10
      ? (fast ? "Fast uses " : "") +
          setting +
          " NPLC ≈ " +
          ms(50) +
          " ms at 50 Hz · " +
          ms(60) +
          " ms at 60 Hz"
      : "Enter a value from 0.01 to 10 NPLC.",
  );
}

export function durationHelp(c: Config) {
  if (c.continuous_time)
    return hint(
      "Duration",
      "Turn off Run until stopped to set a finite duration.",
      "The current run plan has no time limit.",
    );
  return c.fast_acquisition
    ? hint(
        "Duration",
        "Target active acquisition time. Time spent paused is excluded. Sample count depends on throughput.",
      )
    : hint(
        "Duration",
        "Window for scheduled readings, starting at zero. The run ends after the final scheduled read. An interval longer than the duration gives one sample.",
      );
}

export function rangeHelp(c: Config, device?: Connection) {
  const source = c.mode === "VOLT" ? "voltage" : "current";
  const measured = c.mode === "VOLT" ? "current" : "voltage";
  function scales(unit: "A" | "V", auto: boolean, field: string) {
    const values = fixedRanges(device, unit);
    const advice = auto
      ? "Turn off Auto " + field + " to enter a fixed range."
      : "";
    if (!device || device.debug) return advice || undefined;
    const list = values.length
      ? "Model scales · " + values.map((value) => fmt(value, unit)).join(", ")
      : "Fixed scales unavailable for this instrument.";
    return [advice, list].filter(Boolean).join(" ");
  }
  const changes =
    c.mode === "CURR"
      ? "Applies when measuring current only."
      : c.fast_acquisition || (c.custom_acquisition && !c.range_telemetry)
        ? "Automatic range changes are not tracked with telemetry off."
        : undefined;
  return {
    source: hint(
      "Source range",
      "Choose a fixed " + source + " range that covers every setpoint.",
      scales(sourceUnit(c), c.auto_source_range, "source"),
    ),
    measure: hint(
      "Measure range",
      "Choose a fixed " +
        measured +
        " range that covers the expected response. Compliance limits your choices. A low range can reduce the effective limit or cause an overload.",
      scales(measure(c), c.auto_measure_range, "measure"),
    ),
    delay: hint(
      "Software delay",
      "Wait before issuing each read request to let the signal settle. Longer waits reduce the achievable reading rate.",
      c.fast_acquisition ? "Fast uses the delay at 0 s." : undefined,
    ),
    settle: hint(
      "Range settling time",
      "Wait this many milliseconds after a requested or detected current range change to let the signal stabilize.",
      changes,
    ),
    discard: hint(
      "Discard after range change",
      "Skip this many readings when the current range changes. These readings are excluded from the recorded data.",
      changes,
    ),
  };
}

export const customHelp = {
  zero_refresh_before_run: hint(
    "Refresh zero before run",
    "Request a single internal zero correction during setup. This can add startup time.",
  ),
  autozero_during_run: hint(
    "Autozero during run",
    "Allow the meter to update its internal zero reference while acquiring. This can reduce drift but takes extra time.",
  ),
  display_during_run: hint(
    "Instrument display",
    "Control the meter’s front-panel display during acquisition. This does not switch off the output.",
  ),
  concurrent_measurement: hint(
    "Concurrent measurement",
    "Allow the meter to measure multiple enabled functions together. The selected data format still determines which values are returned.",
  ),
  measurement_only_read: hint(
    "Read measurement only",
    "Shorten serial replies by requesting just the measured quantity. The source column will use the commanded setpoint.",
  ),
  range_telemetry: hint(
    "Collect range telemetry",
    "Query the active current range while measuring current. This enables range tracking and locking at the cost of extra serial traffic.",
  ),
  source_write_each_sample: hint(
    "Set source on every sample",
    "Send the bias setpoint again before each sample. Repeating the command adds serial traffic.",
  ),
  digital_filter: hint(
    "Digital filter",
    "Use repeat averaging inside the meter. Combining more readings can reduce noise and increase the time per reported value.",
  ),
};
export function filterHelp(enabled: boolean) {
  return hint(
    "Filter count",
    "Number of instrument readings averaged into each filtered value.",
    enabled
      ? "Enter a positive integer."
      : "Enable Digital filter to edit this count.",
  );
}

export function sequenceHelp(tableDisabled: boolean) {
  return {
    Rows: hint(
      "Rows",
      "Build the sequence one segment at a time. Paste three spreadsheet columns into a Start cell.",
      tableDisabled
        ? "Use Text for comments, incomplete columns or more than 100 rows."
        : undefined,
    ),
    Text: hint(
      "Text",
      "Enter one comma-separated start, stop and step per line in base units. Use # for comments.",
    ),
    Logic: hint(
      "Logic",
      "Define an explicit list or generate points with linspace or logspace. The sequence is checked before starting.",
    ),
  };
}
export function sequenceField(logic: boolean, unit: string) {
  return logic
    ? hint(
        "Source values",
        "Use numeric values in " +
          unit +
          ". Give linspace and logspace a positive integer point count.",
        "Example · values = [0, 0.00001, 0]",
      )
    : hint(
        "Source segments",
        "Enter start, stop and step in " +
          unit +
          " without unit suffixes. Segments run from top to bottom.",
      );
}
export function duplicatesHelp(segments: boolean) {
  return segments
    ? hint(
        "Remove duplicate points",
        "Keep the first occurrence of each source value, even across segments.",
      )
    : hint(
        "Remove adjacent duplicates",
        "Only consecutive repeats are removed. A later return to an earlier value is kept.",
      );
}

export function segmentCell(label: string, unit: string, value: string) {
  return hint(
    label + " · " + unit,
    label === "Start"
      ? "Enter the first level in base units or paste three tab-separated columns to replace rows from here."
      : label === "Stop"
        ? "Requested end of this segment in base units. Only reachable steps are included."
        : "Spacing in base units for this segment. The start and stop determine direction.",
    value.trim() ? value.trim() + " " + unit : undefined,
    "Enter next cell · Alt+↑/↓ move row",
  );
}
export function segmentAction(
  label: string,
  action: "up" | "down" | "remove" | "duplicate",
  disabled: boolean,
) {
  if (action === "remove")
    return hint(
      label,
      disabled
        ? "Keep at least one segment."
        : "Delete the selected segment from the draft.",
    );
  if (action === "duplicate")
    return hint(
      label,
      disabled
        ? "Use Text to add more than 100 segments."
        : "Insert a copy immediately below the selected segment.",
    );
  return hint(
    label,
    disabled
      ? "This row is already at the " + (action === "up" ? "top." : "bottom.")
      : "Move the selected segment " +
          (action === "up" ? "earlier" : "later") +
          " in the sequence.",
    undefined,
    action === "up" ? "Alt+↑" : "Alt+↓",
  );
}

export const terminalHelp = {
  Front: hint(
    "Front terminals",
    "Use the instrument’s front connectors. Verify that the measurement leads are connected there.",
  ),
  Rear: hint(
    "Rear terminals",
    "Use the instrument’s rear connectors. Verify that the measurement leads are connected there.",
  ),
};
export const senseHelp = {
  "2-wire": hint(
    "2-wire sensing",
    "Measure voltage at the instrument terminals. Lead resistance can contribute to the measured voltage drop.",
  ),
  "4-wire": hint(
    "4-wire sensing",
    "Use separate sense leads to measure voltage at the device and reduce lead resistance error. Check both sense leads before starting.",
  ),
};
export const instrumentHelp = {
  target: {
    "Serial instrument": hint(
      "Serial instrument",
      "Select a port and baud rate to verify a physical meter. Each physical run requires a separate output review.",
    ),
    Simulator: hint(
      "Simulator",
      "Practice with synthetic readings. No physical meter is required.",
    ),
  },
  model: hint(
    "Simulator model",
    "Choose a simulated response or timing profile. This choice applies when you select Use simulator.",
  ),
  port: hint(
    "Serial port",
    "Match the port to Device Manager. A Windows description identifies the adapter, not the connected meter.",
  ),
  baud: hint(
    "Baud rate",
    "Match the serial speed configured on the instrument. A mismatch can prevent communication.",
  ),
  detect: hint(
    "Detect COM",
    "Refresh the list of available ports without opening them or sending commands.",
  ),
  firstSetup: hint(
    "First-time setup",
    "Show or hide connection steps and Windows driver pages. Opening this guide leaves the instrument untouched.",
  ),
  manager: hint(
    "Open Device Manager",
    "Look under Ports (COM & LPT) for the COM number assigned to your adapter.",
  ),
  adapter: hint(
    "Adapter driver",
    "Open the manufacturer's driver page in your browser. Check the chip in your adapter before downloading anything.",
  ),
  automatic: hint(
    "Verify automatically on startup",
    "Check only this port and baud rate on launch. Automatic verification requires a stable instrument identity and output off. It never starts a measurement.",
  ),
  disconnect: hint(
    "Disconnect",
    "End the current session and turn off automatic verification. Recorded traces remain available.",
  ),
  simulator: hint(
    "Use simulator",
    "Open a simulated session and remember this model for the next launch.",
  ),
};
export function verifyHelp(present: boolean) {
  return hint(
    "Verify & continue",
    "Check the selected meter’s identity and confirm that output is off. Check the physical leads separately.",
    present
      ? "Output still requires review before each physical run."
      : "Select an available serial port first.",
  );
}

export function quantityHelp(help: Tip, unit: string, formatted: string) {
  return {
    ...help,
    detail:
      help.detail ??
      (unit
        ? formatted +
          " · Base unit " +
          unit +
          " · Include units with SI prefixes"
        : undefined),
    shortcut: "Enter next field · Shift+Enter previous",
  };
}

export const editorHelp = {
  size: (wide: boolean) =>
    hint(
      wide ? "Dock setup" : "Expand setup",
      wide
        ? "Return to the narrow setup column."
        : "Give source settings and the program preview more room.",
    ),
  nextDevice: (next: string) =>
    hint(
      "Increment device number",
      "Change the trailing number for the next run only.",
      next,
    ),
  row: hint("Select segment", "Choose the row to move, copy or remove."),
  add: (full: boolean) =>
    hint(
      "Add segment",
      full
        ? "Use Text to add more than 100 segments."
        : "Append a row starting at the previous segment’s requested stop.",
    ),
};
