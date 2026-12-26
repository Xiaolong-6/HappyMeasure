import { hint } from "./tip.ts";

// Copy for the command bar, monitor, dialogs and both front panels.
// Describe the state shown by the caller. Never issue a command from a hint.
const commands = {
  Plot: "Hide the side panel to give the chart more room. Choose Setup to bring the panel back.",
  Setup: "Show or hide the program editor next to the chart.",
  Presets:
    "Find, compare and save programs for the next run. Loading preserves the current connection and wiring.",
  Restore:
    "Review backups, import CSV files or open a workspace. A saved program replaces your draft only if you choose to load it.",
  Analysis:
    "Inspect Time sampling intervals, compare forward and reverse sweeps or export a batch summary.",
  Log: "Filter recent events by severity, category or trace. Use CSV export for sample data.",
  Settings:
    "Choose display, log and backup preferences or import classic presets.",
  About:
    "Check the version and updates, or open the project and analysis tools in your browser.",
};

export function commandHelp(
  key: keyof typeof commands,
  running = false,
  locked = false,
) {
  return hint(
    key,
    key === "Setup" && running
      ? "Show or hide the monitor. View setup lets you inspect the locked program during acquisition."
      : commands[key],
    locked ? "Available after the run ends." : undefined,
  );
}

export const projectHelp = {
  guide: hint(
    "User guide",
    "Open the desktop measurement guide on GitHub in your default browser.",
  ),
  repository: hint(
    "GitHub repository",
    "Open the HappyMeasure source code and documentation in your browser.",
  ),
  fitter: hint(
    "IV Fitter",
    "Fit I–V curves to circuit models in your browser. Choose the data to import there.",
  ),
  map: hint(
    "Map Reconstruction",
    "Build spatial maps from scan data in your browser. Choose the data to import there.",
  ),
};

export const headerHelp = {
  dismiss: hint("Dismiss", "Hide this message and return to the workspace."),
  update: (version: string) =>
    hint(
      "HappyMeasure " + version + " available",
      "Review the release in About. Opening this panel does not start installation.",
    ),
  more: hint("More", "Show the commands that do not fit in the command bar."),
  hardware: (name: string | undefined, locked: boolean) =>
    hint(
      "Instrument setup",
      "Verify a serial instrument, switch to a simulator or disconnect.",
      locked
        ? "Finish the current operation and resolve any output or recovery warning first."
        : name,
    ),
  output: (
    simulated: boolean,
    on: boolean | null,
    verified: boolean,
    fault: boolean,
  ) => {
    if (fault)
      return hint(
        "Output unconfirmed",
        "Check output at the instrument before recording a manual check.",
        "Open recovery",
      );
    if (simulated)
      return hint(
        "Simulator output",
        "This indicator follows the simulated source. Open the wiring diagram to review the selected terminals and sensing.",
      );
    if (on === null)
      return hint(
        "Output unknown",
        "There is no current confirmation. If using hardware, verify output directly at the instrument.",
      );
    return hint(
      "Output status",
      verified && !on
        ? "The meter reported OFF at the last verification. Check the instrument before handling the device."
        : "This reflects the output command. Check the actual state on the instrument.",
      "Review output and wiring",
    );
  },
  ratio: hint(
    "Calculated V / I",
    "Voltage divided by current at the last point. The source value may be a setting.",
    "A dash appears when the ratio is undefined, including at zero current.",
  ),
  limit: hint(
    "Reading at or above limit",
    "The last reading’s magnitude reached the programmed limit. The instrument trip state is unknown.",
  ),
  trip: hint(
    "Trip status unknown",
    "No hardware trip flag is available. The limit comparison uses the recorded reading.",
  ),
  detach: hint(
    "Open in separate window",
    "Show the meter and live controls on another display. Closing that window leaves the run active.",
  ),
  enlarge: hint(
    "Enlarge",
    "Make the meter digits easier to read from a distance.",
  ),
  reduce: hint("Reduce", "Return the readouts to their normal size."),
  details: (record: boolean) =>
    hint(
      "Details",
      record
        ? "Inspect recorded settings, range changes, pauses and warnings for this trace."
        : "Review the next program and its timing before you start.",
    ),
};

