import type { Trace, storageState } from "../model";
import type { PlotView } from "../plotMath";
import type { Tip } from "./tip";

// Use the plotted axis mode here. The selected trace may be hidden, and the
// draft may describe an entirely different instrument program.
const views = {
  Linear: {
    title: "Linear view",
    body: "Plot signed readings against source values. Select additional views to inspect the same samples across plots.",
  },
  Log: {
    title: "Logarithmic view",
    body: "Compare the magnitude of the measured signal across decades. Zero breaks the curve. Use Linear to check polarity.",
  },
  "V/I": {
    title: "Static resistance · V/I",
    body: "Divide voltage by current at each sample. Zero current leaves a gap. The source value may be a commanded setting.",
  },
  "dV/dI": {
    title: "Differential resistance · dV/dI",
    body: "Estimate the local slope of voltage against current from neighboring samples. Repeated or reversing source or current values can leave gaps.",
  },
  Time: {
    title: "Time view",
    body: "Plot the measured signal against elapsed time. If any displayed trace lacks usable timestamps, all curves use sample numbers.",
  },
} satisfies Record<PlotView, Tip>;

export function viewTip(view: PlotView, mode: Trace["mode"]): Tip {
  const voltage = mode === "VOLT";
  const detail =
    view === "Time"
      ? voltage
        ? "Measured current"
        : "Measured voltage"
      : voltage
        ? "Source axis · voltage"
        : "Source axis · current";
  return { ...views[view], detail };
}

export const plotHelp = {
  preview: {
    title: "Show source preview",
    body: "Check planned setpoints before starting. The preview creates no readings and leaves output unchanged.",
  },
  controls: {
    title: "Show plot controls",
    body: "Choose one or more views for recorded readings. Preview returns to the planned source values.",
  },
  next: {
    title: "Preview next program",
    body: "Check the draft alongside recorded measurements. Editing the draft preserves zoom and cursors.",
  },
  back: {
    title: "Back to plots",
    body: "Close the program preview and keep the draft, zoom and cursor positions.",
  },
  resize: {
    title: "Resize plot and preview",
    body: "Drag the divider to adjust the two panes. Double-click to restore their original widths.",
    shortcut: "← → resize · Enter resets",
  },
  focus: {
    title: "Focus plots",
    body: "Hide the side panel and records. Keep the meter, run controls, zoom and cursors in place.",
  },
  restore: {
    title: "Exit plot focus",
    body: "Return to the previous panel and record layout without resetting the plots.",
  },
  expandLegend: {
    title: "Expand legend",
    body: "Read the full names and sample counts for all plotted traces.",
  },
  collapseLegend: {
    title: "Collapse legend",
    body: "Return to the single-line legend.",
  },
  hide: {
    title: "Hide plot",
    body: "Make more room for the trace table. Acquisition and data storage continue unchanged.",
  },
  show: {
    title: "Show plot",
    body: "Restore the chart area. Use the eye beside each trace to choose which curves to display.",
  },
  fit: {
    title: "Fit axes",
    body: "Reset pan and zoom on every plot and follow new readings automatically.",
  },
  resume: {
    title: "Resume auto-fit",
    body: "Release the held view so this plot follows new readings again.",
    shortcut: "Double-click the plot",
  },
  options: {
    title: "Plot options",
    body: "Change point markers, the Time window and display refresh. Sampling and CSV data stay unchanged.",
  },
  window: {
    title: "Time window",
    body: "Display all samples or only the most recent points in Time. The trace count, mean rate and CSV use the full record.",
  },
  export: {
    title: "Save plot",
    body: "Save all selected charts and the legend as PNG, SVG or PDF. Includes charts below the viewport. Excludes preview and cursor overlays.",
    detail: "Use CSV export for full-resolution readings.",
  },
  cursors: {
    title: "A/B cursors",
    body: "Click two samples on the same curve to calculate B minus A. Clicking a different curve starts a new pair.",
    detail:
      "On a Time trace, open Stats to compare the interval across traces.",
  },
  clear: {
    title: "Clear cursors",
    body: "Remove both markers and their differences. Cursor mode stays on for the next pair.",
  },
  voltage: {
    title: "Voltage difference",
    body: "Voltage at B minus voltage at A, with the original signs.",
  },
  current: {
    title: "Current difference",
    body: "Current at B minus current at A, with the original signs.",
  },
  elapsed: {
    title: "Elapsed time difference",
    body: "Time at B minus time at A. A dash indicates missing or unusable timing.",
  },
  resistance: {
    title: "Change in static resistance",
    body: "Subtract V/I at A from V/I at B. A zero current at either cursor makes the result undefined.",
    detail: "Δ(V/I) = (V/I)B − (V/I)A",
  },
} satisfies Record<string, Tip>;

export function legendTip(label: string): Tip {
  return {
    title: "Select plotted trace",
    body: "Hover to highlight this curve. Selecting a different trace updates the meter and clears the previous A/B pair.",
    detail: label,
  };
}

export function rateTip(stats: string, valid: boolean): Tip {
  return {
    title: "Recorded sample rate",
    body: valid
      ? "Divide the number of sample intervals by elapsed time from the first to the latest reading. This average includes pauses."
      : "A rate requires at least two samples with strictly increasing, nonnegative timestamps.",
    detail: stats,
  };
}

export function markerTip(label: string, sample: string): Tip {
  return {
    title: (sample ? "Move cursor " : "Place cursor ") + label,
    body: "Choose a point on the curve or step through the original readings in acquisition order.",
    detail: sample || undefined,
    shortcut: "← → one sample",
  };
}

