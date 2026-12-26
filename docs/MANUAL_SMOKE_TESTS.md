# Manual smoke tests

Use a disposable Windows profile and synthetic data. Follow the [release checklist](RELEASE_CHECKLIST.md) for automated gates. Use the simulator except for the separate hardware protocol.

## Layout and keyboard

1. Test both themes at normal and large Windows scaling. Start wide at 1360 × 820 and narrow to 800 × 600. Keep the connection, both signed values and units, and Stop reachable. Check scroll access to setup, settings and log actions at low height.
2. Open **More** only when commands overflow. Check that each command appears once. Use arrows, Escape and an outside click, then widen again. Test keyboard focus in dialogs and partially edited fields across a resize. In the running React main view, Escape can request Stop once overlays have closed.
3. Edit Step and compliance beside a recorded trace and check draft changes. Resize the plot and retain edits and selection. Check both axes and the cursor across Linear and Log at a shared sample. Verify that table columns leave the plot unchanged.
4. Switch Time profiles. In Custom, associate each checkbox with its label and confirm disabled controls such as filter count look inactive. Check the history field in dark mode, range provenance and Details for the displayed result.
5. During a long simulated Time run, check for flicker or unstable axes, test a short rolling window, then review the whole trace and count exported rows. Pause and resume, locate the longest interval and confirm the two original sample numbers, the break in the Time curve and continued polling. Stop, open Details, repeat the check and return to Fit. Verify that both Pause/Resume and Stop remain accessible.
6. At 800 × 600 choose 125% text, expand **More** and inspect Step before scrolling. Device, Comment, compliance and all three sweep inputs should be fully visible. Switch to a long Adaptive program and scroll through it.
7. Plot two nearly coincident sweeps with long names. Open the full legend, check names and counts, then pin two samples and zoom. Enter and leave **Focus**. Confirm that the editor, previous table state, A/B readings and zoom survive. Try Ctrl+F from Focus while idle. Save PNG, SVG and PDF with Next program open. Verify the measured panels and legend only. Compare unequal steps with Shared X. Check a matching point, an unmatched point and a reverse branch. Set a manual axis limit with SI units, reject a negative log minimum and return to Fit.
8. During a simulated Time run enter **Focus** and expand the legend. Check the output state and Stop, then press Escape. Verify the run stops, data drain completes and the output indication updates.

## Analysis with simulated records

1. Record a voltage sweep with a return leg. While idle, choose **Analysis → Sweep pairs** and select that trace. Check that the turning point appears once and ΔI equals Reverse minus Forward at matching source values. Compare **Sweep CSV** sample numbers with the original readings.
2. Record two Time traces with the same source mode and pause one between samples. Under **Analysis → Time intervals**, use **Locate** on the pause interval. Check both sample numbers against **Readings CSV** from **Batch summary**. Exclude pause intervals and confirm the original readings remain unchanged.
3. On the other Time trace choose **A/B → Stats → Compare traces**. Check **Timing** against the first and last actual samples inside the window. Verify **Interval CSV** has one row per checked trace, including any flagged rows explicitly selected.

## Review menu pages

1. At 800 × 600 and 125% text, open each command, including those under **More**, in both themes. Check that long labels can be inspected, every action remains reachable and Esc closes the page. During acquisition open Log and About and verify Stop stays reachable.
2. Save Step presets from −200 mV to 650 mV with 50, 25 and 10 mV increments. Verify 18, 35 and 86 points and the step comparison. Try duplicate, rename and cancelled deletion. Loading a preset must preserve instrument routing.
3. Preview a backup and check that the trace count stays fixed. Test a large file, a partial trace, an older header and an unreadable file. Verify the entire selection is rejected on failure. Retry with good files and choose how to handle duplicates.
4. Find an event by device and trace, check the expanded message, save while filtered and inspect the complete file. Cancel clearing before testing confirmation in a disposable session.

## First connection on Windows

