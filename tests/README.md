# Test suite ownership

The suite has two explicit owners:

```text
tests/
  happymeasure/        HappyMeasure (`keith_ivt` / public `happymeasure`) behavior
  common/              repository-wide release/build/namespace contracts
  conftest.py          shared test bootstrap only
  run_full_validation.py
  README.md
```

`common/` is intentionally narrow. It is for repository-level packaging, launchers, versioning, namespace/documentation/release integrity, and shared build infrastructure; it is not a miscellaneous bucket.

Browser Map Reconstruction and IV Fitter have independent test suites in their own repositories.

## Test quality rules

- Prefer observable behavior and public/semi-public contracts over Python source-text matching.
- Do not assert comments, private helper names, exact import structure, or arbitrary widget implementation details unless the text/script itself is the supported artifact.
- A regression belongs with the subsystem it protects. Do not create `legacy`, `followup`, `handoff`, `closeout`, `polish`, `quick_fix`, or `extra coverage` bucket files.
- Keep one canonical owner for each behavior; delete weaker duplicate coverage.
- UI smoke tests may be environment-gated, but source grep is not a substitute for exercising the UI lifecycle.
- Real hardware remains a separate bench gate and must never be implied by a passing software-only suite.

## Python suite

```powershell
python -m pip install -e ".[dev]"
python tests\run_full_validation.py
```

The Python runner compiles source and tests and runs the two domains together with core coverage. Add `--separate-domains` to run each separately before the combined gate. Use [validation status](../docs/VALIDATION_STATUS.md) for matrix versions, lint, type checking and coverage thresholds.

Include the launcher and historical file compatibility tests in the Python gate. Use temporary storage for recovery and migration checks. Keep measurement regressions at the engine, service or driver boundary even after a UI is retired.

## React and native Windows

Follow [desktop tests](../docs/REACT_DESKTOP.md#test-and-reproduce) for TypeScript, unit tests and Chromium with the Python simulator. From `desktop/`, `npm test` runs both the workflow and acquisition passes. Run `npm run visual` separately for the [visual checks](../docs/UI_VISUAL_CHECKLIST.md). CI runs all three passes in parallel with separate storage. The Node unit tests and native Rust tests run separately. Use the [Windows build](../docs/WINDOWS_PORTABLE_BUILD.md) for Rust, packaged WebView2, native CSV and recovery probes. Test actual installation and upgrades on a disposable profile per the [installer guide](../docs/WINDOWS_INSTALLER.md).

## Hardware gate before release

Check the [release checklist](../docs/RELEASE_CHECKLIST.md#4-hardware-evidence) for the hardware paths affected by the change. Follow the [hardware validation protocol](../docs/HARDWARE_VALIDATION_PROTOCOL.md) in stages. Record no-DUT results separately from any later passive-load or DUT checks. Confirm physical Output OFF after the required completion/Stop/error/disconnect paths.
