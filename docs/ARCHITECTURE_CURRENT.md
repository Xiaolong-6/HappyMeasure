# Current architecture — HappyMeasure

This document owns runtime boundaries and invariants. The desktop has two shells over a shared measurement core. The public package is `happymeasure`. The internal compatibility namespace is `keith_ivt`.

## Compatibility boundaries

Both desktop shells register traces in `DatasetStore`. The older `core.measurement_record` types and standalone preflight packaging entry remain importable for external scripts. The SQLite archive reader and the nested `app_config.AppConfig` API stay separate from the desktop CSV and settings paths. The source diagnostics and desktop engine share runtime locations through `keith_ivt.paths`.

Preserve the Python error types and legacy logging helpers for callers that supply their own logger or ask for an archive. Classic startup installs its callback hooks from `diagnostics.runtime_logging`. The interactive recovery rules belong to [error recovery](ERROR_RECOVERY.md).

## Repository applications

- The Windows preview uses React, TypeScript, Tauri and a Python measurement process. The classic desktop uses Tkinter and Matplotlib.
- The HappyMeasure Project Hub serves static files under `web/`. Map Reconstruction and IV Fitter are separate repositories with their own deployments.

## React desktop

| Component | Responsibility |
| --- | --- |
| `desktop/src/main.tsx`, `useBench.ts` | Compose the main window, manage draft and trace selection, poll the active run and project engine state into controls. |
| `control.ts`, `EmergencyRecovery.tsx` | Keep the current launch token outside the main React tree. On render failure, cancel the launch, stop ordinary polling and offer output checks and recovery of unsaved readings. |
| `desktop/src/help/` | Provide contextual explanations from existing view state and render a single accessible tooltip per window. See [contextual help](#contextual-help). |
| `InstrumentSetup.tsx`, `instrumentProfile.ts`, `useBench.ts` | Collect the target and wiring, persist the last successful choice and coordinate verification with the engine. A saved profile never establishes an active session by itself. Only Instrument setup and profile initialization supply routing. Draft replacement reapplies the current routing to loaded programs, leaving recorded trace metadata intact. |
| `Setup.tsx`, `SetupInputs.tsx`, `SegmentRows.tsx`, `model.ts` | Keep draft values distinct from base-unit snapshots. Rows and Text edit the same Adaptive segment list. The engine validates the sequence. |
| `SourcePreview.tsx`, `programSteps.ts` | Display validated setpoints at their original program indices without creating a trace. Draft edits invalidate stale previews. Only full adjacent samples support step labels. |
| `ProgramSplit.tsx` | Keep canvas controllers mounted while inspecting the next run. Resize and switch panes independently of plot export and the underlying selection. |
| `transfers.ts`, `samples.ts` | Send bounded CSV blocks, validate imported sample pages and publish three Float64 columns. Live samples append directly from ordinary poll replies. |
| `Header.tsx`, `RunBar.tsx` | Show the selected or active readings with their source provenance, connection output state and separate next-run summary. Keep run controls and recovery actions in the footer. |
| `Monitor.tsx`, `intervals.ts` | Scan appended timestamps incrementally for the run's longest interval. Scale the chart to the peak of the latest 120 intervals. Compute bounded Time signal statistics from the measured column. These views issue no serial queries. |
| `comparison.ts`, `CompareSettings.tsx` | Compare recorded initial configurations and active draft values in base units. Preserve missing fields and keep reference selection separate from draft origin. |
| `Workspace.tsx`, `PlotStatus.tsx`, `TraceTable.tsx`, `TraceFinder.tsx` | Coordinate compatible plots, legend, Time window and trace selection. Keep the selected record, visible traces, comparison reference and CSV export scope independent. |
| `TracePlot.tsx`, `plotCursors.tsx`, `plotMath.ts`, `plotCanvas.ts`, `canvas.ts` | Project and reduce for display, render on animation frames and separate temporary highlights and cursor overlays from PNG export. |
| `src-tauri/src/document.rs`, `reloadGuard.ts` | Give each native window one initial app navigation, disable browser accelerators and suppress reload gestures in the document. Main-window closure still goes through engine shutdown and recovery. |
| `CurrentRange.tsx` | Share live range eligibility, lock availability and staged range choices across the meter, output dialog and separate panel. |
| `About.tsx`, `src-tauri/src/updates.rs` | Resolve fixed project identifiers for browser links. The main WebView stays on its local app document. |
| `panel.tsx` | Render a separate window from snapshots and send run-scoped requests back to the main window. |
| `Dialogs.tsx`, `DeskTools.tsx` | Present output review, import, recovery, diagnostics and settings controls. |
| `Updates.tsx`, `useDesktopUpdates.ts`, `updatePolicy.ts` | Own the daily check preference, idle scheduling, user review and manual fallback. |
| `src-tauri/src/update_feed.rs`, `updates.rs` | Restrict network requests to the release feed, verify the installer and coordinate the safe handoff. |
| `desktop/src-tauri/src/` | Own one fixed engine executable, serialize framed requests away from the WebView event loop, manage windows, persist explicit exports and coordinate main-window shutdown. |
| `src/happymeasure/engine/session.py`, `config.py` | Own connection identity, capability checks, validated plans, the trace registry, pending import review and unresolved recovery state. |
| `run.py`, `storage.py`, `transfer.py`, `tools.py` in the engine package | Coordinate the independent measurement worker, bounded poll snapshots, CSV and backup files, classic configuration conversion and idle-only tools. |

For serial targets the engine can return an opaque `identityKey` derived from the normalized vendor, model and unique serial identifier. The saved profile holds this key in place of the raw serial number. Automatic verification requires explicit opt-in, the saved port and baud rate, and an engine match against the fresh identity. A missing or unreliable identifier permits manual verification only. The session owns the live connection across runs. See the [session transitions](STATE_MACHINE.md#react-desktop-session).

The desktop engine stores triples in an append-only packed buffer. Live acquisition also retains per-reading timestamps. The classic desktop keeps its list-based storage. A stored trace can be transferred as little-endian triples only while idle. Reading a page copies a bounded prefix without pinning a growing buffer. The browser borrows source, reading and time columns for linear views. Derived views allocate only their transformed values.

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

The layer reads the nearest trigger through `tip.ts` and portals the active tip into the open dialog or application root. It associates the control with `role="tooltip"` through `aria-describedby` and restores any previous description when dismissed. Only an active trigger needs observation for content changes or removal. `placement.ts` prefers the space beside the editor or monitor so nearby controls stay clickable. It checks all four sides within the viewport and excludes the run controls. If none fits, the layer suppresses the tip. Pointer and keyboard dismissal leave events available to the menu, dialog and main Stop handlers.

Check geometry and state-dependent text in `tooltip.test.mjs` and `measurement-help.test.mjs`. The [workflow tests](REACT_DESKTOP.md#test-and-reproduce) also exercise real focus, disabled controls, dialog stacking, responsive menus, the separate panel and Stop while a hint is visible.

## Shared core and classic desktop

```text
src/keith_ivt/
  models.py                     SweepConfig, SweepPoint, SweepResult
  acquisition.py                Standard/Fast/Custom acquisition policy
  core/sweep_runner.py          measurement execution/timing
  instrument/                   simulator and Keithley serial backend
  drivers/                      driver-neutral hardware adapters
  services/                     orchestration, preflight and safety services
  data/                         settings, CSV IO, presets, backups/logging
  diagnostics/                  UI/hardware diagnostics
  ui/app_state.py               run/connection state model
  ui/simple_app.py              Tk composition root
  ui/workbench/                 desktop views, draft snapshot and display projections
  ui/live_monitor.py            active readout and selected result binding
  ui/navigation.py              page transitions, edit session and action locks
  ui/operator_bar.py            draft or active configuration and run commands
  ui/*_controller.py            hardware/run/update workflows
  ui/plot_*.py                  plot rendering/interaction
  ui/trace_*.py                 trace table/actions
  ui/settings_*.py              settings review/round-trip
```

### State and safety contract

In the classic shell, `AppState` owns run and connection semantics. Worker threads do hardware and timing work and communicate with Tk through the UI queue. Tk widgets remain UI-thread-owned.

In Classic, `SweepControllerMixin` owns Stop. On a normal or stopped run, `ShutdownSafetyMixin._handle_complete` calls `SweepControllerMixin._handle_complete` to register the trace and clear live buffers. It uses `AutoBackupPreferenceMixin._backup_completed_sweep` in `backup_preference.py` to apply the backup preference. Pending writes can block a requested close. The error path in `shutdown_safety.py` rescues accepted points separately. Simulator scripts must isolate the working directory and intercept writes where the active handler calls the save function.

Validation should complete before source output can be enabled. Success, Stop, abort/error, disconnect and close paths must preserve best-effort `output_off()` cleanup. Fast acquisition must not add per-sample queries that erase its timing benefit or weaken output safety.

### Classic queue and rendering contract

Queue draining is bounded and live plotting is throttled independently of acquisition timing.

Time-plot controls are display-only. During an active run the operator may switch between `All data` and `Last N points` and change N. Those changes must affect only rendered data; authoritative acquisition buffers/results/exports remain complete.

The live plot and separate front panel share readout semantics from `measurement_semantics.py`. Output labels describe command intent or simulation. Rendering never sends an instrument query. Stopping and pausing keep the last sample with its run configuration. A new run or connection clears stale live values. The displayed average rate uses the span between the first and latest samples, including any pauses.

### Classic desktop workspace

`simple_app.py` is the composition root. The root owns the connection bar, central workspace and fixed run controls. `ui/workbench/shell.py` keeps a single Matplotlib canvas mounted. Its `Placement` calculation reserves space for the editor only when both the measured font width and the remaining plot area permit it. Dock, Expand and a resize preserve the actual entry widgets. `navigation.py` routes tools. `ui_scaffold.py` destroys the previous page when another tool is mounted. Variable listeners and pending callbacks belong to the page that created them.

| Surface | Authoritative data | Behaviour |
| --- | --- | --- |
| Connection and output | AppState and live readout semantics | Disconnect clears live values. A recorded trace may still be inspected with Disconnected visible. |
| Setup and Next run | UI-thread draft variables | Hide keeps edits. Discard restores this visit's snapshot. A confirmed trace deletion is independent. |
| Key changes | Selected trace configuration and current draft | Display only changed identity, direction, mode, limit and common program fields. This is a partial comparison. Ranges, NPLC, segment contents and all detailed acquisition settings remain in their own controls. |
| Acquisition | Validated immutable SweepConfig and queued samples | Start focuses the plot. View setup locks the editor. STOP remains in the root. Progress uses acquired point count or sample elapsed time. Open-ended runs have no progress denominator. |
| Review | Selected DatasetStore entry | Restore the dock after a run started from setup when both surfaces fit. Changing selection updates recorded labels independently of the next program. |

`workbench/draft.py` snapshots setup fields, view choices and acquisition profile memory. Discard unmounts the editor before rollback to avoid stale callbacks. It never rewinds hardware, disk settings or data. The existing save/clear/cancel decision still applies to incompatible direction and sweep changes. `presentation.py` and `comparison.py` construct read-only display values. Start never reads the summary or a table label.

#### Navigation and responsive display

The application retains one Tk event loop and one Matplotlib canvas. Native ttk controls use shared styles, focus and keyboard handling. `workbench/icons.py` draws a common set of icons using Pillow without an asset server, icon font or additional GUI runtime. The header, content area and action strip have independent layout decisions.

- `workbench/commands.py` owns the ordered command list and the set of commands locked while running. From the available width it subtracts actual hardware and output text widths. It tests the whole command row before reserving More. The visible prefix and overflow suffix share actions, active state and lock rules. Hardware has a separate connection button. UI diagnostics invoke the visible control for each route.
- `workbench/meter.py` spans both workspace columns. It reserves space beside the readings for the More popup when present. Enlarge is session display state. Neither resizing nor changing digit size starts a run, changes units or recreates the editor.
- `workbench/text_fit.py` preserves both ends of a long identifier. It shortens program text only between complete fields. Hovering a shortened label reveals the original value. Neither form of abbreviation changes the saved data.

#### Input and planning

- `editor.py` owns the setup form. `editor_layout.py` reflows its existing controls. `segments.py` maps five visible rows at a time onto the Adaptive text draft. Edits preserve other rows, blank lines and inline comments. A malformed row remains available in Text mode. The same segment parser validates both representations.
- `engineering.py` parses finite decimal values with optional explicit SI units. `unit_input.py` binds source and measurement dimensions to direction. An incomplete or dimensionally wrong edit remains in the draft and prevents constructing a usable configuration. Successful values enter the existing settings, presets and SweepConfig in base units. Profile changes during preset load clear stale pre-Fast timing and cached Custom values.
- `sweep_config.py` passes the counted program to `editor_preview.py`, reduced for display to at most 1,200 points. For a Step draft above 100,000 forward points the preview uses an explicitly approximate count and endpoints. Finite uniform Time holds use arithmetic for the draft count. Fast and open-ended holds never predict a sample count. Step and Time start with a miniature preview. Adaptive opens expanded. Each mode keeps its preview choice for the editor lifetime.
- `plan_size.py` checks large finite Step and interval-based Time estimates before normal validation allocates arrays. More than one million estimated points prompts once per Start with Cancel as the default. This is a warning, with no truncation or new point limit. The validated configuration still goes through the original controller, runner and driver.

#### Display and tools

`meter.py` renders live or recorded samples using `live_monitor.py`. The output indication always follows the connection and command state. A recorded initial range, configured range and live current-range telemetry are distinct. A configured compliance limit never implies a confirmed trip or an instrument query.

`charts.py` and `chart_styles.py` own view controls, the collapsible trace list and the empty grid. Plot and trace controllers retain rendering, file operations and mutations of DatasetStore. `cursor.py` uses monotonic samples with matching source axes. The Linear difference requires two matching finite samples and preserves sign. Repeated and reversing coordinates fall back to point inspection. Transient overlays stay outside the exported figure.

`tools.py` and `tools_hardware.py` present hardware, presets and recovery. Connection, capability checks, CSV and persistence remain in their controllers. The separate front panel follows `show_front_panel_on_start` (off by default). For the layout contract see [UI style guide](UI_STYLE_GUIDE.md).

### Classic settings contract

The active persistence owner is the flat `keith_ivt.data.settings.AppSettings` dataclass. Missing fields use defaults and user-editable fields round-trip through Settings. `auto_save_backup` and `record_log` default to enabled.

### Serial discovery contract

The GUI **Detect COM** action only enumerates OS-reported COM ports. It does not send SCPI and never scans baud rates. Connect/model identification uses the user-selected COM + baud. CLI preflight may probe candidate COM ports at one selected baud only.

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
