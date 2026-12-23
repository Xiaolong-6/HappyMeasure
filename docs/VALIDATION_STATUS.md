# Current Validation Status

This file records validation scope for the current development HEAD. The authoritative automated result is the GitHub Actions status for the exact commit; published-release evidence must not be copied forward as though it automatically validates newer source.

## Current development decision

HappyMeasure **v1.2b** was published and independently verified from commit `111337bb1aeb1927ab97922c616f767daf005a6e` on 2026-09-15. Development has resumed at **1.2b5** with no active release freeze.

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

## TIME Fast acquisition process

The 1.2b5 desktop changes meter ownership and control delivery. Its current evidence is limited to simulation. Before release, repeat the relevant [no-DUT checks](HARDWARE_VALIDATION_PROTOCOL.md) through the desktop process path with an operator-confirmed setup.

One Windows Python 3.12 [timing simulator](TIME_FAST_TIMING.md) comparison used 90 seconds per case, 0 V, 0.1 NPLC, Auto markers, a 5,000-point window and 250 ms refresh. All CSV rows matched the result at export precision with strictly increasing elapsed times.

| Case | CSV rows | Live frames | Median interval | P99 interval | Maximum interval |
| --- | ---: | ---: | ---: | ---: | ---: |
| Live plot | 10,497 | 284 | 8.513 ms | 9.194 ms | 31.221 ms |
| Hidden plot | 10,516 | 0 | 8.512 ms | 9.094 ms | 19.799 ms |

During a separate two-second Tk stall the monitor received 233 readings. The simulator also exercised Pause, Resume, Stop, immediate restart and safe close. These observations describe one host and do not establish timing thresholds.

## TIME Fast preview bench scope

The following measurements cover the earlier 1.2b4 rendering change with threaded acquisition.

A Windows source comparison on one open-terminal MODEL 2401 used 0 V, 10 mA compliance, 0.1 NPLC, autorange and 57,600 baud. The default live Time view used Last N points 5,000, Auto markers and 250 ms refresh. Each 90 s run used continuous TIME Fast with a bounded stop. All recorded readings matched the resulting CSV rows. The display window did not limit the saved trace.

| Case | CSV rows | P99 interval | Maximum interval | Intervals over 100 ms |
| --- | ---: | ---: | ---: | ---: |
| 1.2b3 live plot | 5,443 | 137.20 ms | 450.91 ms | 119 |
| Background rendering | 10,913 | 17.95 ms | 42.84 ms | 0 |
| Hidden plot control | 11,111 | 9.66 ms | 14.71 ms | 0 |

A separate default 10 s run with background rendering recorded 1,252 points and 19 live frames. A separate Pause, Resume and Stop exercise confirmed output-off by instrument readback. The intentional pause is excluded from the continuous timing comparison. These observations cover the source preview change on a single setup. They cannot establish deterministic sampling or validate the packaged executable. [TIME Fast timing](TIME_FAST_TIMING.md) describes the simulation and remaining work.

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

On pushes to `main` or a `test/windows/**` branch, `Windows portable package smoke (Python 3.12)` runs after the source gates. Test branches produce a temporary Actions artifact for bench testing without creating a tag, GitHub Release or Pages deployment. For the exact commit the job:

1. clean-builds the HappyMeasure portable application;
2. audits package structure and release contents;
3. rejects tracked/private workstation identifiers in packaged text;
4. rejects runtime logs/test/build/hardware-smoke debris;
5. smoke-launches the frozen HappyMeasure executable; and
6. emits the audited ZIP plus `release-artifacts.json` containing SHA-256 and size data.

A package job from an older commit is not evidence for a newer commit. Release artifacts must come from the exact commit that is tagged and published.

## Screenshot/documentation gate

The three active README screenshots under `docs/screenshots/` document the HappyMeasure desktop UI. If visible UI changes before a future release, refresh the affected captures from the exact final source candidate and review them before publication. Captures must not expose usernames, workstation paths, instrument serial numbers or unrelated desktop content.

## Status vocabulary

- **SOURCE READY** — automated source/version/privacy gates pass on the exact commit.
- **PACKAGE READY** — source gate plus the Windows portable package build/audit/smoke job passes on the exact commit.
- **2401 NO-DUT VERIFIED** — the recorded communication/control/safety smoke above passed; this is deliberately narrower than analog/DUT validation.
- **RELEASE CANDIDATE READY** — SOURCE READY + PACKAGE READY + approved current release screenshots/documentation.
- **RELEASED** — the selected commit/tag/release/artifacts were published and post-release download/update checks passed.

Published `v1.2b` satisfies **RELEASED** for its historical two-artifact package set. Future releases from the current tree contain the HappyMeasure desktop portable artifact only.