export function startHelp({
  live,
  busy,
  configured,
  invalid,
  simulation,
}: {
  live: boolean;
  busy: boolean;
  configured: boolean;
  invalid: string;
  simulation?: boolean;
}) {
  if (live)
    return hint("Start", "Wait for the current run to finish or use Stop.");
  if (busy) return hint("Start", "Wait for the current operation to finish.");
  if (simulation === undefined)
    return hint(
      "Start",
      "Choose a simulator or verify a connected instrument first.",
    );
  if (invalid)
    return hint("Start", "Correct the next program before starting.", invalid);
  if (!configured)
    return hint(
      "Start",
      "Wait for the measurement engine to validate this program.",
    );
  return hint(
    "Start",
    simulation
      ? "Run the next program on the simulator. No physical output is enabled."
      : "Review the target, wiring and limits. A separate confirmation is required to enable physical output.",
  );
}

export function pauseHelp(paused: boolean, unavailable?: string) {
  return hint(
    paused ? "Resume" : "Pause",
    paused
      ? "Continue this run. Output may turn on if you paused before the first reading."
      : "Request a pause at the next safe point. Bias can remain on while paused.",
    unavailable ??
      (paused
        ? "Scheduled readings resume without replaying missed intervals."
        : "Use Stop to request output off."),
  );
}

export function stopHelp({
  mainView,
  active,
  pending,
}: {
  mainView?: boolean;
  active: boolean;
  pending?: boolean;
}) {
  return hint(
    "Stop",
    !active
      ? "Stop becomes available when a run starts."
      : pending
        ? "Cancel the pending start. If the run has already begun, the engine will request output off."
        : "End this run and request output off. Readings already received are retained.",
    active
      ? "Serial I/O can delay shutdown. Verify output on the instrument."
      : undefined,
    active && mainView ? "Esc in main view" : undefined,
  );
}

export const runHelp = {
  confirm: hint(
    "Enable output and start",
    "This starts a physical measurement. Check the target, terminals, sensing, source and compliance first.",
  ),
  progress: hint(
    "Measurement progress",
    "Progress uses the planned point count when available. Timed Fast runs use active acquisition time, excluding pauses.",
  ),
  review: hint(
    "Review shutdown",
    "Check that output is off at the instrument, then review the unresolved warning.",
  ),
  recover: hint(
    "Recover trace",
    "Retry Stop for the interrupted run and retrieve remaining readings from the last accepted point.",
  ),
};

export const rangeHelp = {
  open: hint(
    "Adjust current range",
    "Review the measured current range or request a change during this run. Opening the controls leaves the range unchanged.",
  ),
  auto: hint(
    "Automatic current range",
    "Let the instrument choose the current measurement range during this run. Range changes can add settling time.",
  ),
  lock: (available: boolean) =>
    hint(
      "Lock current range",
      "Fix the range at the last reported scale. A fixed range can reduce the effective current limit.",
      available
        ? undefined
        : "Requires an allowed range reported by live telemetry.",
    ),
  fixed: hint(
    "Fixed current range",
    "Choose the scale for measuring current. Press Apply to request the change.",
  ),
  apply: (value: string) =>
    hint(
      "Apply range",
      "Request the selected range for this run. A low range can reduce the effective current limit or cause an overrange reading.",
      value,
    ),
  stale: "The panel lost contact. Check the instrument and the main window.",
};

