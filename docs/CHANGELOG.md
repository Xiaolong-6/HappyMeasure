# Changelog

See [the latest Windows release](https://github.com/Xiaolong-6/HappyMeasure/releases/latest) for downloads. Historical links point to source tags. The first paragraph of the [update summary](RELEASE_NOTES_NEXT.md) appears in the app.

## 1.2b41

- Add a collapsible first-connection guide, Device Manager shortcut and four official adapter driver pages to serial setup.
- Show Windows adapter descriptions beside COM numbers when available. Explain missing ports, open failures, missing replies and unsupported instruments without changing verification or output checks.
- Update the Windows quick start, offline guides and project hub. Clarify sweep comparison, interrupted-run recovery and the scope of simulated and physical checks.

## [1.2b40 Windows update](https://github.com/Xiaolong-6/HappyMeasure/tree/v1.2b40)

- Verified the [signed upgrade from 1.2b37](https://github.com/Xiaolong-6/HappyMeasure/actions/runs/51917519407).
- Compare the elapsed A/B window across Time traces, inspect actual sample bounds and export signal and timing statistics together. Flag partial coverage, pauses and run issues before selecting rows.
- Keep routine stops distinct from failures and improve compact setup, table rows, backup review and help in dialogs and popovers.
- Exercise secondary tools, update and recovery states across the desktop size matrix. Check tooltip placement, theme colors and keyboard behavior.

## 1.2b39 (included in 1.2b40)

- Recognize exact Keithley 2400-LV and 2425 identities alongside the existing six serial models. Check model-specific DC combinations, fixed ranges and compliance before starting. Check DC mode on 2430.
- Show the verified model and any lower fixed-range limit at output review. Restrict live choices on both displays to the connected profile and active compliance.
- Record model-specific settings in the hardware check. Physical validation remains pending. Fast and Custom remain restricted to MODEL 2401 and the simulator.

## 1.2b38 (included in 1.2b40)

- Compare complete forward and reverse sweeps, including matching cycles. Copy all rows or export SI values and sample indices as CSV. Keep unmatched readings visible.
- Count pause events separately from intervals that contain them. Exclude affected intervals from timing statistics without changing the trace or the original Locate positions.
- Improve compact menus, tool dialogs and table alignment. Test both themes at more sizes and record the actual Windows scale in the packaged probe.
- Validate the version and summary before preparing a signed update. Add a paired Fast checkpoint benchmark and bind hardware smoke tests to the first instrument identity.

## [1.2b37 Windows update](https://github.com/Xiaolong-6/HappyMeasure/tree/v1.2b37)

- Includes the b36 fixes for stale meter readings, skipped readings in interrupted Time files, delayed backups, shutdown warnings and trace identity after engine replacement.
- Corrected SMU import, interval statistics and plot selection. Checked updates through the compact menu.
- The [signed upgrade from 1.2b35](https://github.com/Xiaolong-6/HappyMeasure/actions/runs/51804721699) preserved a test backup. Fresh physical checks remain outstanding.

## 1.2b35

- Recover complete Time batches after an interruption. Save and reopen full experiment workspaces and import mapped SMU tables for offline analysis.
- Inspect sample intervals, compare dark and light current, inspect return sweeps and export a batch summary. Find tools with Ctrl+K and check update history in About.

## [1.2b33 Windows update](https://github.com/Xiaolong-6/HappyMeasure/tree/v1.2b33)

- Added Shared X comparison, axis bounds, vector exports, Focus, the longest-interval locator and pause breaks. Added preset comparisons, batch restore and log filtering.
- Verified the signed simulator upgrade separately from physical instrument qualification.

## [1.2b29 Windows update](https://github.com/Xiaolong-6/HappyMeasure/tree/v1.2b29)

- React and Tauri now provide the only desktop interface. The Python engine and classic file imports remain available. The final Classic sources are archived at [1.2b28](https://github.com/Xiaolong-6/HappyMeasure/tree/archive/classic-1.2b28).
- Device and Comment edits preserve the plan preview. Numeric inputs accept SI prefixes and the Unicode minus sign.
- The [signed Windows upgrade from 1.2b25](https://github.com/Xiaolong-6/HappyMeasure/actions/runs/51607838328) preserved a test backup. The previous Release was removed and its source tag retained.

## [1.2b25 source](https://github.com/Xiaolong-6/HappyMeasure/tree/v1.2b25)

- The React desktop blocks accidental reloads, puts the separate meter beside Enlarge and exposes range controls under the live reading. Wiring stays in Instrument setup. Device and Comment use separate rows, preserving earlier Operator data.
- About opens the project repository, IV Fitter and Map Reconstruction. The two analysis tools now run in their own browser applications.
- This release line adds a per-user Windows installer and signed upgrades, a separate measurement engine, contextual hints, Adaptive editing, trace comparison and CSV recovery. The [validation record](VALIDATION_STATUS.md) distinguishes software checks from historical hardware evidence.

## 1.2b — released 2026-09-15

- Made serial detection COM-focused and removed automatic baud scanning from the GUI workflow.
- Fixed hardware-preflight circular import startup failure.
- Moved hardware diagnostics under Developer Tools and hardened diagnostic/settings page rebuild behavior.
- Fixed Default Settings review when application-only preferences have no dedicated Tk variable.
- Added persistent automatic-backup and log-recording preferences, defaulting to enabled.
- Added live Time-history controls that can switch All data / Last N points while acquisition is running without truncating scientific data.
- Cleaned stale documentation, removed workstation-specific path/serial identifiers, and added repository privacy/version-policy enforcement.
- Added an automated Windows portable build/audit/smoke gate with SHA-256 artifact manifest generation and Map package-size regression limits.
- Restored and refreshed the six README screenshots from the frozen 1.2b source GUI; visual review is complete.
- Froze runtime/package identity at **1.2b** for the final screenshot, documentation and packaging pass.
- Published prerelease `v1.2b` from commit `111337bb1aeb1927ab97922c616f767daf005a6e`; both CI-produced portable ZIPs matched their byte sizes and SHA-256 hashes after independent re-download.

## 1.1b6 — Time acquisition, Map Reconstruction, diagnostics and release hardening

- Added live-only Time plot history/marker/refresh policies and extrema-preserving display reduction for large completed traces.
- Added Standard/Fast/Custom Constant-Time acquisition profiles and related throughput controls.
- Added Windows power guard and safe hardware/UI diagnostics with output-off/no-DUT semantics.
- Reorganized Settings/developer controls and fixed update-check preference round-trip.
- Fixed automatic export naming for underscore-containing trace names and duplicated Time/Adaptive metadata.
- Added staged Signal Preparation → Reconstruction → Map Analysis, processing/color controls and self-contained `.hmmap` projects.
- Added dedicated Windows/Python 3.12 offscreen Qt Map Reconstruction CI gate and standalone portable packaging.

## 1.1b5 — Sweep direction and recovery hardening

- Step and Adaptive step values became magnitudes; Start/Stop determine direction.
- Added canonical preflight validation for active sweep values and non-finite input.
- Made runtime sweep errors recover to a reusable connected state while preserving output-off safety.

## 1.1b4 — Adaptive editor and exact presets

- Added multiline Adaptive segment editing and duplicate-value control.
- Presets restore visible Hardware + Sweep state accurately.
- Fixed retry-at-same-setpoint behavior after range-change discard and settings/import robustness issues.

## 1.1b3 — Front-panel range control

- Added current autorange/fixed-range control, settling/discard behavior and front-panel range status.
- Added Keithley range-query/timing regressions.

## 1.1b2 — Hysteresis sweep beta

- Added optional forward/reverse Step and Adaptive sweeps without duplicating the turn point.
- Preserved hysteresis metadata through CSV import/export.

## 1.1b1 — Startup updater beta

- Added startup update checking and portable-update handoff.
- Added plot panning/hover readout, auto-open front panel and per-point Delay control.

## 1.0b1 — Beta baseline

- Consolidated HappyMeasure public naming and compatibility namespace.
- Hardened state/recovery/output-off behavior and core trace workflows.

## Earlier alpha history

See Git tags/history for the pre-beta architecture and hardware-validation transition.
