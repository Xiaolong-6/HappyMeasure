# AGENTS.md

## Project

HappyMeasure is hardware-facing measurement software. Changes must prioritize measurement correctness, operator safety, recoverability and regression resistance over code simplification.

The public namespace is `happymeasure`. The historical internal/compatibility namespace is `keith_ivt`; do not rename it opportunistically.

The repository owns the HappyMeasure desktop measurement application and its static project hub. Browser analysis tools such as Map Reconstruction and IV Fitter are separate repositories and must not be reintroduced here as bundled desktop applications.

## Read first

For non-trivial work, read the owner documents relevant to the change:

- `docs/ARCHITECTURE_CURRENT.md`
- `docs/STATE_MACHINE.md`
- `docs/VALIDATION_STATUS.md`
- `docs/RELEASE_CHECKLIST.md`
- `docs/VERSIONING.md`
- `docs/ERROR_RECOVERY.md`
- `docs/HARDWARE_VALIDATION_PROTOCOL.md`
- `docs/README.md`
- `CONTRIBUTING.md`

Do not create chronological agent diaries. Put stable contracts in owner documents, release history in the changelog/release record, and current gate semantics in `VALIDATION_STATUS.md`.

## Desktop interface changes

Before creating or modifying a desktop screen, read [DESIGN.md](DESIGN.md) and use the repository [frontend review workflow](.agents/skills/happymeasure-frontend/SKILL.md). Reuse shared components and tokens. Render and inspect the affected views in both themes at compact and wide sizes, correct defects and rerun the checks. Record any unavailable native or hardware checks separately.

## Architecture boundaries

Keep these ownership boundaries intact unless the task explicitly requires an architectural change:

- `desktop/src/` owns React drafts, controls, plots and bounded polling. Display state cannot replace acquired data.
- `desktop/src-tauri/src/` owns native windows, engine lifetime and transport, file dialogs and signed update checks.
- `src/happymeasure/engine/` owns the React desktop session, request validation, worker, full-resolution results and recovery.
- `desktop/src/draft.ts` separates Device and Comment from the program. Program and routing changes invalidate the preview. Start validates the full current snapshot in the engine.
- `src/happymeasure/engine/tools.py` validates explicit imports of old settings and presets. Preserve the original files and the active instrument profile.
- `src/keith_ivt/core/sweep_runner.py`: measurement execution/timing.
- `src/keith_ivt/services/measurement_service.py`: driver/service boundary.
- `src/keith_ivt/models.py`: sweep configuration/value generation/validation.
- `src/keith_ivt/data/dataset_store.py`: authoritative trace registry.
- `web/`: static project hub only; scientific analysis implementations live in their dedicated repositories.

## Safety invariants

1. Validate before enabling output whenever possible.
2. Runtime measurement failures must attempt a safe output state.
3. Do not remove/weaken `finally` / `output_off()` paths.
4. User Stop must shut down output even if normal completion may leave it enabled.
5. Recoverable errors must not require restarting HappyMeasure.
6. Pause/Stop must remain responsive during fast acquisition.
7. Keep polling bounded and independent of rendering. Drain all terminal samples through the final count.
8. Start from a validated, immutable configuration. Keep output under measurement control, including Time with Run until stopped. Do not add a standalone manual-output mode.
9. Display reduction/windowing must never truncate saved scientific data.
10. Simulator/CI success is never proof of real-hardware compatibility.
11. GUI Detect COM must not guess baud rates or send SCPI.

## Tests

For each bug fix, reproduce the failure where practical, fix the root cause, run focused tests and then the broader gate appropriate to the touched boundary.

A release candidate requires the source suite, package smoke gate and any hardware evidence required by `docs/RELEASE_CHECKLIST.md`.

Do not weaken coverage thresholds or delete meaningful regressions merely to make CI green.

## Documentation and privacy

Every code change must consider documentation. Use `docs/README.md` to find the owner document. Avoid duplicating the same procedure into multiple files.

Never commit workstation-specific absolute home paths, local usernames, private local directory layouts, or physical instrument serial numbers. Use relative paths, environment variables or clearly synthetic identifiers in tests/examples.

## Version discipline

Every normal development commit increments the internal beta serial by exactly one relative to its first parent. Keep `src/keith_ivt/version.py`, `pyproject.toml`, both desktop manifests and both locks consistent. Follow `docs/VERSIONING.md` for the explicit human release freeze exception. This applies to code, tests and documentation-only commits. CI enforces the sequence across the whole pushed/PR commit range.

The final public release version/tag is selected by a human after the release audit. Internal build numbering is not itself the public release decision.

## Git workflow

Unless explicitly instructed otherwise:

- work on a dedicated branch;
- do not merge into `main`;
- keep commits focused;
- bump the internal build version in every commit;
- report branch, commit SHA, changed files, tests and remaining risks.