export const monitorHelp = {
  checkpoint: hint(
    "Time recovery",
    "Saved readings are in complete batches on disk. A sudden interruption can still lose pending readings.",
    "After an interruption, check output at the instrument and open Restore.",
  ),
  inspect: hint(
    "View setup",
    "Inspect the locked program without interrupting acquisition.",
  ),
  back: hint(
    "Back to monitor",
    "Return to live timing and readings. Acquisition continues in either view.",
  ),
  readings: hint(
    "Readings",
    "Number of samples received for this run, including those outside the visible chart.",
  ),
  rate: hint(
    "Mean rate",
    "Number of intervals divided by the time from the first to the latest sample. Pauses count toward that time.",
    "Requires at least two readings.",
  ),
  latest: hint(
    "Latest interval",
    "Time between the two most recent samples, including any pause.",
  ),
  longest: hint(
    "Longest interval",
    "Largest interval between consecutive samples in this run. A recorded pause is marked only if it overlaps the interval.",
  ),
  locate: hint(
    "Locate longest interval",
    "Open the Time plot and place A/B on the two samples around this interval. Fit resumes the normal window.",
  ),
  chart: hint(
    "Recent sample intervals",
    "Bars show the time between successive readings. Peak is the longest gap in this window.",
    "Up to 120 intervals, including pauses",
  ),
  mean: hint(
    "Mean",
    "Average of the most recent signed readings, independent of plot zoom.",
  ),
  sigma: hint(
    "Standard deviation",
    "Population standard deviation of the latest 120 readings or all readings if fewer. Zoom and Last N have no effect.",
  ),
  span: hint(
    "Peak to peak",
    "Maximum minus minimum in the recent readings. A single extreme value can widen this span.",
  ),
};

export const settingsHelp = {
  theme: {
    Light: hint("Light", "Use a light background for the workspace and plots."),
    Dark: hint("Dark", "Use a dark background for the workspace and plots."),
  },
  font: hint(
    "Interface font",
    "Choose the typeface for the workspace. Meter digits use their own numeric font.",
  ),
  size: hint(
    "Text size",
    "Adjust interface text size. Narrower windows may move more commands into More.",
  ),
  openPanel: hint(
    "Automatic front panel",
    "Open a separate window for readings and live controls each time a run starts.",
  ),
  record: hint(
    "Keep session log",
    "Retain recent events on this PC across launches. Turning this off clears the saved log.",
  ),
  backup: hint(
    "Automatic backup",
    "Save completed runs and write recovery batches during Time runs. Stopped or failed runs with readings still attempt a final backup when this is off.",
    "Find saved copies in Restore.",
  ),
  markers: hint(
    "Point markers",
    "Show markers on plotted samples. Plot exports use the displayed detail. Save Readings CSV for every original sample.",
  ),
  refresh: hint(
    "Display refresh",
    "Choose how often the display requests updates during a run. A longer interval reduces redraws while acquisition continues independently.",
  ),
  classic: hint(
    "Import classic settings",
    "Review classic JSON presets and preferences before adding them to this desktop.",
  ),
  applyPrefs: hint(
    "Also apply classic preferences",
    "Replace the listed display, backup and log choices when adding these presets. Leave unchecked to keep your current preferences.",
  ),
  add: hint(
    "Add to presets",
    "Add only the validated programs. Skipped entries stay in the original file. Duplicate names receive a number and your current setup stays unchanged.",
  ),
  autoUpdates: hint(
    "Automatic update checks",
    "Check GitHub Releases in the background once a day while idle. You decide when to install.",
  ),
  later: hint(
    "Later",
    "Hide this reminder until the next check. You can reopen About at any time.",
  ),
  reviewUpdate: (blocked: string) =>
    hint(
      "Review update",
      blocked ||
        "Check for unsaved traces and review the restart before downloading.",
    ),
  install: hint(
    "Install and restart",
    "Download the update, verify its signature and close HappyMeasure for installation.",
  ),
  releases: hint(
    "Open GitHub Releases",
    "Open HappyMeasure releases in your default browser to download the update manually.",
  ),
  updates: hint(
    "Check for updates",
    "Check GitHub Releases online. This check does not install an update.",
  ),
  diagnostics: hint(
    "Hardware diagnostics",
    "Disconnect the device under test first. This checks communication and output off without measuring a sample.",
  ),
  summary: hint(
    "Save summary",
    "Write a JSON diagnostic summary without the serial number, port or raw instrument replies.",
  ),
  saveLog: hint(
    "Save log",
    "Save all retained events, including filtered rows. New timestamps in the text file use UTC.",
  ),
  clear: hint(
    "Clear log",
    "Confirm before removing all retained events, including hidden ones. Measurements and files stay intact.",
  ),
};

