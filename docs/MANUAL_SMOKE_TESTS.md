# Manual smoke tests

Use a disposable Windows profile and synthetic data. Follow the [release checklist](RELEASE_CHECKLIST.md) for automated gates. Use the simulator except for the separate hardware protocol.

## Layout and keyboard

1. Test both themes at normal and large Windows scaling. Start wide at 1360 × 820 and narrow to 800 × 600 for React or 760 × 500 for Classic. Keep the connection, both signed values and units, and Stop reachable. Check scroll access to setup, settings and log actions at low height.
2. Open **More** only when commands overflow. Check that each command appears once. Use arrows, Escape and an outside click, then widen again. Test keyboard focus in dialogs and partially edited fields across a resize. In the running React main view, Escape can request Stop once overlays have closed.
3. Edit Step and compliance beside a recorded trace and check draft changes. Resize the plot and retain edits and selection. Check both axes and the cursor across Linear and Log at a shared sample. Verify that table columns leave the plot unchanged.
4. Switch Time profiles. In Custom, associate each checkbox with its label and confirm disabled controls such as filter count look inactive. Check the history field in dark mode, range provenance and Details for the displayed result.
5. During a long simulated Time run, check for flicker or unstable axes, test a short rolling window, then review the whole trace and count exported rows. Verify that both Pause/Resume and Stop remain accessible.

## React installed and portable

1. Launch the installed copy from Start or extract the entire portable ZIP and open `HappyMeasure.exe`. In **Instrument setup** select **Use simulator**. Check **Verify automatically on startup** is initially off for serial targets.
2. Run a Step sweep. Verify **Device** above **Comment**, the separate-window command beside Enlarge and terminals and sensing in Instrument setup. Inspect a disabled action and the NPLC hint by pointer or keyboard. Open About and check the fixed project destinations.
3. Select a recorded trace and edit the next program. Open **Next run vs Trace**, switch plots and check recorded data remain unchanged. Hide one trace and compare selected, visible and all CSV exports. Cancel Save As and check the save status stays unchanged, then save and reimport the file.
4. Start continuous simulated Time. Open the separate meter. Check that F5, Ctrl+R and context-menu actions cannot reload either window. Confirm that dismissing a staged range sends no change. Close the separate meter and verify acquisition continues. Stop and start again.
5. Close the native main window during simulated acquisition. Verify recovery and clean exit with the engine stopped. With automatic backup off, finish a second trace and cancel the close review. Save it, then close. Use the [recovery guide](ERROR_RECOVERY.md) for blocked writes or unresolved shutdown alerts.

### Update checks

- **Installed React.** From a trusted previous build, choose **About → Check for updates**. Test deferral and explicit acceptance of a signed candidate. Confirm a busy or unresolved session prevents installation. Verify the restarted version, preferences and a sample backup with the [installer procedure](WINDOWS_INSTALLER.md). Check offline handling and failed verification separately.
- **Portable React.** Verify that an offered update opens the release page for a manual download. No in-place installation should occur.

## Classic Tk

Launch `Run_HappyMeasure.bat` from source or the packaged classic executable. Connect the debug simulator. Start a sweep, pause, resume, stop and start again. Repeat after a simulated failure, then disconnect and reconnect. Verify that flags clear, partial outcomes stay visible and the UI returns to a usable state.

Check the eight right-side commands at wide width, developer tools in a short window and the scrollable log. In Classic, right-click the Time plot for display options. Verify the following controls with the simulator.

### Toolbar and meter

1. Confirm Hardware stays visible when resizing and shows the connected simulator. Navigate to Plot and Setup from the right. Verify a second click on Setup leaves a partially typed step intact.
2. On a narrow window, open More and use the arrow keys to visit a hidden command. Press Escape, reopen More and select About. Widen the window and check that all commands return and More closes.
3. Select a recorded sweep. Toggle Enlarge and Reduce, check both units, the trace identity and the sign on negative readings. Repeat with a current source and during a Time hold. Keep the same curve selection and time history.
4. During acquisition check that Presets, Restore and Settings stay locked both on the toolbar and in More. Verify that STOP remains reachable and the chart, command status and measured values still update.
5. Toggle Preview in each mode. Verify the small and full preview agree and the selected mode, setpoints, count and draft survive.

### Setup and review with the simulator

1. Choose Simulator in Hardware. Change sense between two and four wires, confirm the diagram follows, then Connect.
2. Open Edit setup. Run Step, then repeat with a second device name and the same source coordinates. Confirm the last source and measured value match the last CSV row for each selected trace.
3. Edit the next device name and change the step using an explicit unit. Verify Key changes against the selected trace. Select the earlier result. Details must describe the recorded run and Next run must keep the new name. Disconnect and verify the live indicator changes while recorded data remains identifiable.
4. Reconnect. Enable Linear and Log and hover on Linear. Check the source coordinate on both, the signed difference against the two saved samples and the absence of a difference for unmatched coordinates. Check that the hover label is absent from exported images.
5. Attempt a change of kind and cancel the existing-trace prompt. Verify the traces remain. Save or clear explicitly before changing to Adaptive. Enter two segments, enable Forward + reverse and check the total against the forward count with a single turning point.
6. Open Time, change the acquisition profile, then Discard. Reopen and verify the earlier kind, timing and draft fields. An explicitly cleared trace stays cleared.
7. Run Time and open View setup. Check fields are locked, STOP stays accessible and Hide setup preserves the live run. After Stop check the draft is editable again. A wide window restores the previously open setup dock. A compact window shows the completed result. Confirm a fresh start clears stale live readings.

### Editor boundaries

1. While editing Step, enter `1 mA` for current compliance and `10 mV` for voltage step. Resize from a wide to a compact window and back, then Expand and Dock. Check all values and trace selections survive.
2. Paste a voltage into the current compliance field. Immediately press Start. Check for an error, no new run, and the original invalid text still available for repair. Correct it and verify a valid simulator measurement. Cancel a large finite plan before allocation.
3. In Adaptive add and remove rows, switch to Text, add an inline comment and return to Table. Edit a single cell, check the forward count and preview, and verify untouched lines and comments survive. Try more than five segments and use the paging controls.
4. Save a Custom preset with known delay and trigger delay. Change both, switch to Fast, load the preset and verify the saved values reach the next configuration.
5. Collapse Traces, fit the axes and export the plot. Reopen Traces, inspect View data and verify the full CSV count. Check compact Actions still exposes the same commands.

### Constant-Time / Time plot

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

### Trace/export smoke test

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

### Settings and diagnostics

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
- UI Diagnostics sends no hardware commands.

### Classic updater only

Use a disposable copy. The source launcher should offer the release page for manual upgrades. Only the classic packaged updater uses the older portable ZIP workflow. Verify asynchronous metadata checks, refusal during an active run, digest verification before replacement, explicit confirmation and a manual fallback when the package lacks a usable hash. Canceling, network errors or rate limits must leave the program usable. Check the edition of the offered ZIP before accepting.

## Project hub

At desktop and mobile widths, open the deployed HappyMeasure Pages hub. Verify that cards fit and that the release, Map Reconstruction and IV Fitter links resolve to the intended destinations.

## Real hardware

After the software gates, follow the [no-DUT guide](HARDWARE_DRY_RUN_GUIDE.md), [preflight](HARDWARE_PREFLIGHT.md) and [staged hardware protocol](HARDWARE_VALIDATION_PROTOCOL.md). Stop after a failed check and verify physical output off at the meter.