1. Start with a clean profile and no instrument. Open **First-time setup** with Enter on the serial tab. Check both themes at 800 × 600 and wide. The guide and all five shortcuts should be reachable above the action row. Switch to Simulator and confirm the guide is hidden.
2. Return to **Serial instrument**, reopen **First-time setup** and select **Open Device Manager**. Check each driver shortcut against the [manufacturer list](REACT_DESKTOP.md#first-serial-connection). Confirm the main window stays in the app and no driver is installed. Close the external windows without downloading anything.
3. With the meter still disconnected, attach a USB-to-RS-232 adapter. Select **Detect COM** and compare the number and available description with Device Manager. Select it, unplug the adapter and refresh. Check the reconnect hint and disabled verification. Reconnect, choose **Detect COM** again and verify the current port number before selecting it. Do not select **Verify & continue** until following the [hardware procedure](HARDWARE_VALIDATION_PROTOCOL.md).

## React installed and portable

1. Launch the installed copy from Start or extract the entire portable ZIP and open `HappyMeasure.exe`. In **Instrument setup** select **Use simulator**. Check **Verify automatically on startup** is initially off for serial targets.
2. Run a Step sweep. Verify **Device** above **Comment**, the separate-window command beside Enlarge and terminals and sensing in Instrument setup. Inspect a disabled action and the NPLC hint by pointer or keyboard. Open About and check the fixed project destinations.
3. Select a recorded trace and edit the next program. Open **Next run vs Trace**, switch plots and check recorded data remain unchanged. Hide one trace and compare selected, visible and all CSV exports. Cancel Save As and check the save status stays unchanged, then save and reimport the file.
4. Choose **Time → Run until stopped** in the simulator. Confirm Duration is disabled and the plan reads **Until stopped**. Start the run. Open the separate meter. Check that F5, Ctrl+R and context-menu actions cannot reload either window. Confirm that dismissing a staged range sends no change. Close the separate meter and verify acquisition continues. Stop and start again.
5. Close the native main window during simulated acquisition. Verify recovery and clean exit with the engine stopped. With automatic backup off, finish a second trace and cancel the close review. Save it, then close. Use the [recovery guide](ERROR_RECOVERY.md) for blocked writes or unresolved shutdown alerts.

### Windows display scale

For each of 100%, 125% and 150%, select that scale in Windows on the launch display, close the app and run the matching check against the extracted build. For example, at 125% use `./desktop/test-native-scale.ps1 -App ./dist/HappyMeasure/HappyMeasure.exe -Percent 125` in PowerShell from the matching checkout. The command starts the isolated simulator probe. It does not change Windows settings or use an instrument. It verifies control bounds, canvas density, physical client dimensions, native scale and WebView scale. A successful probe also completes import, export, the separate panel and recovery. Retain the three versioned reports under `desktop/test-results/native-dpi/` for review. A failed or mismatched scale needs a new check.

Also inspect the native UI on each display. Check More, the connection and output indicators, the readings, Stop and keyboard focus at minimum and maximized sizes. Drag the running simulator between monitors, reopen the meter, review hints and verify both themes. Browser device factors cover layout only.

### Interrupted Time runs

Run `npm run visual` from the desktop folder. It uses a dedicated synthetic process, verifies two synced batches and terminates that process. Confirm that Review backups lists the interrupted measurement, that its preview shows a point count and that restoring leaves Start idle. Check pending and saved counts on a new simulated run. Inspect warning behavior and reachability of Stop in Focus. Never terminate a hardware session to test recovery.

### Update checks

- **Installed React.** From a trusted previous build, choose **About → Check for updates**. Test deferral and explicit acceptance of a signed candidate. Confirm a busy or unresolved session prevents installation. Verify the restarted version, preferences and a sample backup with the [installer procedure](WINDOWS_INSTALLER.md). Check offline handling and failed verification separately.
- **Portable React.** Verify that an offered update opens the release page for a manual download. No in-place installation should occur.

## Program and file compatibility

1. With a valid Step preview, type a device name ending in digits, use **+1** and type a Comment. Check that the canvas and **Ready** remain visible and Start stays enabled. Start, export and verify that the CSV includes the final device name and comment.
2. Enter an invalid unit for compliance. Check that a label edit cannot enable Start. Correct the program and check that the preview updates. Change source direction and verify the compliance unit changes.
3. In Adaptive, paste rows, check the forward and return counts and inspect the source preview. Save and reload a preset. Verify the timing and trigger settings and the current connection's wiring.
4. Import copies of earlier JSON and CSV files using the [migration guide](SETTINGS_COMPATIBILITY.md). Include valid and unsupported programs in one file. Check the skipped names and reasons, then replace the selection with an invalid file and verify that **Add to presets** is disabled. Confirm existing presets survive a name collision, the current draft and instrument remain unchanged and the input files are untouched. Check that a stopped trace remains partial and that a missing outcome stays unknown.

## Project hub

At desktop and mobile widths, open the deployed HappyMeasure Pages hub. Verify that cards fit and that the release, Map Reconstruction and IV Fitter links resolve to the intended destinations.

## Real hardware

After the software gates, follow the [no-DUT guide](HARDWARE_DRY_RUN_GUIDE.md), [preflight](HARDWARE_PREFLIGHT.md) and [staged hardware protocol](HARDWARE_VALIDATION_PROTOCOL.md). Stop after a failed check and verify physical output off at the meter.