export const traceHelp = {
  find: {
    title: "Find trace",
    body: "Jump to a trace by name, device or comment. Type #02 for an exact trace number. Search keeps the current visibility and export scope.",
    shortcut: "Ctrl+F",
  },
  dismiss: {
    title: "Close trace search",
    body: "Return to the list and keep the current selection.",
    shortcut: "Esc",
  },
  import: {
    title: "Import CSV",
    body: "Add recorded traces for inspection. You can review duplicates before adding them. The connected instrument stays unchanged.",
  },
  columns: {
    title: "Columns",
    body: "Choose which recorded settings and counts appear in the table. Hidden columns remain available in the data.",
  },
  data: {
    title: "View data",
    body: "Inspect the selected trace by sample number, including readings outside the visible chart window.",
  },
  compare: {
    title: "Compare settings",
    body: "Choose two traces to compare their initial measurement settings. Missing or unverified values are excluded from the change count.",
  },
  actions: {
    title: "Trace actions",
    body: "Inspect details, edit the legend, reuse settings, save a backup or remove this trace.",
  },
  options: {
    title: "Export options",
    body: "Choose all traces with the eye on or the entire trace list. CSV includes full-resolution readings regardless of zoom.",
  },
  visible: {
    title: "Export visible traces as CSV",
    body: "Save every trace with its eye on, including those marked Other axis. The current plot window and search have no effect.",
  },
  all: {
    title: "Export all traces as CSV",
    body: "Save the entire trace list, including hidden and imported traces. Use the main Export button for one selected trace.",
  },
  pin: {
    title: "Pin reference",
    body: "Use this trace as the baseline for the change count on each row. Pinning leaves the next program unchanged.",
  },
  unpin: {
    title: "Unpin reference",
    body: "Remove the comparison column and keep the recorded traces.",
  },
  matches: {
    title: "Show matching settings",
    body: "Include settings shared by both traces. This leaves the difference count unchanged.",
  },
} satisfies Record<string, Tip>;

export function csvTip(t: Trace): Tip {
  return {
    title: "Export selected CSV",
    body: "Save all readings from the selected trace, even when its eye is off. The recorded device name is preserved.",
    detail:
      "Trace " +
      t.no +
      (t.visible ? "" : " · Hidden") +
      (t.recovering ? " · Recover before exporting" : ""),
  };
}

export function reuseTip(t: Trace): Tip {
  return {
    title: "Copy settings to next run",
    body: "Replace the draft with this trace’s program. Keep the current instrument, terminals and sensing. Review the limits before starting.",
    detail: t.recovering
      ? "Recover this trace first."
      : t.configIssue
        ? "The recorded setup is incomplete or invalid."
        : "Trace " + t.no,
  };
}

export function visibilityTip(visible: boolean, display: string): Tip {
  return {
    title: visible ? "Hide trace" : "Show trace",
    body: "Toggle this curve and its inclusion in Export visible. The meter and single-trace export follow the selection.",
    detail:
      display === "Other axis"
        ? "Select this trace to switch source axes."
        : undefined,
  };
}

export function traceListTip(folded: boolean): Tip {
  return {
    title: folded ? "Expand trace list" : "Collapse trace list",
    body: "Toggle the rows while keeping the toolbar and current selection available.",
  };
}

export function pickerTip(title: string): Tip {
  return {
    title,
    body: "Choose a trace for this comparison. Selecting the opposite trace swaps the two columns. Plot selection and the draft stay unchanged.",
  };
}

export function draftTip(source: string, origin: string): Tip {
  return {
    title: "Next run vs " + source,
    body: "Review the next program against the selected trace. The count excludes device names and comments and unknown settings.",
    detail: origin || undefined,
  };
}

export function selectionTip(t: Trace): Tip {
  return {
    title: "Trace " + t.no,
    body: "Select this trace for the meter and CSV export. Double-click to open its recorded settings and events.",
    detail: t.name,
    shortcut: "↑ ↓ move · Home / End jump",
  };
}

export function differenceTip(
  t: Trace,
  reference: Trace,
  unknown: number,
): Tip {
  return {
    title: "Trace " + t.no + " vs reference " + reference.no,
    body:
      t.id === reference.id
        ? "Other traces are compared against this setup."
        : "Review differences in the recorded setup. Unknown settings are excluded from the count.",
    detail: unknown
      ? unknown + (unknown === 1 ? " unknown setting" : " unknown settings")
      : undefined,
  };
}

const storage = {
  Saving:
    "The measurement ended. Waiting for the recovery copy to finish. You can save a CSV in another folder.",
  Recording: "The run is active. Check storage again after it finishes.",
  "Save needed":
    "The recovery write failed. Retry backup or save the CSV in another folder before closing.",
  Incomplete: "Recover the remaining readings before exporting this trace.",
  Exported: "A CSV containing this trace was saved.",
  "Backed up": "A recovery copy was written. Use Restore to reopen it.",
  Imported: "This trace came from a CSV file.",
  Restored: "This trace came from a recovery copy.",
  "In memory":
    "Save a CSV or create a backup before closing to keep these readings.",
  "No data": "This trace contains no readings.",
} satisfies Record<ReturnType<typeof storageState>, string>;

export function storageTip(state: keyof typeof storage, t: Trace): Tip {
  return {
    title: state,
    body:
      state === "Restored" && t.loadedFrom === "Workspace"
        ? "This trace came from a saved experiment workspace."
        : storage[state],
    detail:
      t.backupError ||
      (t.exported && t.backedUp ? "Exported and backed up" : undefined),
  };
}
