# Current validation status

Use the GitHub Actions results for the exact commit under review. Older builds establish historical evidence only.

## Scope of 1.2b41

This version adds first-connection guidance, Windows COM port descriptions and clearer serial errors. The eight standard-series profiles have simulated serial tests. A fresh no-DUT check is pending for MODEL 2401 and each additional model needs its own physical evidence. Check Device Manager, adapter installation and native Windows scaling separately on the intended PC. The regular CI suite does not include an eight-hour run.

Use the [CI runs](https://github.com/Xiaolong-6/HappyMeasure/actions/workflows/ci.yml) for build results and [publication runs](https://github.com/Xiaolong-6/HappyMeasure/actions/workflows/publish.yml) for upgrade and download verification. Match the commit and version before using either as evidence.

## Earlier publication evidence

| Source | Windows verification |
| --- | --- |
| [1.2b40](https://github.com/Xiaolong-6/HappyMeasure/tree/v1.2b40) | [Upgrade from 1.2b37 and publication](https://github.com/Xiaolong-6/HappyMeasure/actions/runs/51917519407) |
| [1.2b37](https://github.com/Xiaolong-6/HappyMeasure/tree/v1.2b37) | [Upgrade from 1.2b35](https://github.com/Xiaolong-6/HappyMeasure/actions/runs/51804721699) |
| [1.2b33](https://github.com/Xiaolong-6/HappyMeasure/tree/v1.2b33) | [Upgrade verification](https://github.com/Xiaolong-6/HappyMeasure/actions/runs/51747848962) |
| [1.2b29](https://github.com/Xiaolong-6/HappyMeasure/tree/v1.2b29) | [Signed upgrade from 1.2b25 and public download checks](https://github.com/Xiaolong-6/HappyMeasure/actions/runs/51607838328) |
| [1.2b](https://github.com/Xiaolong-6/HappyMeasure/commit/111337bb1aeb1927ab97922c616f767daf005a6e) | Published and independently verified on 2026-09-15. See the historical hardware evidence below. |

The [last Classic source](https://github.com/Xiaolong-6/HappyMeasure/tree/archive/classic-1.2b28) at `3b6d50e` passed the Windows package gate before archival. That source snapshot does not change the update feed. The supported Windows desktop uses React, Tauri and the Python engine.

## Automated gates

| Scope | How to check | Passing evidence |
| --- | --- | --- |
| Identity and privacy | `python tools/release/check_version_sequence.py --base HEAD^ --head HEAD` and the Python suite | Consistent Python and desktop versions. CI checks the full push or PR range and rejects private paths and serial identifiers. |
| Source | `python tests/run_full_validation.py` and [release checks](RELEASE_CHECKLIST.md) | Windows Python 3.11–3.14 compile, Black, Ruff, mypy and pytest. Each interpreter runs the combined suite once in CI. Python 3.14 requires **95%** core line coverage. |
| Desktop Python | `desktop/test-coverage.ps1` | Python 3.12 line and branch coverage of at least **90%** for the engine and **90%** for engine, CSV importer and Adaptive Logic together. |
| React and Tauri | [Desktop tests](REACT_DESKTOP.md#test-and-reproduce) and [Windows build](WINDOWS_PORTABLE_BUILD.md#ci-package-gate) | TypeScript, Vite, all `desktop/tests/*.test.mjs`, locked Rust build and compiled native tests. |
| Simulator | `node tests/desktop.mjs --workflows`, `node tests/desktop.mjs` and `npm run visual` from `desktop/` | Separate workflow, acquisition and visual passes. Review the visual matrix and hint inventory separately from the packaged screenshots and timing data. |
| Windows package | **Windows portable package smoke (Python 3.12)** | Same-run shell, simulator evidence and fresh engine. Native probes, privacy and content audit, packaged EXE launch, installation and disposable signature checks. `release-artifacts.json` records ZIP and installer hashes and sizes. |
| Update | [Installer checks](WINDOWS_INSTALLER.md#prepare-a-signed-update) | Reuse a successful main push for the same commit. Check both digests. A separate approved publication tests upgrade, backup survival, removal and the public feed. |
| Static hub | `python tools/web/check_static_site.py` | Pages links and assets. Map Reconstruction and IV Fitter have independent test suites. |

The full Windows build runs on pushes to `main` and `test/windows/**`. Pull requests run source and version gates. A test branch creates temporary artifacts only. A passing build cannot by itself authorize publication.

## What the tests cover

- **First connection.** Simulated serial and browser tests cover optional adapter descriptions, verification errors, absent ports and fixed shortcuts. Native command tests check paths and arguments without launching Device Manager or a browser. Follow the [manual Windows checks](MANUAL_SMOKE_TESTS.md#first-connection-on-windows) separately.
- **Controls and safety.** The simulator and serial fakes cover identity changes, output-off checks, wiring and protection readback, rejected setpoints and ranges, cancelled reads, Stop at the last reading, pre-enable pauses and shutdown. Tests also cover lost Start, Stop and poll messages, damaged preferences and historical settings.
- **Display and data.** Check instrument setup, keyboard and pointer hints, disabled actions, compact More, separate meter controls, rejected reloads, Adaptive editing, preview, invalid input, trace selection, pinned cursors, held zoom, hidden-trace exports and duplicate imports. A valid Device or Comment edit, including +1, keeps the preview, Ready indication and Start eligibility stable. A new run must contain the updated labels. Previous records must survive edits to the next draft. The workflow tests cover canceled and successful saves with a test file adapter.
- **Plot workspace.** Exercise Focus and return with the same canvas, held axes, A/B readings and editor. Check Ctrl+F, live Stop and the expanded legend. Measure the Step input bounds at 800 × 600 before focusing fields, including 125% text with More open. Test small signals, near-constant offsets, logarithmic ticks, overlapping paths, shared sample identity, manual limits, pause breaks and measured-only PNG, SVG and PDF export.
- **Menu tools.** Verify finite preset counts and comparisons, rename, copy, delete confirmation, recovery filters, read-only preview and batch duplicates. Check legacy text alongside structured events, repeated trace numbers across sessions, filtered export and clear confirmation. Test dense Time traces with extrema in one pixel and cursors on samples omitted from the drawing.
- **Acquisition.** The [TIME Fast procedure](REACT_DESKTOP.md#test-and-reproduce) compares engine, UI and CSV through visible and hidden plots and a stalled renderer. Report timing gaps separately from missing rows. [Endurance checks](ENGINE_ENDURANCE.md) separate real elapsed simulator time from accelerated volume tests.
- **Windows integration.** Check the embedded icon frames, pipe handshake, million-row import and CSV export, native SVG and PDF saves of the same trace, two WebViews during live acquisition, reload suppression, blocked backup on close, retry and recovery CSV. The update tests cover offline checks, consent, altered bytes, wrong versions, outstanding data and uncertain output.
- **Independent checks.** Exercise the actual Windows file picker, scaling, pinned shortcut icons, startup and normal close on the intended PC. A simulated session cannot establish overnight reliability, physical sampling accuracy or output-off latency. Update verification does not confer Windows Authenticode identity.

## Real-hardware evidence retained from the v1.2b baseline

A real **Keithley MODEL 2401** no-DUT session on Windows passed the release smoke path with the instrument configured at the operator-selected serial settings. The physical serial number is intentionally not stored in the repository.

The session covered the following checks.

- explicit serial preflight;
- valid MODEL 2401 `*IDN?` response;
- `OUTPUT OFF` command and `:OUTP? -> 0` verification;
- no-DUT 0 V runs;
- Standard acquisition;
- Fast fixed-range acquisition;
- Fast Auto-range acquisition;
- pause/resume without catch-up behavior;
- Stop followed by immediate restart;
- SCPI ordering / no unintended hot-path range polling;
- output-off cleanup after the exercised cases.

No passive-load resistor test was performed in that session. Therefore the repository must **not** claim quantitative source/readback accuracy, calibrated resistance accuracy, arbitrary DUT validation, or physical validation of every supported 2400-family model. The desktop and serial changes since then require a fresh no-DUT check on the intended meter. Follow the [hardware protocol](HARDWARE_VALIDATION_PROTOCOL.md).

## Screenshot and documentation gate

Review the three React README images against the packaged UI on the final candidate. Follow the [release checklist](RELEASE_CHECKLIST.md) for staging and privacy review.

## Status vocabulary

- **SOURCE READY** — automated source/version/privacy gates pass on the exact commit.
- **PACKAGE READY** — source gate plus the Windows portable package build/audit/smoke job passes on the exact commit.
- **2401 NO-DUT VERIFIED** — the recorded communication, control and cleanup checks passed for the identified build only.
- **RELEASE CANDIDATE READY** — source and package gates passed, screenshots and documentation approved, and any required hardware evidence recorded.
- **RELEASED** — the selected commit/tag/release/artifacts were published and post-release download/update checks passed.

Published `v1.2b` satisfies **RELEASED** for its historical two-artifact package set. The Windows update channel carries the signed installer, detached signature and manifest alongside the portable ZIP and hashes.
