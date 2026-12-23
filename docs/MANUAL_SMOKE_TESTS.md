# Manual Smoke Tests

Run these checks after the automated source gates and before release packaging/hardware verification. Real hardware is required only where explicitly stated.

## Simulator state flow

1. Start `Run_HappyMeasure.bat`.
2. Connect the debug simulator.
3. Start a sweep.
4. Pause/Resume on a supported active sweep.
5. Stop the sweep.
6. Start again.
7. Abort/error a run using a safe simulator path if available.
8. Start again.
9. Disconnect and reconnect.

Expected:

- status does not remain stuck in an active state after Stop/Abort/completion;
- Start works again from documented ready states;
- stop/pause flags do not leak into the next run;
- partial/aborted data are not presented as a normal completed run.

## Toolbar and meter with the simulator

1. Confirm Hardware stays visible when resizing and shows the connected simulator. Navigate to Plot and Setup from the right. Verify a second click on Setup leaves a partially typed step intact.
2. On a narrow window, open More and use the arrow keys to visit a hidden command. Press Escape, reopen More and select About. Widen the window and check that all commands return and More closes.
3. Select a recorded sweep. Toggle Enlarge and Reduce, check both units, the trace identity and the sign on negative readings. Repeat with a current source and during a Time hold. Keep the same curve selection and time history.
4. During acquisition check that Presets, Restore and Settings stay locked both on the toolbar and in More. Verify that STOP remains reachable and the chart, command status and measured values still update.
5. Toggle Preview in each mode. Verify the small and full preview agree and the selected mode, setpoints, count and draft survive.

## Setup and review with the simulator

1. Choose Simulator in Hardware. Change sense between two and four wires, confirm the diagram follows, then Connect.
2. Open Edit setup. Run Step, then repeat with a second device name and the same source coordinates. Confirm the last source and measured value match the last CSV row for each selected trace.
3. Edit the next device name and change the step using an explicit unit. Verify Key changes against the selected trace. Select the earlier result. Details must describe the recorded run and Next run must keep the new name. Disconnect and verify the live indicator changes while recorded data remains identifiable.
4. Reconnect. Enable Linear and Log and hover on Linear. Check the source coordinate on both, the signed difference against the two saved samples and the absence of a difference for unmatched coordinates. Check that the hover label is absent from exported images.
5. Attempt a change of kind and cancel the existing-trace prompt. Verify the traces remain. Save or clear explicitly before changing to Adaptive. Enter two segments, enable Forward + reverse and check the total against the forward count with a single turning point.
6. Open Time, change the acquisition profile, then Discard. Reopen and verify the earlier kind, timing and draft fields. An explicitly cleared trace stays cleared.
7. Run Time and open View setup. Check fields are locked, STOP stays accessible and Hide setup preserves the live run. After Stop check the draft is editable again. A wide window restores the previously open setup dock. A compact window shows the completed result. Confirm a fresh start clears stale live readings.

## Editor boundaries

1. While editing Step, enter `1 mA` for current compliance and `10 mV` for voltage step. Resize from a wide to a compact window and back, then Expand and Dock. Check all values and trace selections survive.
2. Paste a voltage into the current compliance field. Immediately press Start. Check for an error, no new run, and the original invalid text still available for repair. Correct it and verify a valid simulator measurement. Cancel a large finite plan before allocation.
3. In Adaptive add and remove rows, switch to Text, add an inline comment and return to Table. Edit a single cell, check the forward count and preview, and verify untouched lines and comments survive. Try more than five segments and use the paging controls.
4. Save a Custom preset with known delay and trigger delay. Change both, switch to Fast, load the preset and verify the saved values reach the next configuration.
5. Collapse Traces, fit the axes and export the plot. Reopen Traces, inspect View data and verify the full CSV count. Check compact Actions still exposes the same commands.

## Constant-Time / Time plot

1. Select Constant Time with Standard acquisition and run a short trace.
2. Switch among Standard, Fast and Custom. Check the Custom tab and dependent fields are available only for supported configurations.
3. In Time plot settings, exercise marker `Auto`, `On`, and `Off`.
4. Select `Last N` with a small N and run long enough to exceed it.
5. Confirm the live view follows the latest points without obvious axis/canvas flashing.
6. Finish/Stop the run and switch to the completed trace.

Expected:

- Last-N affects live display only; authoritative data are not truncated;
- the completed trace can show the full elapsed-time range;
- large completed traces do not re-enable a dense marker cloud under Auto;
- acquisition remains responsive when render refresh is slower than sample arrival.

## Trace/export smoke test

1. Run a simulator trace for device A.
2. Rename the trace to a name containing underscores.
3. Run a second trace for device B.
4. Hide one trace.
5. Export selected, visible, and all traces.
6. Clear all.
7. Import the exported CSV files.

Expected:

- renamed trace metadata are preserved;
- export-visible excludes hidden traces and export-all includes them;
- Time/Adaptive/underscore-containing names do not duplicate filename tokens;
- Clear All resets the workspace save/export state coherently;
- imported traces restore plot/list metadata without modifying source data.

## Settings and diagnostics

1. Back up `config/settings.json` and `config/presets.json`.
2. Disable **Check Updates on Startup** and save/review settings.
3. Reopen the settings review and confirm the preference remains disabled.
4. Enable developer tools and run **UI Diagnostics** in a short/low-height window.
5. Confirm UI Diagnostics returns to a usable Settings page and all diagnostics actions remain reachable by scrolling.
6. Restart the UI once with no unsaved work and confirm the replacement process launches cleanly.

Expected:

- missing/old settings fields fall back safely;
- string booleans such as `"False"` are interpreted correctly;
- corrupt settings do not prevent startup;
- review/save does not silently reset unrelated preferences;
- diagnostics do not invoke hardware actions.

## Project hub

Open the deployed HappyMeasure Pages site and confirm the HappyMeasure release link, Map Reconstruction Web link and IV Fitter Web link resolve to their intended destinations.

## Update flow

Use a disposable portable/source test environment; never test updater replacement against the only copy of user data.

Expected:

- update metadata checking is asynchronous/non-blocking;
- a release with a valid portable asset plus SHA-256 digest may offer **Download and install** only after explicit user confirmation;
- a release without a usable digest falls back to opening/manual download rather than installing unverified bytes;
- cancelling the prompt does not replace files;
- offline/rate-limit/error paths remain non-blocking and readable.

## Real hardware preflight

Only after source/desktop gates pass, and with a known safe setup, run:

```bat
python -m happymeasure.hardware_preflight COM3 --baud 9600
```

Expected:

- it queries identity and sends output off only;
- it does not source voltage/current or run a sweep;
- failures produce a readable preflight failure;
- the instrument front panel is physically confirmed OFF before proceeding to the staged hardware protocol.
