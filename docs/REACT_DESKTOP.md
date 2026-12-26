# HappyMeasure Windows desktop

## Start on Windows

For a per-user installation, run the [Windows installer](WINDOWS_INSTALLER.md) and open HappyMeasure from the Start menu. Check the update instructions below before switching builds.

For a portable copy, extract the entire portable ZIP. Keep `HappyMeasure.exe`, `HappyMeasure.Engine.exe` and `_internal` together. Start `HappyMeasure.exe` with the Microsoft Edge WebView2 Runtime installed. This build awaits physical hardware qualification.

On first launch, **Instrument setup** opens on the serial tab.

- To explore the app, choose **Use simulator**. The **Simulator** tab lets you select a model.
- For a [first serial connection](#first-serial-connection), leave the device under test (DUT) disconnected and confirm output is off at the meter. Select its Windows COM port and match the baud rate to the instrument. Check the physical leads and select the corresponding terminals and sensing. Choose **Verify & continue**. This checks for a supported identity and an output-off response without enabling output. The software cannot inspect the leads.

The app remembers the last successful choice, including terminals and sensing. It reopens a saved simulator unless you explicitly disconnected it. No previous run or measurement draft resumes. Click the model and port, **Simulator** or **Set up instrument** in the header to change or verify the target, disconnect or access diagnostics.

**Verify automatically on startup** is off by default. When enabled, the app tries only the saved port and baud rate and requires the same instrument identity and a fresh output-off response. If the instrument lacks a reliable unique identifier, verify manually each time. **Disconnect** turns automatic verification off. On failure, setup shows the issue and Start stays unavailable. The app never falls back to simulation.

## First serial connection

Open **Instrument setup → Serial instrument → First-time setup**. The Windows installer and portable ZIP include Python and pySerial. This RS-232 connection uses the Windows COM port directly. It requires neither NI-VISA nor a Keithley instrument driver. GPIB and USBTMC connections are outside this workflow.

1. With the DUT disconnected and output off, connect the meter’s RS-232 port to a PC serial port or USB-to-RS-232 adapter. Use a straight-through DB-9 cable. Avoid null-modem wiring and bare TTL UART modules. See the [Series 2400 manual, section 14](https://download.tek.com/manual/2400S-900-01_K-Sep2011_User.pdf#page=272).
2. Choose **Open Device Manager** or press **Win + X** and choose **Device Manager**. Find the port number under **Ports (COM & LPT)**. If the adapter is missing or has a warning icon, check the cable, USB connection and [Windows driver status](https://support.microsoft.com/en-us/windows/hardware/drivers/update-drivers-through-device-manager-in-windows). Windows Update may already have installed the correct driver.
3. If necessary, identify the chip from the adapter label or documentation. Choose only the matching manufacturer's Windows driver page below. HappyMeasure opens the page in your default browser. It never downloads or installs a driver.
4. Select **Detect COM**, then choose the matching port. A description such as **COM3 — USB Serial Port (FTDI)** comes from Windows. Only verification identifies the meter. If another application has the port open, close its connection and retry.
5. On the meter select RS-232, 8 data bits, no parity, 1 stop bit, no flow control and LF or CR+LF termination. Match the baud rate in HappyMeasure (9600, 19200, 38400 or 57600). Check the [no-DUT procedure](HARDWARE_DRY_RUN_GUIDE.md) and select **Verify & continue**. If the meter does not respond, check the port, cable and meter settings before retrying.

| Adapter chip | Manufacturer’s Windows driver page |
| --- | --- |
| FTDI | [Virtual COM port drivers](https://ftdichip.com/drivers/vcp-drivers/) |
| Prolific PL2303 | [PL2303 series software download](https://www.prolific.com.tw/en/products/smart-i-o-solution-en/usb-1-1-to-uart-serial-printer/) |
| WCH CH340 or CH341 | [CH341SER](https://www.wch-ic.com/downloads/CH341SER_EXE.html) |
| Silicon Labs CP210x | [USB to UART bridge VCP drivers](https://www.silabs.com/software-and-tools/usb-to-uart-bridge-vcp-drivers?tab=downloads) |

If a saved port disappears, reconnect the adapter and select **Detect COM**. Check any new port number in Device Manager. If the model or saved identity differs, confirm the physical instrument before proceeding. Never use a sweep to test a connection. An unresolved output warning requires [output recovery](ERROR_RECOVERY.md).

## Read a control hint

Rest the pointer on a field, its label or a command for half a second. Use **Tab** or **Shift+Tab** to see a hint on keyboard focus. For disabled buttons, use the pointer to check availability. Move away, scroll or continue typing to dismiss a hint. **Esc still requests Stop during acquisition in the main view.** Menus and dialogs retain their own Escape handling.

- Open **Ranges & timing** and point to **NPLC**. The hint estimates integration time at both 50 Hz and 60 Hz. At 1 NPLC these are about 20 ms and 16.7 ms. The interval between saved readings also depends on the instrument, transfer and timing settings. See the [Keithley Series 2400 manual](https://download.tek.com/manual/2400S-900-01_K-Sep2011_User.pdf#page=152).
- Switch the source direction and inspect **Compliance**. A voltage source has a current limit. A current source has a voltage limit. Check the displayed units before starting.
- Point to **Pause** or **Stop** to review what happens to output. Keep using the visible output status and the instrument for verification. A hint never sends an instrument command.

The Windows package includes `First-connection.png`, `Help-NPLC.png` and `Help-Sensing.png` under `docs/screenshots`. The same hints work in a Vite browser preview. A plain `npm run dev` starts the interface only. The native application supplies the measurement engine.

## Set up the next run

The command bar shows the connected target and output status on the left. Plot, Setup, Presets, Restore, Analysis, Log, Settings and About fill the available space on the right. **More** contains the trailing commands only when needed. Choose **Plot** for the full width or **Setup** to edit beside the chart.

Press **Ctrl+K** or choose the magnifying glass in the command bar. Search by task, such as `batch`, `workspace` or `updates`. Use Up and Down to move, Enter to open and Esc to dismiss. The command list opens tools without starting a measurement, writing a file or removing data. Commands that require an idle session are disabled during a run.

The strip shows the active run or selected trace. The compact **Next run matches** row expands to show settings. When they differ, the same control shows the first change and opens a comparison. **Last** marks recorded readings. Check the program, limit and plan under **Next run** before **Start**. Set terminals and sensing in **Instrument setup**. Click **Output** to check the wiring for the next run. The meter shows the recorded wiring of the selected trace. Loading a preset, reusing a trace or discarding edits keeps the current instrument and wiring. Selection, editing and import leave output unchanged.

1. Choose **Voltage → Current** or **Current → Voltage**. Check compliance in the measured units. Setup keeps separate values for each direction.
2. Enter base units or explicit quantities such as `100 mV`, `5 µA` and `−20 fA`. Prefixes are case-sensitive and require the matching unit. The input format does not imply instrument range or resolution. Enter and Shift+Enter move between fields. Unfinished active values block Start. Inactive fields retain edits.
3. Check the preview and limits. **Step** counts a decimal grid and visits a reachable stop once per forward sweep. The arrows between Start and Stop swap the requested endpoints. Check the last planned value when the stop falls between grid points. **Time** holds a constant source. **Adaptive** runs a sequence of source values.
4. Enter **Device** and an optional **Comment** on the row below. **+1** increments a trailing device number for the next run. Editing either label keeps a valid source preview in place. Choose **Start** to validate and record the current program and latest labels. For every physical run, confirm the target, wiring, program and limits in **Review output**. The session stays connected between successful runs. The editor locks while acquiring.

Before the first trace, **Source preview** shows the planned sweep or hold beside Setup. Hover over the sweep or focus it and use Left, Right, Home or End. Sampled previews retain extrema and original point numbers. Use **Plots** to configure views and **Preview** to return. Preview creates no readings. Only full previews label uniform increments. Check the planned turning point against the requested stop for return sweeps.

In **Adaptive → Rows**, enter Start, Stop and Step in V or A. Paste three tab-separated spreadsheet columns into Start to replace rows from that position. Use Up/Down to navigate, Alt+Up/Down to move a row, or the toolbar to duplicate or remove it. **Add segment** starts at the last stop. Use **Text** for comments or over 100 rows. Switching to restricted **Logic** or reopening Setup preserves segments. **Discard** or draft replacement clears inactive edits.

For a repeat run, select a trace and choose **Reuse setup**. This copies a complete program into the draft and keeps the current connection. Check the draft origin and expand **Next run vs Trace** for changes relative to the selected trace. Selection can change the comparison without replacing the draft. Equivalent SI values compare equally. Review the target and use Start separately.

Choose **Next program** beside the view buttons to edit with the recorded chart still open. Resize with the divider or its arrow keys. Double-click or press Enter to reset. At narrow widths close the preview to return to the same chart. Edits preserve zoom and cursors. **Save plot** includes measured charts only. Acquisition and newly imported traces restore the data view.

When plots are visible, the normal meter at 1200 px and above shows **V / I** for the last sample. The source may be a setting. A zero current or invalid ratio gives a dash. Cursor positions do not affect it.

For continuous readings at a constant setpoint, choose **Time → Run until stopped**. The duration field becomes inactive and the plan shows **Until stopped**. This is an active measurement with the usual output review, compliance and shutdown checks. Stop requests output off. There is no separate manual output control.

**After Verify**, hover over a range field in **Ranges & timing** for the [identified model's nominal ranges](HARDWARE_DRY_RUN_GUIDE.md). The engine checks the entire program again on Start, including Adaptive extrema. A range that worked with a different instrument may be unavailable. Correct the setting or choose Auto. Stored traces and presets keep their original values.

**Review output** identifies the meter, source direction and programmed compliance. A smaller fixed measurement range can clamp output below the requested limit. The review shows this lower range limit. Switching to Auto or a wider range later can remove that clamp. Choose a programmed limit that protects the load independently of the range. The fixed current menu on either display uses the meter and active compliance. Lock requires a valid reported range, which is checked again when the request is applied.

Standard and Custom Time use a scheduled interval. Fast reads as quickly as the instrument and host allow. Fast and Custom are restricted to the simulator or an identified MODEL 2401. In measurement-only read mode, including Fast, the source column comes from the commanded setting. The serial driver checks the programmed protection limit and the instrument error queue before enabling output. A failed check blocks output. A matching limit cannot establish whether the instrument reached compliance during a reading.

Scheduled Time includes a sample at zero and the last whole interval within the duration. For example, 840 s at 35 ms gives 24,001 scheduled readings. If the interval exceeds the duration, the plan contains one sample. Output need not remain on until the end of the scheduling window. Instrument latency and pauses can shift actual readings.

## Monitor and stop

- During Start, **Pending** indicates that output status is unknown. Use **Stop** even before a run number appears. If Stop remains unconfirmed, check the instrument directly and press **Stop** again. A lost acknowledgement triggers automatic recovery. Start stays locked until the uncertain launch is resolved.
- The engine rechecks instrument identity and output before each physical Start. If verification fails, check the target in **Instrument setup** before proceeding.

- **Monitor** replaces the editor while acquiring. The top of Monitor keeps the total reading count and mean rate in view as you scroll. If you hide Monitor, the footer shows them. **Traces** starts collapsed during a run. Open it at any time to review the list. When acquisition ends, the list returns to its previous idle state. Use **View setup** to inspect locked fields and return to the monitor without interrupting the run. Stop remains in the footer alongside progress and active time.
- With automatic backup enabled, the disk row shows readings saved in complete Time batches, pending readings and time since the last sync. Pending is calculated from the engine count, which can briefly lead the graph. A delay or failure shows a warning even with Monitor hidden. A pause can increase the age of the last save without creating a backlog.
- In Time, up to 120 recent signed readings determine the mean, population standard deviation and peak-to-peak span. The last two require at least two readings. Zoom and Last N are independent.
- The chart shows up to 120 recent intervals. **Peak** is the largest gap shown. **Longest interval** and **Mean rate** cover the run so far. All use recorded timestamps and include pauses. A long gap alone cannot establish sample loss.
- Click the **Longest interval** value or use **Details → Longest interval** to inspect the first largest interval on a valid timeline. The Time plot opens, reveals the record if hidden and places A/B on the two original samples. This replaces any existing pair. The view stays on that interval as new readings arrive. Use **Fit** to resume following the chosen window. A **Pause** label requires a recorded pause between those readings. Time lines break across confirmed pauses. Other intervals keep their timestamps without guessing the cause.
- Before a run the meter distinguishes the draft setpoint from recorded data. **Source set** identifies commanded source values. **Source readback** identifies an instrument reading. **Reading ≥ limit** compares magnitudes with the programmed limit. The hardware trip state remains unknown without separate telemetry.
- **Open in separate window** beside **Enlarge** on the meter opens the front panel on a second display. Choose the same command to return to an existing panel. To open it automatically, enable **Open separate front panel on Start** in Settings. It follows the main window and can request Pause, Resume, Stop and supported current-range changes. Closing the panel leaves the run active. Both displays identify the last valid reading during repeated overflow or invalid results and report cumulative counts. The reading age is independent of the connection heartbeat. A pause holds the previous value. Slow scheduled measurements allow for the configured interval before showing a delayed reading. If its link goes stale, treat readings as historical and verify the instrument directly.
- **Pausing** means the worker has yet to acknowledge the request. **Paused** can hold bias. A pause accepted before enabling output keeps it off until resume. Check the output indication. Resume restarts scheduled timing without replaying missed intervals. Sample times include pauses. Finite Fast progress uses active acquisition time.
- **Stop** requests output off. Escape in the main view requests Stop during a run. With More, the range controls or a dialog open, Escape dismisses that surface first. A serial transaction in progress can delay cleanup. For immediate physical shutoff use the instrument's own controls.
- **Off · verified** records the last successful serial output-state check. **On** and **Off · command** represent command feedback. **Unknown** requires a check at the instrument. A previous check cannot guarantee the present physical state.
- When measuring current, click the range under the live reading. **Auto** and **Lock** send requests immediately. For a fixed range select the value and choose **Apply**. Editing the selection or dismissing it sends no command. The Stop button remains accessible. The current range is read-only for a completed trace. Click **Output** to review wiring and output status.
- The range label distinguishes initial configuration, a set range, a cached value, live telemetry and unknown range. Lock requires range telemetry. Fast avoids per-reading range queries. **Range Auto · value not reported** means autoranging is enabled and the active scale is unavailable.

The Windows main view and separate panel block page reloads, including F5 and Ctrl+R. The page context menu is suppressed, while text fields retain editing commands. Use **Stop** and close the main window normally for the shutdown and unsaved-data checks. The browser development preview cannot block the browser’s own navigation controls.

## Analyze recorded traces

Open **Analysis** while idle. Empty records and records awaiting recovery stay out of every view. The calculations cover every original reading, including data beyond the current plot window.

- **Time intervals** uses consecutive elapsed timestamps, including recorded pauses by default. The recorded pause count covers every positive-duration event. Several events can fall in one interval. Pauses outside the sampled span or on an unknown clock cannot be mapped to an interval. **Exclude pause intervals** omits whole intervals containing mapped pauses from the statistics and inspection list. The mean rate divides the included interval count by their combined duration. The original trace is unchanged. The median, 95th and 99th percentiles use linear interpolation between adjacent sorted interval lengths. Counts above 2× and 5× the median use strict thresholds with an allowance for floating-point roundoff in timestamp differences. Neither count establishes missing samples.
- **Intervals to inspect** lists the first longest interval, all intervals above twice the median and all intervals with recorded pauses, longest first. After exclusion, the longest interval and thresholds use only the remaining intervals. **Locate** selects and reveals the trace and sets A/B to the original pair on the Time plot. Use **Fit** to resume the usual plot window. A timeline requires at least two finite, nonnegative, strictly increasing timestamps.
- **Batch summary** starts with all eligible traces checked, including hidden ones. **Shown** selects traces whose visibility switches are on, across source modes. Check individual rows to change the export scope without changing the plot. Each row reports the signed measured current or voltage, with population standard deviation and equal weight for each reading.
- Choose **Summary CSV** for one row per checked trace, including readings count, signal statistics in A or V, time statistics in seconds and samples per second, state and warnings. The CSV always uses the complete timeline, with separate `Pause_events` and `Pause_intervals` counts. Blank timing values indicate unavailable results. Formula-like text receives a leading apostrophe for spreadsheet use. A summary leaves all pending backup warnings in place. Choose **Readings CSV** to save the complete measurements in a single HappyMeasure data file.
- For an I–V comparison, open **Analysis → Sweep pairs**. In the **Sweep trace** list, select a trace with at least three readings and a reversal. Forward follows the first sweep direction, including descending starts. ΔI or ΔV is Reverse minus Forward at the same source, allowing only machine roundoff. Unmatched readings remain visible. A turning sample belongs to the leg that reached it and is never used twice. Repeated cycles must share their starting and turning levels. A partial last cycle can be compared. Plateaus and ambiguous legs have no automatic pairing.
- **Copy all** and **Sweep CSV** cover every page, including unmatched rows. The SI columns give both recorded source values and one-based sample numbers. Blank cells indicate missing counterparts or an out-of-range difference. Check Status for the reason. The comparison export is limited to 16 MiB and leaves backup warnings in place. Return to **Batch summary**, check the desired traces and choose **Readings CSV** for the original records.

## Plot and compare

The legend below the plots identifies the traces on the current axes. Choose **Expand legend** at its left edge to see full names, reference pins and point counts. Select a row while idle to inspect that trace. A hidden selection can still own the meter and **Export**. Check the export number and crossed eye when the selected trace is hidden. Blue shading identifies the source preview.

Choose **Focus** to hide the editor or monitor and the trace table temporarily. The meter, output state and run controls stay visible. **Exit focus** brings the panels back with the current zoom, cursors and draft. For an idle session, **Ctrl+F** returns to the table and opens trace search. Starting or importing a run also exits focus. During acquisition, Escape still requests Stop, including when the legend is expanded.

Select any combination of Linear, Log, V/I, dV/dI and Time. Drag to pan and double-click to fit. Use the wheel to zoom. If the plots exceed the available height, scroll through them and use **Shift + wheel** to zoom. Each plot keeps at least 200 CSS pixels of height. **Save plot** offers PNG, SVG and PDF. All three include the measured views at their current scale, even those outside the scrolling viewport. They omit the preview, cursors and controls. Long legend labels wrap to three lines with an ellipsis if necessary. The expanded legend shows the full name. SVG and PDF use vector paths for the chart. If the vector drawing exceeds 180,000 drawing operations or 8 MiB, reduce the number of views or traces, or save a PNG. Use CSV for original samples. An exported chart retains the display window and pixel reduction.

- Open **Axes** in a plot to set its X and Y minimum and maximum. A bare number uses the unit shown beside the field. For example, on a millivolt axis both `500` and `0.5 V` mean 500 mV. A logarithmic Y axis accepts positive magnitudes such as `1 nA`. **Fit** returns to automatic bounds.
- With two compatible curves, or a single return sweep on Linear, turn off A/B and choose **Shared X**. Click a trace to hold its reading and use the arrows to step through samples in acquisition order. The initial comparison looks near the centre for a common sample. Each row has its own sample number. **No sample** indicates an unmatched X. **Repeated X** means that the value is ambiguous. **Undefined** marks an invalid ordinate such as zero on Log. These rows have no inferred value.
- In Linear, **Both** separates the two monotone legs of a single reversal. Forward follows the first direction even on descending sweeps. The turning point belongs to Forward only. Each trace’s Δ is Reverse minus Forward at the same recorded source value. The comparison never interpolates. Select **Forward** or **Reverse** for a single leg. With two unambiguous matching traces the between-trace Δ uses the higher trace number minus the lower. The cursor leaves plateaus and repeated cycles unclassified. **Copy sweep readings** copies the displayed comparison in tab-separated SI units. For a full trace or repeated cycles, open **Analysis → Sweep pairs**.
- Use **A/B → Stats** on a Time trace for [interval statistics and photocurrent](INTERVAL_STATISTICS.md). Assign separate dark and light regions to measure the difference in mean current. When idle, choose **Compare traces** in Stats to compare the same elapsed window across Time records. Inspect actual endpoints under **Timing**, then use **Interval CSV** for checked rows.
- Overlapping lines can alternate colors along shared segments. This is a visual aid. For a precise comparison, hover over a legend entry or row to highlight its curve. While idle, click a curve or legend entry to select its row. Switching traces clears the previous A/B pair. The legend marks the pinned reference.
- Pin a reference for the **vs** column or choose **Compare** and select two records. The difference count covers the initial active program and model. Device labels, identifiers, readings and live adjustments are outside that count. Compare Adaptive logic as text. Review partial metadata and check Details for events during acquisition.
- Enable **A/B** and click two samples on the same trace. Each button shows the original one-based sample number, signed voltage and signed current, even on a reduced or logarithmic plot. Hover over the button for time and resistance. Click **A** or **B** to reposition that cursor, or focus the button and use **Left** and **Right** to step through samples in acquisition order. This also separates points at identical coordinates. A click on a different trace starts a new pair.
- Deltas use B minus A. Δ(V/I) is the difference of the two ratios, (V/I)B − (V/I)A. The secant ΔV/ΔI and the local dV/dI curve are separate quantities. Missing time or undefined resistance produces a dash. Zoom holds the displayed region while new samples arrive. Use **Resume auto-fit** or double-click to follow the data again. Cursor overlays stay out of Save plot.
- The chart compares visible traces of one source mode at a time. Select a visible trace to change mode. Hover to snap to a recorded sample. The first readout row identifies its trace. Views with the same horizontal axis follow the exact sample through a reversal. If that sample has no defined value in another view, its marker is omitted there. The transient hover comparison requires matching source values on monotone sweeps. With two such Linear traces, Δ uses the higher trace number minus the lower one. Selecting another row leaves the sign unchanged.
- Log uses the magnitude of the measured value. Zero and undefined divisions break the curve. Differential resistance uses local current spacing and breaks at duplicate or reversing source or current coordinates. The outer endpoints use one-sided slopes. Auto-fit gives nearly constant values a minimum display span so rounding noise does not fill the plot. Manual zoom and exported values are unchanged.
- If any overlaid trace lacks usable timing, Time uses the original one-based point index for every curve. Negative, missing, repeated or reversing sample times invalidate the rate. The whole trace is checked, including samples outside Last N. The footer identifies a visible trace. The average includes pauses.
- On dense Time traces, **Min/max per pixel** indicates a reduced view. Each horizontal pixel column retains the first, last, lowest and highest samples in acquisition order. Light lines connect them. Zoom in to resolve individual samples or step through the original readings with A/B. The saved plot uses the same display rules. CSV retains the full samples.
- Choose **All points** or the last N points below the Time plot. **Plot options** shares that setting and controls display refresh. The displayed count covers the whole trace. Windowing, zoom, transforms, visibility and pixel reduction affect presentation only. The engine retains all accepted readings.

## Keep and recover data

While idle, choose **Find trace** or press **Ctrl+F** outside a form field or dialog. Enter an exact trace number such as `#02`, or search by name, device or comment. Use Up and Down to navigate, Enter to select or Esc to cancel. Selecting a result expands the list without closing the next program preview. Searches never filter the history table, **Export visible** or **Export all**.

Focus a trace name and select with Up, Down, Home or End. The eye controls visibility independently of selection. **Hidden** means the eye is off. **Other axis** means the eye is on and the trace uses a different source mode. Select it to switch axes. **Export #02** saves trace 02 even when hidden. **Traces** collapses the list and keeps its toolbar.

Use **View data** to inspect samples and the row menu to reuse settings, rename the legend or create an extra backup. The Step source column shows recorded endpoints. Hover for the requested bounds. Open **Details** for recorded timing, pause and range events, errors and warnings. A stopped or failed trace can contain fewer points than planned. Older files show **Unknown** for unavailable settings and outcomes. Compare and Details use recorded values for historical traces. The profile defaults for a new run may differ. Verify a migrated program’s mode, stop condition, trigger and filter settings before applying it.

Read storage separately from the measurement outcome. **Recording** and **In memory** carry no promise of a saved copy. **Backed up** and **Exported** track successful writes. Canceling a file dialog leaves the status unchanged. **Imported** and **Restored** identify the input. **Save needed** and **Incomplete** take priority over other storage labels. Recover an incomplete transfer before reusing or exporting it.

**Export selected** saves the current trace even if hidden. The arrow shows counts for **Export visible** (eye enabled) and **Export all** (whole list). CSV keeps the recorded device name. At least one included trace must have readings. Import CSV and Restore add records without changing the connection. Incomplete or inconsistent settings prevent copying a program to the next run. You can still inspect or export its readings. When an existing record matches, choose **Skip duplicates**, **Keep copies** or **Cancel**.

Automatic backup defaults to on. Stopped and failed runs with readings attempt a backup even when normal autosave is off. Time also writes batches during acquisition when automatic backup is on. **Restore** lists finished CSVs and interrupted Time files in `%LOCALAPPDATA%/HappyMeasure/backups` or the `backups` subdirectory of `HAPPYMEASURE_DATA_DIR`. After unexpected termination, check physical output and choose **Review backups**. The first review filters for **Interrupted**. Dismissing the notice leaves the original files available through **Restore**. Preview an interrupted file to see its verified point count. Its trace carries an error outcome even when recovery succeeds. Save important traces explicitly. Pending readings and any data beyond a damaged batch can be lost. See [Time recovery](ERROR_RECOVERY.md#interrupted-time-measurements).

Open **Restore** while idle. Search by device or filename and filter by the saved date. The date comes from the CSV export time where available, otherwise from the file modification time. Missing or unusually long headers may leave summary fields unknown. Select a row to validate the file and preview its first nonempty trace. Files larger than 512 KiB require a separate preview request. A reduced preview shows at most 600 points. Preview leaves the trace list unchanged.

Check up to 24 files to restore together. Changing the search, date or refreshing clears the selection. The engine reads the full files again. A missing or unreadable file blocks the batch before registration. Remove the affected file from the selection and retry. Review duplicates both within the batch and against open traces.

### Experiment workspaces

While idle, choose **Restore → Workspace → Save workspace…**. One `.hmwork` file holds every trace, including hidden and partial runs, full-precision samples, recorded timestamps, settings, warnings and events. It remembers names, colors, visibility, selection, comparison reference, plot views, point markers and the Time window. It includes the current next-run draft when the preview is ready. Temporary zoom and cursor positions are excluded.

Choose **Open workspace…** to review the saved session. **Add to session** checks the complete file before adding independent copies. Existing traces stay in memory and are hidden on the plot unless you clear **Hide earlier traces**. Opening twice creates two sets of copies. Original records keep their own CSV and backup status. Restored traces receive new numbers in their original relative order, so the two-trace Shared X subtraction keeps its direction.

Your draft stays unchanged unless you select **Replace the current draft with the saved program**. This option checks the program with the current instrument profile before replacing edits. If validation fails, clear that option to open just the records and display settings. Review source and compliance before starting. Opening a file never connects a meter, changes wiring or starts output.

Files can contain device names, comments and recorded instrument settings. Review those details before sharing. A workspace holds at most 128 traces, 5,000,000 readings and 512 MiB, with up to 2 MiB of layout and 16 MiB of combined trace metadata. Use CSV for larger sessions. Keep using the recovery controls for outstanding CSV or backup warnings.

### Connection and save recovery

After an interrupted link, check the output at the instrument immediately. A stopped record can take several polls to finish loading. If a trace remains incomplete, use **Retry stop and recover readings** before reconnecting. If only a backup remains, use Restore and **Keep copies**.

With automatic backup off, a completed nonempty trace blocks close until saved or explicitly waived. **Back up now** saves a recovery copy. **Discard…** requires confirmation for each trace and is unavailable for a failed backup. A cancelled Save As leaves the trace pending.

If the main window switches to the display error page, the application requests Stop for the outstanding launch. Check physical output immediately. **Stop and check recovery** retries an unconfirmed request. Use **Retry backup** or **Save CSV as…** for outstanding readings. A failure confined to the separate front panel leaves the main window in control.

If close is blocked, open **Recovery** from the warning banner. Confirm output off at the instrument before choosing **Record manual check**. Use **Retry backup** or **Save CSV as…** for each pending trace. Retry close once all issues are resolved. An interrupted engine link can prevent further saves.

## Connection and tools

**Detect COM** only lists ports. A serial connection requires an explicit port and baud rate, a supported instrument identity and an off-state response. Configure LF or CRLF response termination. A missing terminator, unexpected field count or timed-out query interrupts acquisition and requires reconnection. See [Error recovery](ERROR_RECOVERY.md).

To run diagnostics, disconnect the active session, verify physical output off and remove the DUT. In **Instrument setup**, select the serial port and baud rate and expand **Hardware diagnostics**. Confirm **DUT disconnected** before choosing **Run diagnostics**. The test checks communication, identity, output off, the beeper and reconnection. There is no source-enable command or measurement in this check. The full report shown locally can contain the instrument identity. **Save summary** writes a separate JSON report with version, time, recognized model, baud rate and check outcomes. It omits raw replies, serial number, port name and error details. A successful communication check cannot establish measurement accuracy or overnight stability.

In **Presets**, search by name, program, device or comment. Select a program to see the validated point count where finite, review settings against the current draft and choose **All settings** for the complete comparison. **Load preset** applies the program, Device and Comment to the draft while keeping the instrument and wiring. Check the planned limits before starting. The pencil, copy and trash controls rename, duplicate and delete a preset. Deletion requires confirmation and leaves measurements intact.

Unreadable preset entries are skipped. Valid entries remain available. On the first successful edit or migration, the original text is retained under a separate local storage key starting with `hm:presets:recovery:`. If storage cannot retain the original, the edit is cancelled.

In **Settings → Import → Import classic settings or presets…**, select a classic JSON file. The engine converts and validates supported programs. Review the results before choosing **Add to presets**. The current draft and connection stay unchanged. Name collisions receive a numeric suffix. **Also apply classic preferences** is optional. Review its backup, log, front-panel and display choices before applying them. React stores its preferences, presets and log separately from the classic files.

## Settings and events

**Settings** groups theme and text under **Appearance**, startup and the separate panel under **General**, and Time window and display refresh under **Plot**. Use **Data & recovery** for automatic backups and local log history, **Updates** for the daily check and **Import** for Classic JSON. Instrument verification stays in **Instrument setup**.

In **Log**, search or filter by category, trace and severity. Expand an event to see the local date, message and any suggested recovery steps. **Copy event** copies a single entry. **Save log** writes all retained events even when filters hide rows. New timestamps in the text file use UTC. Earlier plain-text entries appear under **Legacy** and keep their original text without an inferred severity. **Clear** requires confirmation and includes hidden events. Events arriving after the confirmation opens stay in the list.

The window holds the latest 200 events. Disabling local history clears the saved copy and leaves the current window's events visible. Logs may contain device labels and error details. Review them before sharing. Save readings as CSV separately.

## Project links

In **About**, **User guide** opens the latest desktop guide on main. **GitHub repository** opens the [HappyMeasure source](https://github.com/Xiaolong-6/HappyMeasure). **Web tools** opens [IV Fitter](https://xiaolong-6.github.io/HM-IV-Fitter/) or [Map Reconstruction](https://xiaolong-6.github.io/HM-Map-Reconstruction/) in your default browser. HappyMeasure passes no trace, device information or file path to these sites. Export a CSV and open it in the chosen tool separately.

## Check for updates

**About** shows **Running**, **Last feed version** and **Last check**. If the last attempt failed or the feed was unavailable, check the time of the last successful response before comparing versions. Choose **Check for updates** to retry or **Open GitHub Releases** to inspect the publication. Cached history is informational. Only a fresh response can offer an installation.

By default, the main desktop checks the official GitHub Releases feed once per 24 hours while idle. The request sends no measurement, serial number, device name or port. Disable **Check GitHub for updates daily when idle** in **Settings → Updates** for offline work. **About → Check for updates** still works on demand. A missing feed means that no update is currently offered. Network failures during an automatic check stay quiet.

An **Update** button appears in the header when a newer build is available. Choose **Later** to defer. In an installed build with the trusted public key, choose **Review update**, save any draft edits as a preset, then select **Install and restart**. Finish the measurement, resolve output warnings and save any outstanding data first. The app checks again before shutdown. A changed release, download error or failed signature leaves the installed version intact.

Portable copies and installations built without a release key open the fixed GitHub Releases page for manual download. Never replace a running installation. Install the complete desktop and engine together. The Vite browser preview and the separate panel do not run update checks.

## Process and data ownership

React owns the editor, views and local preferences. TypeScript converts editable quantities to SI. Tauri owns a single Python child and serialized pipe transport. Production has no local web server. The child owns the validated immutable configuration, meter, worker, full-resolution results, CSV and recovery.

The wire format is one UTF-8 JSON object per line. Each request carries a string `id` and an `op`. The reply repeats `id` with `ok` and either `data` or `error`. Reserve stdout for these frames. Tauri provides `engine` to the main window, `open_panel` for the separate window and `save_file` for explicit exports. The first-connection guide uses native `open_device_manager` and `open_project_link` commands. Neither opens a serial port. Native close owns shutdown.

| Engine operations | Responsibility |
| --- | --- |
| `hello`, `ports`, `connect`, `disconnect` | List targets and manage the connection. `hello` and `ports` include port names and optional `portDescriptions` for display |
| `preview`, `start`, `abort_start` | Validate a draft against the Python model and start or cancel a launch by ID |
| `poll` | Read a bounded slice by run ID and zero-based offset |
| `pause`, `resume`, `stop`, `range` | Request worker actions |
| `instrument_columns` | Preview a header and first row from an instrument CSV prefix without registering a trace |
| `import_begin`, `import_block`, `import_finish`, `import_abort` | Stage a CSV or workspace in a private temporary directory. Reject an incorrect token, byte count or offset |
| `sample_page` | Retrieve an idle imported or restored record as up to 32,768 little-endian binary64 triples encoded in Base64 |
| `backup_summaries`, `backup_preview` | Read up to 24 backup summaries or validate and project one backup while idle. Neither operation creates traces. |
| `import`, `restore`, `resolve_import`, `remove` | Review duplicates and manage the trace registry. Restore accepts one `name` or up to 24 distinct `names` returned by `backups`. |
| `export`, `export_stream`, `export_saved`, `backup`, `backups` | Encode data, confirm successful saves and manage recovery files |
| `recovery_state`, `discard_unsaved`, `verified_by_operator` | Inspect pending recovery and acknowledge a physical check |
| `migrate`, `diagnostic` | Validate classic settings or run disconnected diagnostics |
| `updates` | Legacy release status for protocol clients. React uses the native Rust `check_update` command for its signed update feed. |
| `update_ready` | Read-only check for an active worker, output uncertainty, pending import or unsaved data before an installer handoff |
| `shutdown` | Stop the worker, check cleanup and report unresolved recovery |

The WebView sends a HappyMeasure CSV of up to 768 KiB directly. Larger CSVs, all mapped instrument CSVs and all workspaces use blocks of up to 768 KiB and need temporary space for the input file. A partially transferred trace stays out of the list until all rows pass length, order and finiteness checks. Large imports and backups keep their full stored records independently of the visible plot window.

Native `export_stream` is available only through Save As. It sends zero or more frames containing the same request ID, a UTF-8 byte offset and a CSV or workspace chunk. The terminal reply contains either the total byte count or an error. Cancellation or an incomplete stream never counts as a saved file. The legacy single-reply export remains available for test clients.

The workspace stream starts with a versioned layout record. Each trace uses checked measurement metadata followed by bounded pages of binary64 triples and original timestamps. A SHA-256 footer covers the exact preceding bytes. During import the engine checks the layout against the preview, page sizes, finite samples, counts, metadata and digest before registration. A checksum detects accidental corruption and provides no sender authentication.

Run IDs are opaque and include an engine instance ID. A replacement engine rejects old handles. A failed installer launch after engine shutdown clears the old traces and connection from the window. Reopen saved records and reconnect manually. A failed download with the original engine still present preserves the traces. Repeating an ID in a single export is rejected.

Live polls carry `readings` with `overflow`, `invalid`, `consecutiveSkipped` and `lastValidAgeS`. Skipped attempts count toward the schedule, separately from the count of valid saved points. A terminal poll may report `backupPending` while a final CSV is still being written. Use `recovery_state` to check the write.

A poll returns up to 2,048 `[source, measured, elapsed]` triples in acquisition order, offset, count, planned total and state. Accept only contiguous slices and drain through the terminal count. Replaying a poll does not consume readings. The optional `pausedGaps` array lists the absolute zero-based right sample indices of intervals containing recorded pauses on that page. A boundary between pages belongs to the later page. Complete pause history arrives with the last slice. Polling continues during pause and when the plot is hidden. The worker never writes to the UI pipe in a sample callback. The timing simulator exercises this path with the plot visible, hidden and temporarily stalled.

The engine checks for a missing desktop heartbeat after about ten seconds. A timeout or EOF triggers cooperative cleanup. This is separate from the panel's link to the main view. Neither timeout can guarantee physical shutoff by a deadline.

## Test and reproduce

Use a supported Python environment with this project installed, Node 22.13 or later and npm. From desktop run the commands below. Set PYTHON to the active interpreter if needed. The test starts its own loopback Vite server and drives the real Python module through a development-only bridge. The packaged application only uses Tauri. See [Windows build](WINDOWS_PORTABLE_BUILD.md) for the native build.

```sh
npm ci
npm run build
node --experimental-strip-types --test "tests/*.test.mjs"
npx playwright-core install chromium
npm test
```

The supported test target is the TIME Fast timing (simulated serial) model. Compare 90 seconds of visible and hidden plotting with Last N at 5,000. Force a two-second UI stall during a separate ten-second run. Check strictly increasing times, finite readings, exported rows at CSV precision and counts across the engine and UI. Report median, P99, maximum and counts over 25, 50 and 100 ms separately from missing rows. Exercise pause, resume, stop, restart and close. Fast is best effort. A large time gap alone cannot establish CSV loss.

Run `node tests/desktop.mjs --workflows` to isolate the workflow checks or `node tests/desktop.mjs` for the acquisition checks. The [validation guide](VALIDATION_STATUS.md#what-the-tests-cover) describes lost replies, recovery, exports and interaction coverage.

`desktop/test-results/screenshots/` contains Chromium simulator captures and `timing.json`. The [Windows build](WINDOWS_PORTABLE_BUILD.md) packages this evidence under `docs/screenshots/` and exercises the native WebView separately. Its million-row timing record, `native-scale.json`, excludes data generation, verification, export and file selection. See [engine endurance checks](ENGINE_ENDURANCE.md) for repeat runs, large imports and longer simulated acquisitions.

## Migration and limits

Use the [migration guide](SETTINGS_COMPATIBILITY.md) for previous settings, presets and saved CSV traces. Both Windows packages include the same desktop and engine. The desktop always requests output off after acquisition. For Step and scheduled Time, the preview checks for plans over one million readings before allocation. Adaptive has its own parser limits. Fast and continuous runs have no preset point cap, so memory use grows with full trace length. Qualify hardware, performance, backup and startup on the intended PC before deployment.