export const columnHelp = {
  Comment: hint("Comment", "Show the comment saved with each measurement."),
  Mode: hint(
    "Mode",
    "Show which quantity was sourced and which was measured, in that order.",
  ),
  Source: hint(
    "Source",
    "Show the source settings or recorded endpoints for the trace.",
  ),
  Limit: hint(
    "Limit",
    "Show the configured compliance limit when recorded. This column cannot establish whether the meter reached compliance.",
  ),
  Points: hint(
    "Points",
    "Show how many readings the trace contains. A second number indicates a different planned point count.",
  ),
  Time: hint(
    "Time",
    "Show elapsed time at the last reading when the trace has a usable timeline.",
  ),
  NPLC: hint(
    "NPLC",
    "Show the recorded integration setting in power line cycles. Historical files may lack actual timing information.",
  ),
};

export const dataHelp = {
  color: (color: string) =>
    hint(
      "Trace color",
      "Change the line and legend color for this trace.",
      color,
    ),
  previous: hint("Previous readings", "Go back one page of up to 100 samples."),
  next: hint("Next readings", "Advance one page of up to 100 samples."),
  preset: hint(
    "Preset name",
    "Use a unique name so that the saved program is easy to find.",
  ),
  save: hint(
    "Save current setup",
    "Save the validated next program as a local preset. Provide a new name to enable saving.",
  ),
  load: hint(
    "Load preset",
    "Load the next program and keep the current instrument, terminals and sensing. Review the limits before starting.",
  ),
  delete: hint(
    "Delete preset",
    "Review and confirm removal. Existing traces stay in the session.",
  ),
  refresh: hint(
    "Refresh backups",
    "Read the list of recovery files from the local backup folder again.",
  ),
  restore: hint(
    "Restore trace",
    "Open this backup as a trace without changing your next program.",
  ),
  legend: hint(
    "Legend name",
    "Rename this trace in the session. CSV export keeps the recorded device name.",
  ),
  backup: hint(
    "Back up now",
    "Save a recovery copy of this trace to the local backup folder. Find it later in Restore.",
  ),
  retry: hint(
    "Retry backup",
    "Retry writing this trace to the backup folder. If that still fails, save a CSV elsewhere.",
  ),
  remove: (confirm: boolean) =>
    hint(
      confirm ? "Confirm removal" : "Remove trace",
      "Remove this trace from the session. Unsaved readings will be lost. Files already on disk stay in place.",
    ),
  saveAs: hint(
    "Save CSV as",
    "Choose a destination for the full trace. Canceling keeps the unsaved warning.",
  ),
  discard: hint(
    "Discard",
    "Review the choice to close without saving this trace. You can still keep the readings.",
  ),
  confirm: hint(
    "Confirm discard",
    "Allow closing without another reminder for this trace. Any unsaved readings will be lost on close.",
  ),
  keep: hint(
    "Keep readings",
    "Keep this trace pending so you can save a CSV or create a recovery copy.",
  ),
  manual: hint(
    "Record manual check",
    "Acknowledge the warning only after checking output at the instrument. This action sends no output command.",
  ),
  close: hint(
    "Close",
    "Dismiss this dialog and return to the workspace.",
    undefined,
    "Esc",
  ),
  skip: hint(
    "Skip duplicates",
    "Load only traces that do not already match records in the session.",
  ),
  copies: hint(
    "Keep copies",
    "Load every trace in the file, including those already in the session.",
  ),
};
