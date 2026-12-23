# Current architecture — HappyMeasure

This document owns current runtime boundaries and invariants. Historical UI/refactor detail belongs in Git history and the changelog.

## Repository applications

The repository contains one desktop application plus a lightweight static web entry point:

- **HappyMeasure** — Tkinter + Matplotlib measurement application under `src/keith_ivt/`, exposed through the public `happymeasure` package/entry point while retaining `keith_ivt` as the compatibility/internal namespace.
- **HappyMeasure Project Hub** — static files under `web/` that link users to HappyMeasure releases and independently deployed browser analysis tools.

Map Reconstruction and IV Fitter are separate repositories. Their scientific/frontend implementations, dependencies, tests and deployment pipelines are not owned by the HappyMeasure desktop repository.

## HappyMeasure runtime layers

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

`AppState` owns run/connection semantics. Worker threads do hardware/timing work and communicate with Tk through the UI queue; Tk widgets remain UI-thread-owned.

Validation should complete before source output can be enabled. Success, Stop, abort/error, disconnect and close paths must preserve best-effort `output_off()` cleanup. Fast acquisition must not add per-sample queries that erase its timing benefit or weaken output safety.

### Queue/rendering contract

Queue draining is bounded and live plotting is throttled independently of acquisition timing.

Time-plot controls are display-only. During an active run the operator may switch between `All data` and `Last N points` and change N. Those changes must affect only rendered data; authoritative acquisition buffers/results/exports remain complete.

The live plot and separate front panel share readout semantics from `measurement_semantics.py`. Output labels describe command intent or simulation. Rendering never sends an instrument query. Stopping and pausing keep the last sample with its run configuration. A new run or connection clears stale live values. The displayed average rate uses the span between the first and latest samples, including any pauses.

### Desktop workspace

`simple_app.py` composes the application. `ui/workbench/shell.py` mounts the top bar, a central workspace and the persistent operator bar. The Matplotlib canvas lives for the window lifetime. `navigation.py` can hide the tool viewport without destroying the plot. `ui_scaffold.py` unmounts the previous tool when building another page. Each page must remove its own variable listeners and pending callbacks as it is destroyed.

| Display | Authority | Transition |
| --- | --- | --- |
| Next run | Tk draft fields on the UI thread | Edit setup starts an edit session. Done or leaving the editor keeps changes. |
| Running, paused, stopping | Validated run configuration and acquired points from the worker queue | Start returns to the plot. View setup locks editing. The trace list is hidden. |
| Selected result | DatasetStore entry, its configuration and sample list | Completing a run restores the list. Selecting another row updates historical labels and statistics independently of the draft. |
| Connection and output | AppState and live readout semantics | Disconnect clears live values. A selected recorded trace may still be inspected with Disconnected visible. |

`workbench/draft.py` snapshots setup fields, view choices and acquisition profile memory. Discard unmounts the editor before restoring them, so widget callbacks cannot write old text into the draft. Hardware connections, saved settings and trace deletion are outside this transaction. The existing save/clear/cancel decision for incompatible sweeps still applies. `presentation.py` formats values without mutating state. The summary is never used as input to the worker.

`workbench/editor.py` owns the setup fields. `editor_layout.py` reflows them without recreating entries. `sweep_config.py` passes the same sequence it uses for counting points to `editor_preview.py`. Only the preview is reduced to an envelope of at most 1,200 points. A Time hold uses its configured level and duration or an open end. Start still validates and snapshots the full configuration through the existing measurement workflow.

`workbench/charts.py` assembles views and trace controls. The plot and trace controllers retain rendering, file operations and mutations of DatasetStore. `cursor.py` uses monotonic plotted samples with matching source axes. The Linear difference requires two matching finite samples and preserves sign. Repeated and reversing coordinates fall back to point inspection. Transient overlays stay outside the exported figure.

`workbench/tools.py` and `tools_hardware.py` present hardware, presets and recovery. Connection, capability checks, CSV and persistence remain in their controllers. The separate front panel follows `show_front_panel_on_start` (off by default). For the layout contract see [UI style guide](UI_STYLE_GUIDE.md).

### Settings contract

The active persistence owner is the flat `keith_ivt.data.settings.AppSettings` dataclass. Missing fields use defaults and user-editable fields round-trip through Settings. `auto_save_backup` and `record_log` default to enabled.

### Serial discovery contract

The GUI **Detect COM** action only enumerates OS-reported COM ports. It does not send SCPI and never scans baud rates. Connect/model identification uses the user-selected COM + baud. CLI preflight may probe candidate COM ports at one selected baud only.

## Web project-hub boundary

`web/` is presentation/navigation only. It may describe HappyMeasure and link to the externally deployed Map Reconstruction and IV Fitter applications, but it must not duplicate their scientific engines or create a second bundled desktop-analysis runtime.

## Extension boundaries

- hardware-specific SCPI belongs in instrument/driver implementations, not Tk widgets;
- sweep generation belongs in planning/core logic, not UI widgets;
- persisted settings require backward-compatible defaults and round-trip tests;
- public HappyMeasure CSV/schema changes require updates to `TRACE_SCHEMA.md` plus compatibility tests;
- composition roots should remain small.

## Release validation boundary

Automated source validation does not equal hardware validation. Core tests, portable packaging and the recorded no-DUT hardware scope are separate evidence layers described in `RELEASE_CHECKLIST.md`, `VALIDATION_STATUS.md` and `HARDWARE_VALIDATION_PROTOCOL.md`.
