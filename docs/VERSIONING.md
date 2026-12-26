# Versioning policy

HappyMeasure separates normal development build numbering from an explicit human release freeze.

## Normal development builds

Outside a release freeze, the runtime/package version uses a PEP 440 beta serial such as:

```text
1.2b1
1.2b2
1.2b3
```

Every normal development commit increments the beta serial by exactly one relative to its first parent. `src/keith_ivt/version.py` and `pyproject.toml` must match in the same commit.

Keep the [update summary](WINDOWS_INSTALLER.md#prepare-a-signed-update) in sync with the runtime version. The desktop tests check the title and first paragraph.

CI checks each commit in the push or pull request range. For a newly pushed test branch it uses `origin/main` as the base. Manual CI checks the selected commit against its first parent.

## Release freeze

The human release owner may select a public identity before the final screenshot/package pass. While `tools/release/RELEASE_FREEZE_MARKER` exists, its value is the required runtime/package identity for every commit in that release-finalization window.

The historical Python-only freeze below predates desktop updates. For a current Windows release, use an identity that maps to desktop SemVer as described under [version files and checks](#version-files-and-checks).

```text
1.2b
```

Entering or changing a release freeze requires `[release-version]` in that commit message. Once a freeze is active, subsequent release-only commits preserve the exact frozen version; they do not increment a beta serial.

## Post-release transition

The freeze ends only after the release is published. The first post-release development commit removes `tools/release/RELEASE_FREEZE_MARKER` and resumes normal numbered beta development.

If the frozen public identity is not itself a numbered beta serial, the transition commit uses `[release-version]` once to bridge back to the development sequence. After the historical `v1.2b` release, development resumed at `1.2b1` and the next normal commit required `1.2b2`.

This override is a deliberate boundary transition, not permission to skip version increments during ordinary development.

## Published 1.2b baseline

- `v1.2b` was published on 2026-09-15 from commit `111337bb1aeb1927ab97922c616f767daf005a6e`.
- Both Windows portable release assets were produced by CI from that exact commit and independently re-downloaded with matching byte sizes and SHA-256 hashes.
- Development resumed at `1.2b1`. The published identity must never be reused.

## Published releases

- Never reuse a published tag/version for different source.
- Never replace a published artifact while pretending it is the same build.
- Build artifacts only from the exact commit selected for release.
- Record the selected tag/version and artifact hashes in the final GitHub Release record.

## Version files and checks

| Source | Required identity |
| --- | --- |
| `src/keith_ivt/version.py`, `pyproject.toml` | Python runtime and package, e.g. `1.2b25` |
| `desktop/package.json`, `desktop/package-lock.json` | Desktop SemVer, e.g. `1.2.0-beta.25`, including both the lock header and root package |
| `desktop/src-tauri/Cargo.toml`, `desktop/src-tauri/Cargo.lock` | Same SemVer for `happymeasure-desktop` |
| `tools/release/RELEASE_FREEZE_MARKER` | Explicit Python identity when a release freeze is active |

`tools/release/check_version_sequence.py` checks each commit's Python identity against its first parent and any freeze marker. The source suite checks desktop version consistency. The packaging and signing paths use `packaging/windows/version.mjs` to convert SemVer to the runtime label. A historical unnumbered beta such as `1.2b` has no mapping in the current desktop updater. Use a representable public identity for a signed update.
