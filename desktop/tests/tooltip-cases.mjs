import assert from "node:assert/strict";
import * as actions from "../src/help/actions.ts";
import * as analysis from "../src/help/analysis.ts";
import * as measurement from "../src/help/measurement.ts";
import { defaults } from "../src/model.ts";

// Walk the shared help modules. A new factory needs representative inputs so
// its text is included in both the copy check and the browser layout pass.
export function tooltipCases() {
  const toggles = [[false], [true]];
  const ready = { configured: true, simulation: true };
  const trace = { no: 1, id: "1", name: "DUT", visible: true };
  const other = { ...trace, id: "2", no: 2, visible: false, recovering: true };
  const ranges = {
    debug: false,
    currentRangesA: [1e-6, 10e-6, 100e-6, 0.001, 0.01, 0.1, 1, 3],
    voltageRangesV: [0.2, 2, 20, 100],
  };
  const examples = {
    commandHelp: [
      ...[
        "Plot",
        "Setup",
        "Presets",
        "Restore",
        "Analysis",
        "Log",
        "Settings",
        "About",
      ].map((k) => [k]),
      ["Setup", true],
      ["Presets", true, true],
    ],
    update: [["1.2b41"]],
    hardware: [
      ["Simulator", false],
      [undefined, true],
    ],
    output: [
      [true, false],
      [false, null],
      [false, false, true],
      [false, true],
      [false, null, false, true],
    ],
    details: toggles,
    startHelp: [
      {},
      { busy: true },
      { live: true },
      { simulation: true },
      { ...ready, invalid: "Invalid step" },
      ready,
      { ...ready, simulation: false },
    ].map((s) => [s]),
    pauseHelp: [...toggles, [false, "Available during a run."]],
    stopHelp: [
      [{ active: false }],
      [{ active: true }],
      [{ active: true, mainView: true }],
      [{ active: true, mainView: true, pending: true }],
    ],
    lock: toggles,
    apply: [["1 µA"]],
    reviewUpdate: [[""], ["Save readings first."]],
    color: [["Teal"]],
    remove: toggles,
    viewTip: ["Linear", "Log", "V/I", "dV/dI", "Time"].flatMap((v) => [
      [v, "VOLT"],
      [v, "CURR"],
    ]),
    legendTip: [["DUT 1"]],
    rateTip: [
      ["110 Sa/s", true],
      ["—", false],
    ],
    markerTip: [
      ["A", ""],
      ["B", "#2"],
    ],
    csvTip: [[trace], [other]],
    reuseTip: [[trace], [other], [{ ...trace, configIssue: true }]],
    visibilityTip: [
      [false, "Hidden"],
      [true, "Other axis"],
    ],
    traceListTip: toggles,
    pickerTip: [["Reference"]],
    draftTip: [["DUT 1", "Simulator"]],
    selectionTip: [[trace]],
    differenceTip: [
      [trace, trace, 0],
      [trace, other, 1],
      [other, trace, 3],
    ],
    storageTip: [
      ...[
        "Saving",
        "Recording",
        "Save needed",
        "Incomplete",
        "Exported",
        "Backed up",
        "Imported",
        "Restored",
        "In memory",
        "No data",
      ].map((k) => [k, trace]),
      ["Restored", { loadedFrom: "Workspace" }],
      ["Save needed", { backupError: "Write failed." }],
      ["Exported", { exported: true, backedUp: true }],
    ],
    profileHelp: toggles,
    complianceHelp: [["VOLT"], ["CURR"]],
    nplcHelp: [
      [1, false],
      [0.1, true],
      [NaN, false],
    ],
    durationHelp: [
      [{}],
      [{ continuous_time: true }],
      [{ fast_acquisition: true }],
    ],
    rangeHelp: [
      [defaults],
      [{ ...defaults, fast_acquisition: true }, ranges],
      [{ ...defaults, mode: "CURR" }, ranges],
    ],
    filterHelp: toggles,
    sequenceHelp: toggles,
    sequenceField: [
      [true, "V"],
      [false, "A"],
    ],
    duplicatesHelp: toggles,
    segmentCell: [
      ["Start", "V", "-0.1"],
      ["Stop", "A", ""],
      ["Step", "A", "1e-6"],
    ],
    segmentAction: ["up", "down", "remove", "duplicate"].flatMap((a) => [
      [a, a, true],
      [a, a, false],
    ]),
    verifyHelp: toggles,
    quantityHelp: [
      [measurement.complianceHelp("VOLT"), "A", "1 µA"],
      [measurement.rangeHelp(defaults, ranges).measure, "A", "1 µA"],
    ],
    size: toggles,
    nextDevice: [["DUT 002"]],
    add: toggles,
  };
  const unique = new Map();
  function visit(group) {
    for (const [key, value] of Object.entries(group)) {
      if (typeof value === "function") {
        assert.ok(
          Object.hasOwn(examples, key),
          "Missing tooltip inputs for " + key,
        );
        for (const inputs of examples[key]) visit({ [key]: value(...inputs) });
      } else if (typeof value === "object" && value) {
        if ("title" in value || "body" in value)
          unique.set(JSON.stringify(value), value);
        else visit(value);
      }
    }
  }
  visit({ actions, analysis, measurement });
  return [...unique.values()];
}
