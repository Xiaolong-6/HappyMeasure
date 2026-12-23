# HappyMeasure React desktop preview

## Start on Windows

Extract the entire portable ZIP. Keep HappyMeasure.exe, HappyMeasure.Engine.exe and _internal together. Start HappyMeasure.exe. The desktop needs Microsoft Edge WebView2 Runtime. It opens on a simulated resistor. This branch is for simulator evaluation pending physical hardware qualification.

## Instrument interaction

Check the target and output indicator at the left of the command bar. Plot, Setup, Presets, Front panel, Restore, Log, Settings and About appear in order at the right. Their measured widths determine which trailing commands move into More. More opens a second command row that leaves the instrument strip readable. Choose Plot for the full width or Setup to edit beside the chart.

The instrument strip displays the selected trace, source, measurement and compliance. Values remain marked Last after completion. Enlarge the digits or inspect the recorded settings at the right. The footer describes what Start will execute. Editing a draft or selecting a row cannot cause an output change. Numbers accept base units and explicit quantities such as 0.1, 100 mV and 5 µA. The selected source determines the base unit. Inspect the preview and verify the direction and limit before starting. Adaptive accepts segment rows, base-unit text or the existing restricted logic language.

Choose a simulator model or explicitly connect a supported serial instrument in Hardware. Detect enumerates ports only. A physical measurement requires a second review. Pause holds the source. Stop requests output off. Escape in the main view also requests Stop. Close a dialog first if it has focus, or use its Stop control. Output state is command feedback. Always verify at the instrument.

Select plot transforms independently. Scroll to zoom, drag to pan and double-click to fit. Compare monotone sweeps with the shared cursor. Use the eye to hide a trace, the row menu to reuse its settings or change its legend, and View data for individual samples. CSV retains the original device name. Layout, visibility, transforms, Last N and display reduction never change saved readings. Import and Restore create traces and preserve the current instrument. The time window and display refresh are adjustable in Plot options.

## Process and data ownership

React owns draft state, navigation, presentation, view transforms and local preferences. TypeScript converts editable units to SI. Tauri owns one fixed Python child and serialized, framed pipe transport. Production has no local web server and accepts no executable path from JavaScript. Python owns the validated immutable SweepConfig, driver, worker, full-resolution results, CSV encoding and recovery. No Tk main loop participates. The existing measurement service, driver, runner and output cleanup remain in charge of the measurement.

Requests and replies are UTF-8 single-line JSON on standard streams. Each request has a string id and op. Each response repeats id and has either ok true with data, or ok false with error. The desktop invokes engine with request, and save_file with name and bytes for an explicit export. Diagnostics must never share stdout.

| Command | Ownership |
| --- | --- |
| hello, ports, connect, disconnect | Enumerate targets and establish one connection |
| preview, start | Validate a draft against the Python model, create an immutable run |
| poll | Read up to 2,048 triples at runId and a zero-based offset |
| pause, resume, stop, range | Request control at the runner boundary |
| export, import, backup, backups, restore, remove | Read and update the engine trace registry |
| shutdown | Native close path, stop and wait for instrument cleanup |

A poll returns [source, measured, elapsed] triples in acquisition order, offset, count, total and state. Only advance after accepting a contiguous slice. A terminal state may arrive before the display catches up. Drain through the final count. The worker never writes to the UI pipe in the sample callback. Polling continues during pause and when the plot is hidden. Replaying a poll is idempotent. The implementation uses the buffer and simulated serial timing work in [the reference branch](https://github.com/Xiaolong-6/HappyMeasure/tree/codex/time-fast-simulator-handoff). Its Tk presentation layer is independent of this implementation.

After a lost heartbeat of about ten seconds, or on EOF, the engine requests cooperative Stop and attempts cleanup and backup. A blocked serial read can extend the time to cleanup. No software deadline guarantees physical output state. Recovery files normally live in `%LOCALAPPDATA%/HappyMeasure/backups`. The engine honors `HAPPYMEASURE_DATA_DIR` for alternate storage. Recovery writes occur after the run. A power cut, killed engine, failed disk or out-of-memory condition can prevent a recovery file.

## Test and reproduce

Use a supported Python environment with this project installed, Node 22.13 or later and npm. From desktop run the commands below. Set PYTHON to the active interpreter if needed. The test starts its own loopback Vite server and drives the real Python module through a development-only bridge. The packaged application only uses Tauri. See [Windows build](WINDOWS_PORTABLE_BUILD.md) for the native build.

```sh
npm ci
npm run build
node --experimental-strip-types --test tests/plot.test.mjs
npx playwright-core install chromium
npm test
```

The supported test target is the TIME Fast timing (simulated serial) model. Compare 90 seconds of visible and hidden plotting with Last N at 5,000. Force a two-second UI stall during a separate ten-second run. Check strictly increasing times, finite readings, exported rows at CSV precision and counts across the engine and UI. Report median, P99, maximum and counts over 25, 50 and 100 ms separately from missing rows. Exercise pause, resume, stop, restart and close. Fast is best effort. A large time gap alone cannot establish CSV loss.

The short workflow pass also checks invalid SI input, a known 21-point plan, reimport, recovery, preset recall, current-source mode, custom timing and command layout at seven window widths. Run it in isolation with `node tests/desktop.mjs --workflows`.

Screenshots and timing.json under desktop/test-results/screenshots are included in docs/screenshots inside the Windows candidate. These are React in Chromium with the Python simulator. The frozen engine handshake and native startup smoke are separate checks. In addition, the packaged --ui-self-test must mount the actual WebView, receive a simulator connection and a valid plan, lay out the chart, then exit cleanly within one minute. They do not establish native UI or hardware parity.

## Migration limits

The default portable build contains the new desktop and engine. Classic Tk remains available with the -Classic build switch or from source. Keep using the classic path for unported tools such as diagnostics, the existing update workflow and legacy preference management. Browser-local presets, view preferences and logs are separate from classic settings. The preview always requests output off. Automatic backup is on by default and can be disabled for normally completed runs. Stop and error recovery still attempt to keep partial data. Use Back up now in a trace's menu to create an extra recovery copy. Fixed plans over one million readings are rejected before allocation. Fast and continuous runs are uncapped and memory use grows with full trace length. Qualify hardware, performance, backup and startup on the intended PC before deployment.
