# Current architecture — HappyMeasure

This document owns runtime boundaries and invariants. The Windows desktop has one React interface, one Tauri host and one Python measurement engine per application instance. The public package is `happymeasure`. The internal compatibility namespace is `keith_ivt`.

## Compatibility boundaries

The desktop registers traces in `DatasetStore`. The Python namespace and file formats are independent of the retired Tk UI. [Classic JSON import](SETTINGS_COMPATIBILITY.md) uses headless validators. It cannot change the active serial target or issue instrument commands. The `migrate` operation validates each program independently. With `review: true`, an all-invalid collection returns named reasons and empty preset and preference lists. Only the renderer can persist reviewed programs after operator confirmation. The [historical SQLite reader](TRACE_SCHEMA.md#historical-sqlite-archives) is separate from the desktop CSV and backup paths.

The Windows and Python launchers look for a complete installed desktop, then the checkout’s `dist/HappyMeasure` directory. They leave installation and compilation to explicit commands. The desktop itself starts its packaged engine. See [error recovery](ERROR_RECOVERY.md) for shutdown and interrupted runs.

## Repository applications

- The Windows app uses React and TypeScript in WebView2. Production transport is a private pipe between Tauri and its measurement process.
- The HappyMeasure Project Hub serves static files under `web/`. Map Reconstruction and IV Fitter are separate repositories with their own deployments.

## React desktop

| Component | Responsibility |
| --- | --- |
| `desktop/src/main.tsx`, `useBench.ts` | Compose the main window, manage draft and trace selection, poll the active run and project engine state into controls. |
| `control.ts`, `EmergencyRecovery.tsx` | Keep the current launch token outside the main React tree. On render failure, cancel the launch, stop ordinary polling and offer output checks and recovery of unsaved readings. |
| `desktop/src/help/` | Provide contextual explanations from existing view state and render a single accessible tooltip per window. See [contextual help](#contextual-help). |
| `InstrumentSetup.tsx`, `instrumentProfile.ts`, `useBench.ts` | Collect the target and wiring, persist the last successful choice and coordinate verification with the engine. A saved profile never establishes an active session by itself. Only Instrument setup and profile initialization supply routing. Draft replacement reapplies the current routing to loaded programs, leaving recorded trace metadata intact. |
| `Setup.tsx`, `SetupInputs.tsx`, `SegmentRows.tsx`, `model.ts` | Keep draft values distinct from base-unit snapshots. Rows and Text edit the same Adaptive segment list. The engine validates the sequence. |
| `draft.ts` | Keep `device_name` and `operator` separate from the program. Label edits preserve the plan. Every other draft field, including future settings, invalidates the plan when edited. |
| `SourcePreview.tsx`, `programSteps.ts` | Display validated setpoints at their original program indices without creating a trace. Program edits invalidate stale previews. Only full adjacent samples support step labels. |
| `ProgramSplit.tsx` | Keep canvas controllers mounted while inspecting the next run. Resize and switch panes independently of plot export and the underlying selection. |
| `transfers.ts`, `samples.ts` | Send bounded CSV blocks, validate imported sample pages and publish three Float64 columns. Live samples append directly from ordinary poll replies. |
| `Header.tsx`, `RunBar.tsx` | Show the selected or active readings with their source provenance, connection output state and separate next-run summary. Keep run controls and recovery actions in the footer. |
| `Monitor.tsx`, `intervals.ts`, `IntervalLocator.tsx` | Track both the longest interval and its first right endpoint incrementally. Pass one pair of absolute indices to the Time plot and A/B controls. Use the bounded live pause markers from `Run.poll` until the terminal slice. Rebuild breaks from wall-clock pause events on completion and import. Scale the chart to the peak of the latest 120 intervals. Compute bounded Time signal statistics from the measured column. These views issue no serial queries. |
| `IntervalStats.tsx`, `intervalStatistics.ts`, `Analysis.tsx`, `sampling.worker.ts` | Analyze original samples. Interval statistics yield between chunks. The worker receives copies of one trace at a time for the timing and batch reports. A summary export never acknowledges a raw data save. |
| `SweepTable.tsx`, `sweepPairs.ts` | Pair original forward and reverse samples by source within each cycle. Compute reverse minus forward for matched readings. Keep unmatched samples without interpolation and assign each turn to the leg that reached it. |
| `BatchIntervals.tsx`, `intervalComparison.ts` | Keep A/B indices scoped to one reference trace. Use lower and upper bounds on strictly increasing elapsed times, then reuse the cancellable single-interval statistics. Export via the document writer without acknowledging a raw save. |
| `ExperimentWorkspace.tsx`, `experimentFile.ts`, `engine/experiment.py` | Check workspace layout and draft before adding traces. Stream binary64 sample pages and verify the whole file before registration. Keep routing under the current instrument profile. |
| `InstrumentCsv.tsx`, `engine/instrument_csv.py` | Preview a bounded CSV prefix, map units explicitly and validate the full file as an analysis-only record. |
| `QuickCommands.tsx`, `menuPages.ts` | Share navigation entries and idle restrictions. The command palette never dispatches output or file operations. |
| `comparison.ts`, `CompareSettings.tsx` | Compare recorded initial configurations and active draft values in base units. Preserve missing fields and keep reference selection separate from draft origin. |
| `Workspace.tsx`, `PlotToolbar.tsx`, `PlotStatus.tsx` | Coordinate compatible plots, the shared legend and the Time window. Focus is transient layout state in `useBench.ts`. Preserve the mounted editor, plots and record table. Exit on a new run, import, editor navigation, recovery or a hidden plot. |
| `TraceTable.tsx`, `TraceFinder.tsx` | Keep the selected record, visible traces, comparison reference and CSV export scope independent. Reveal the table before focusing search. |
| `plotLegend.ts`, `plotExport.ts`, `plotVector.ts`, `plotPdf.ts` | Compose a common legend and measured layout. PNG uses the backing canvas. SVG and PDF replay the renderer into bounded vector commands with the same viewport and projection cache. All formats exclude transient overlays and planned setpoints. |
| `TracePlot.tsx`, `plotCursors.tsx`, `plotMath.ts`, `plotCanvas.ts`, `canvas.ts` | Project and reduce for display, render on animation frames and keep cursor overlays separate from measured geometry. Use the original index on either side of a pause for drawing and hit testing, including after reduction. |
| `plotTools.ts`, `PlotInspect.tsx` | Validate manual domains in display units, compute interval bounds and match the shared cursor to unambiguous original samples. Reject invalid log magnitudes. Keep these controls local to each plot. |
| `src-tauri/src/document.rs`, `reloadGuard.ts` | Give each native window one initial app navigation, disable browser accelerators and suppress reload gestures in the document. Main-window closure still goes through engine shutdown and recovery. |
| `CurrentRange.tsx` | Share live range eligibility, lock availability and staged range choices across the meter, output dialog and separate panel. |
| `About.tsx`, `src-tauri/src/updates.rs` | Resolve fixed project identifiers for browser links. The main WebView stays on its local app document. |
| `panel.tsx` | Render a separate window from snapshots and send run-scoped requests back to the main window. |
| `menuPages.ts`, `Header.tsx`, `Dialogs.tsx`, `menuPages.css` | Share command order and icons between the header, overflow menu and modal headings. The dialog owns close, scroll and Stop access. |
| `Presets.tsx`, `Settings.tsx`, `DeskTools.tsx` | Validate displayed preset plans one at a time with the current routing. Keep the active draft independent of preview requests. Share plot preferences and handle explicit Classic import and recovery. |
| `useBench.ts`, `events.ts`, `SessionLog.tsx` | Record transitions and outcomes without sample-level logging or new meter requests. Bound history to 200 events and key trace filters by session and trace number. Read legacy strings without guessing timestamps or severity. |
| `engine/checkpoint.py`, `engine/run.py` | For Time with automatic backup, a separate writer reads bounded prefixes of append-only PackedPoints. It stores original binary64 values, timestamps and event deltas with chained CRCs. A file lock excludes live writers. The UI sees sync progress through poll only. Each batch includes cumulative overflow and invalid counts, with bounded progress records for continued skips after a saved prefix. Terminal CSV and acknowledged manual saves retire the active journal. A separate final writer permits an alternate export when the backup volume stalls. Recovery validates the contiguous prefix and reuses the CSV metadata decoder without arming hardware. |
| `Restore.tsx`, `engine/backup_history.py`, `engine/storage.py` | Treat CSV and interrupted-file summaries and preview curves as read-only views. Validate all selected backup files with the shared CSV reader before registering any traces. Use full readings for duplicate review and restore. |
| `Updates.tsx`, `useDesktopUpdates.ts`, `updatePolicy.ts` | Own the daily check preference, idle scheduling, user review and manual fallback. |
| `src-tauri/src/update_feed.rs`, `updates.rs` | Fetch the release feed and approved installer, verify the installer and coordinate the safe handoff. |
| `desktop/src-tauri/src/` | Own one fixed engine executable, serialize framed requests away from the WebView event loop, manage windows, persist explicit exports and coordinate main-window shutdown. |
| `src/happymeasure/engine/session.py`, `config.py` | Own connection identity, capability checks, validated plans, the trace registry, pending import review and unresolved recovery state. |
| `run.py`, `storage.py`, `transfer.py`, `tools.py` in the engine package | Coordinate the independent measurement worker, bounded poll snapshots, CSV and backup files, classic configuration conversion and idle-only tools. |

For serial targets the engine can return an opaque `identityKey` derived from the normalized vendor, model and unique serial identifier. The saved profile holds this key in place of the raw serial number. Automatic verification requires explicit opt-in, the saved port and baud rate, and an engine match against the fresh identity. A missing or unreliable identifier permits manual verification only. The session owns the live connection across runs. See the [session transitions](STATE_MACHINE.md#react-desktop-session).

The desktop engine stores triples in an append-only packed buffer. Live acquisition also retains per-reading timestamps. A stored trace can be transferred as little-endian triples only while idle. Reading a page copies a bounded prefix without pinning a growing buffer. The browser borrows source, reading and time columns for linear views. Derived views allocate only their transformed values.

CSV exports use the same stream writers as the on-disk recovery files. The native Save As path selects the destination and receives ordered UTF-8 chunks directly from the engine. Rust checks the byte count, syncs and atomically persists the selected destination. A failed disk write drains the remaining pipe frames before another command. Only the main WebView invokes the engine. The panel receives snapshots over a per-session `BroadcastChannel`. It does not start another measurement process or open a device. A stale snapshot invalidates its output display. The main window ignores control requests for a previous run.

The worker appends accepted samples to a fresh `SweepResult`. The UI requests contiguous slices and catches up independently of rendering. Display windows, pixel reduction, cursor movement and plot visibility cannot change the saved readings. The acquisition loop has no UI callback that waits for rendering or pipe output. The [desktop guide](REACT_DESKTOP.md) owns the protocol and operator workflow.

### Update boundary

Only the main WebView requests checks and installation. Rust owns the fixed GitHub origin and the public key embedded at build time. The UI can request a version, never a download URL, installer path, command line or replacement key. Checks use a separate blocking worker with time and size limits. No network request holds the measurement transport lock.

A confirmed installation reserves the update operation and keeps Stop and polling available. The engine's read-only `update_ready` check runs before downloading and just before requesting shutdown. Both the installed location and marker are required. The host re-reads the feed, checks the requested version, verifies the Tauri signature and its signed version, and compares the staged bytes under a read lock. A refused shutdown or unsuccessful engine exit prevents the installer from running. A normal window close can cancel a pending download. The NSIS handoff starts only after the engine has exited and waits for the UI binary to be released. See [Windows installation](WINDOWS_INSTALLER.md).

### Contextual help

Each WebView mounts one `TooltipLayer` beside its root. Delegated pointer and keyboard events drive the layer independently of bench state, canvas rendering and the acquisition worker. A tip never polls, opens a port, validates a program or writes a preference. It cannot replace a visible error, interlock or confirmation.

To add a hint, choose the module that owns the wording under `desktop/src/help/`.

- `measurement.ts` explains instrument setup and the draft program. Pass the applicable source direction and profile, including any fixed settings.
- `analysis.ts` explains the displayed axes, recorded data, selection and export scope. Preserve the difference between the selected trace and the visible series.
- `actions.ts` explains commands, availability, output evidence and recovery. Supply the actual disabled reason and restrict shortcuts to the window where they work.

Return a typed `Tip` with a short title, explanation and optional detail or shortcut. Spread `{...tip(value)}` on the existing control or its enclosing label. Keep the accessible name, including `aria-label` for icon buttons. Avoid a second native `title` or a wrapper that would change layout, tab order or disabled behavior. Add a content test when the explanation depends on mode or state.

The layer reads the nearest trigger through `tip.ts` and portals the active tip into the nearest open native popover, dialog or application root. The layer protects the run controls even when the trigger lives inside a popover. Oversized details can scroll within the tooltip. It associates the control with `role="tooltip"` through `aria-describedby` and restores any previous description when dismissed. Only an active trigger needs observation for content changes or removal. `placement.ts` prefers the space beside the editor or monitor so nearby controls stay clickable. It checks all four sides within the viewport and excludes the run controls. If none fits, the layer suppresses the tip. Pointer and keyboard dismissal leave events available to the menu, dialog and main Stop handlers.

Check geometry and state-dependent text in `tooltip.test.mjs` and `measurement-help.test.mjs`. The [workflow tests](REACT_DESKTOP.md#test-and-reproduce) also exercise real focus, disabled controls, dialog stacking, responsive menus, the separate panel and Stop while a hint is visible.

## Planning and launch

`useBench.ts` requests previews for the current program with empty record labels. A response belongs to that specific program. Typing in Device or Comment and using +1 keep a valid plan on screen. Invalid label text blocks Start locally. At launch the engine validates the complete normalized configuration with its latest labels, checks the active connection and records a separate snapshot. A preview never authorizes output.

## Measurement core

| Component under `src/keith_ivt/` | Responsibility |
| --- | --- |
| `models.py`, `acquisition.py` | Configuration, sample records, sequence validation and Time policies |
| `services/measurement_service.py`, `core/sweep_runner.py` | Worker execution, timing, Pause, Stop and output cleanup |
| `instrument/`, `drivers/`, `services/` | Simulator, serial transport, capability checks and preflight |
| `data/` | Trace registry, import, export, settings compatibility and archive support |
| `diagnostics/hardware_self_test.py` | Explicit no-DUT communication, output-off verification and reconnect checks |

All output belongs to a validated measurement. The desktop decoder, planner and worker reject the archived `MANUAL_OUTPUT` mode, including requests carrying old confirmation fields. CSV import retains the recorded kind for display and export only. **Time → Run until stopped** acquires a continuous record under the same checks as a timed run. There is no independent manual output switch. The engine requests output off on completion, Stop, errors and shutdown. An unconfirmed output state requires [operator recovery](ERROR_RECOVERY.md).

### Serial discovery contract

Each `hello` or `ports` request enumerates the currently available ports. Devices can change between requests. Optional `portDescriptions` maps each ID to a friendly label from that enumeration. Treat it as display information only. Omit hardware IDs and serial numbers. Never use this label for profile storage, identification, permission or connection routing.

`FirstConnection.tsx` requests fixed manufacturer keys or the parameterless Device Manager command. The main Windows host resolves approved browser destinations and the system management console. The guide has no access to the serial transport and performs no driver installation.

The GUI **Detect COM** action only enumerates OS-reported COM ports. It does not send SCPI and never scans baud rates. On a newly selected serial target the engine checks identity and requires an OFF readback. Before Start it checks the live identity against the session fingerprint and verifies OFF again. A failed check closes that handle without configuring the target or sending OFF. If a running measurement needs shutdown, the driver prioritizes an OFF attempt. See [output recovery](ERROR_RECOVERY.md) for unconfirmed states.

[CLI preflight](HARDWARE_PREFLIGHT.md) may probe candidate COM ports at one selected baud only. It sends OFF after confirming a supported identity on the selected handle.

## Web project-hub boundary

`web/` is presentation/navigation only. It may describe HappyMeasure and link to the externally deployed Map Reconstruction and IV Fitter applications, but it must not duplicate their scientific engines or create a second bundled desktop-analysis runtime.

## Extension boundaries

- hardware-specific SCPI belongs in instrument and driver implementations.
- sweep generation belongs in planning and core logic.
- persisted settings require backward-compatible defaults and round-trip tests.
- public HappyMeasure CSV/schema changes require updates to `TRACE_SCHEMA.md` plus compatibility tests.
- composition roots should remain small.

## Release validation boundary

Automated source validation does not equal hardware validation. Core tests, portable packaging and the recorded no-DUT hardware scope are separate evidence layers described in `RELEASE_CHECKLIST.md`, `VALIDATION_STATUS.md` and `HARDWARE_VALIDATION_PROTOCOL.md`.
