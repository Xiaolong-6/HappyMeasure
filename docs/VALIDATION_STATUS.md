# Current Validation Status

The 1.2b25 desktop tests exercise the meter’s separate-window button, range requests from both views, canceling a selection, keyboard and context-menu reload suppression, and the fixed browser destinations in About. During continuous simulated acquisition the packaged WebView2 test must reject native Reload in each window before the close and recovery sequence. The manual publication gate checks a signed upgrade on a clean Windows profile and verifies a sample backup survives upgrade and removal.

The 1.2b24 [Windows installer](WINDOWS_INSTALLER.md) gate covers first install, a locked executable, replacement and removal. The update tests use simulated UI replies and disposable signing keys. They exercise offline and daily checks, explicit confirmation, stale versions, altered bytes, pending data, active acquisition and output uncertainty. A public release, Authenticode identity, real-instrument run and upgrade from a previous signed public installer are separate checks.

The 1.2b23 regression checks cover loss of the main display during Start or acquisition, malformed presets, pre-enable identity and wiring changes, rejected live ranges, Stop at the last read, classic unsaved results and update targeting. The serial changes require a fresh no-DUT check on the intended meter. A source test pass does not qualify the Windows package or physical output.

The 1.2b22 [contextual help](REACT_DESKTOP.md#read-a-control-hint) checks cover integration estimates, direction-dependent compliance, disabled actions and placement around the run controls. Chromium tests verify keyboard descriptions, dialog and panel hints, a narrow More menu and exactly one Stop request when Escape is pressed over a hint in the running main view. The isolated fixture checks that reading a hint does not connect or scan ports. Physical output and sampling behavior still need separate hardware validation.

The 1.2b21 desktop checks exercise lost Start and Stop messages, stalled polling, unsaved close review, damaged preferences and historical settings. The simulator and serial fakes cover identity changes, cancelled reads, protection rechecks, rejected setpoints and scheduled endpoints. Revalidate physical timing and output on the intended meter before connecting a device under test.

The 1.2b20 [Windows build](WINDOWS_PORTABLE_BUILD.md#desktop-icon) checks the desktop icon against the React artwork and verifies all sizes in both executables. The checks do not inspect a user's pinned shortcuts or shell icon cache.

The [React preview](REACT_DESKTOP.md) adds a separate measurement process, native shell and presentation layer. The Windows build runs the instrument simulator through Playwright and checks the packaged pipe handshake. The two-window WebView2 probe must start a continuous simulated acquisition, reject closure when the backup directory is blocked, retry after the obstruction is removed, write and verify both a recovery CSV and a separate native CSV export, then close cleanly. The Chromium suite independently verifies canceled and successful Save As behavior with the test file adapter. It also checks duplicate imports, a classic configuration fixture, a zero-point stop, dual source drafts, compact plots and panel controls. The desktop guide defines these gates.

The 1.2b19 connection checks use `desktop/tests/connection-workflows.mjs` to exercise first launch, remembered targets and target changes with simulated or mocked devices. The simulator also runs through the Python stdio bridge. Python fake-serial tests check identity matching, missing identifiers, output-off verification and the separate physical Start confirmation. These tests provide no real-instrument evidence. See [hardware validation](HARDWARE_VALIDATION_PROTOCOL.md).

The 1.2b18 checks distinguish a hidden CSV target from the plotted series and verify that editing draft wiring through the footer does not relabel the recorded trace. A cursor regression holds the next animation frame while a trace is hidden and the first pin is placed. Both pins must belong to the remaining curve.

The 1.2b17 workflow exercises a second program beside previously recorded data, including invalid edits, resizing, retained zoom and A/B selection, plot export and transition back to acquisition. The tests cover keyboard setup, pasted segments, trace search, signed cursor readings and display-only Time statistics. Verify the same scenarios at the operator's display scale before deployment.

The 1.2b16 interface checks cover source preview navigation, single-sample holds, invalid drafts, Adaptive row editing, recent versus lifetime sample intervals, linked plot and trace selection, and scoped exports. The interval display uses existing sample timestamps. These checks do not establish instrument sampling accuracy.

The 1.2b15 package gate adds a million-row import and export inside the packaged WebView2 host. It checks every source, reading and timestamp in memory, then counts the exported rows. The [endurance tool](ENGINE_ENDURANCE.md) distinguishes wall-clock simulator acquisition from accelerated data-volume checks. Neither test runs a physical meter. The hardware diagnostic summary covers communication and output-off checks only.

The 1.2b14 preview adds simulator checks for draft reuse and comparison, A/B selection, held zoom, monitor controls and storage feedback. [Endurance checks](ENGINE_ENDURANCE.md) cover repeated starts and stops, synthetic CSV scale and timed acquisition. A short simulated run cannot establish overnight reliability or physical sample timing.

The Python suite uses injected serial faults for output commands and timing. Physical hardware, output-off latency, arbitrary legacy files, the native save dialog and startup on an end-user machine still require independent checks. The 1.2b13 changes affect serial framing, protection readback, shutdown ordering and host timestamps. Prior hardware results do not qualify this branch. Repeat the relevant no-DUT validation before release.

This file records validation scope for the current development HEAD. The authoritative automated result is the GitHub Actions status for the exact commit; published-release evidence must not be copied forward as though it automatically validates newer source.

## Current development decision

HappyMeasure **v1.2b** was published and independently verified from commit `111337bb1aeb1927ab97922c616f767daf005a6e` on 2026-09-15. The [1.2b25 Windows update](https://github.com/Xiaolong-6/HappyMeasure/releases/tag/v1.2b25) passed its upgrade and download checks. Development continues at **1.2b26** with no active release freeze.

The current tree retires the former desktop Map Reconstruction application from HappyMeasure. Browser Map Reconstruction is now maintained and deployed independently through `Xiaolong-6/HM-Map-Reconstruction`.

## Automated source gate

Required on current development commits and again for any future release candidate:

- Windows Python 3.11/3.12/3.13/3.14: compileall, Black, Ruff, mypy and core pytest;
- Python 3.14 configured core coverage `>=95%`;
- commit-by-commit version-policy check;
- repository privacy regression preventing workstation-specific home paths and known real instrument serial identifiers from returning;
- version/namespace/settings/export/safety regressions;
- static project-hub validation for Pages-related changes.

A green source gate validates source behavior only. Package readiness additionally requires the package job below.

## Real-hardware evidence retained from the v1.2b baseline

A real **Keithley MODEL 2401** no-DUT session on Windows passed the release smoke path with the instrument configured at the operator-selected serial settings. The physical serial number is intentionally not stored in the repository.

Verified scope included:

- explicit serial preflight;
- `OUTPUT OFF` command and `:OUTP? -> 0` verification;
- valid MODEL 2401 `*IDN?` response;
- no-DUT 0 V runs;
- Standard acquisition;
- Fast fixed-range acquisition;
- Fast Auto-range acquisition;
- pause/resume without catch-up behavior;
- Stop followed by immediate restart;
- SCPI ordering / no unintended hot-path range polling;
- output-off cleanup after the exercised cases.

No passive-load resistor test was performed in that session. Therefore the repository must **not** claim quantitative source/readback accuracy, calibrated resistance accuracy, arbitrary DUT validation, or physical validation of every supported 2400-family model. This evidence may be retained across later commits only while hardware I/O, source-output safety, acquisition sequencing and cleanup behavior remain materially unchanged.

## Automated Windows package gate

The [parallel Windows build](WINDOWS_PORTABLE_BUILD.md#ci-package-gate) runs core pytest once per Python version. Python 3.12 includes desktop coverage and 3.14 includes core coverage. The React Windows build discovers every `desktop/tests/*.test.mjs` file, including the instrument profile suite. The separate `tools/release/desktop-coverage.ini` check combines line and branch coverage. It requires at least 90% for the engine alone and 90% for the engine, CSV importer and Adaptive Logic together. The original 95% core line coverage gate remains in force.

On pushes to `main` or a `test/windows/**` branch, `Windows portable package smoke (Python 3.12)` runs after the source gates. Test branches produce a temporary Actions artifact for bench testing without creating a tag, GitHub Release or Pages deployment. For the exact commit the job:

1. assembles the fresh application and simulator evidence from the same workflow run;
2. audits package structure and release contents;
3. rejects tracked/private workstation identifiers in packaged text;
4. rejects runtime logs/test/build/hardware-smoke debris;
5. smoke-launches the frozen HappyMeasure executable; and
6. tests installation and a disposable signature before uploading the installer, audited ZIP and `release-artifacts.json` containing both SHA-256 digests and sizes.

A package job from an older commit is not evidence for a newer commit. Release artifacts must come from the exact commit that is tagged and published.

## Screenshot/documentation gate

The three active README screenshots under `docs/screenshots/` document the HappyMeasure desktop UI. If visible UI changes before a future release, refresh the affected captures from the exact final source candidate and review them before publication. Captures must not expose usernames, workstation paths, instrument serial numbers or unrelated desktop content.

## Status vocabulary

- **SOURCE READY** — automated source/version/privacy gates pass on the exact commit.
- **PACKAGE READY** — source gate plus the Windows portable package build/audit/smoke job passes on the exact commit.
- **2401 NO-DUT VERIFIED** — the recorded communication/control/safety smoke above passed; this is deliberately narrower than analog/DUT validation.
- **RELEASE CANDIDATE READY** — SOURCE READY + PACKAGE READY + approved current release screenshots/documentation.
- **RELEASED** — the selected commit/tag/release/artifacts were published and post-release download/update checks passed.

Published `v1.2b` satisfies **RELEASED** for its historical two-artifact package set. The Windows update channel carries the signed installer, detached signature and manifest alongside the portable ZIP and hashes.
