# Windows installation

Use the x64 installer on a Windows machine with the Microsoft Edge WebView2 Runtime. It installs the desktop and its measurement engine for the current Windows user. No system Python or administrator account is required.

## Install, upgrade and remove

1. Close HappyMeasure after confirming output is off and saving any outstanding traces.
2. Run `HappyMeasure-<version>-windows-x64-setup.exe`. The destination is `%LOCALAPPDATA%\Programs\HappyMeasure`. A Start menu entry is created. The finish page offers a desktop shortcut.
3. Launch **HappyMeasure**. Do not start the measurement engine separately. The installed copy has an `installed.flag` file next to the executable. Leave the portable copy unchanged.
4. To remove the installed copy, close the application and choose **HappyMeasure** in Windows **Settings → Apps → Installed apps**. Saved CSV files, automatic backups under `%LOCALAPPDATA%\HappyMeasure\backups` and WebView preferences are outside the installed payload. Removal leaves those data in place.

Keep personal files and edited examples outside the program directory. A new build replaces the bundled examples. Keep earlier configuration files separately and follow [settings migration](SETTINGS_COMPATIBILITY.md) to review them. During an upgrade, files outside the new package list stay in the previous directory under a temporary sibling of the installation. Keep these remnants until you have checked their contents.

For an instrument, follow [First serial connection](REACT_DESKTOP.md#first-serial-connection). Setup bundles pySerial. Windows must recognize the serial port, and some USB-to-RS-232 adapters need a separate driver.

Use [About → Check for updates](REACT_DESKTOP.md#check-for-updates) to request a fresh check. **Last feed version** can show an earlier successful response. Automatic checks run while idle and leave installation to the user.

## Installer contract

The in-app handoff uses `/UPDATE`. The installer verifies the current user's registered installation and its marker, waits up to 30 seconds for the main and engine executables to become writable and never kills either process. A successful update reopens the desktop. An explicit `/S` suppresses prompts and relaunch for unattended checks. An upgrade requires a verified existing installation. A normal first installation refuses an occupied, unrecognized directory.

Setup takes an exclusive, delete-on-close file lock beside the installation, extracts into a sibling directory and swaps entire directories on the same volume. This keeps obsolete binaries out of the active installation. A failed replacement or registration attempts to restore the previous directory. If Windows also blocks that rename, setup reports the location of the previous copy. Preserve it and resolve the file lock before trying again. Uninstall and cleanup use a list compiled from the build. They refuse directory links in the cleanup paths and avoid recursive deletion.

## Build and verification

Build the Windows portable package and run the [separate package audit](WINDOWS_PORTABLE_BUILD.md#automated-package-audit) to generate `dist\release-artifacts.json`. Install NSIS 3 with the standard System plugin in the default location or on PATH. From the repository root in PowerShell, use the same runtime version as the underlying build.

```powershell
$version = (Get-Content -Raw dist\release-artifacts.json | ConvertFrom-Json).version
.\packaging\windows\Build-Installer.ps1 -Version $version
```

The installer wraps the complete `dist\HappyMeasure` directory and adds the install marker and uninstaller. Building it alone neither signs nor publishes the executable.

On a disposable Windows profile with no previous HappyMeasure installation, run the following check.

```powershell
.\packaging\windows\Test-Installer.ps1 -Version $version
```

This checks installed file hashes, the Start menu and uninstall registration, engine startup, refusal while either executable is locked, replacement by a second installation and preservation of an unrelated file on uninstall. The second install reuses the candidate installer with a changed installed file to prove replacement. This tests the local handoff independently of any public release or physical instrument.

After the audit and installer build, run the local Rust suite and disposable signature check from the repository root with `node packaging/windows/prepare-update.mjs --test`. This uses a temporary key and produces no publishable signature.

## Configure the publisher once

Use one long-lived Tauri signing key for desktop updates. This key is independent of Windows Authenticode. Keep an encrypted backup in a publisher-controlled vault. Never commit the private key, its password or a generated update bundle.

1. On a trusted release machine, run `npm ci` in `desktop`. Choose a new path outside the repository. Generate an encrypted key with the pinned CLI and store the password in the vault.

   ```powershell
   New-Item -ItemType Directory -Force "$HOME\.tauri" | Out-Null
   .\node_modules\.bin\tauri.cmd signer generate -w "$HOME\.tauri\HappyMeasure.key"
   ```

2. Copy the full text of `HappyMeasure.key.pub` to the GitHub Actions repository **variable** `TAURI_SIGNING_PUBLIC_KEY`. Local Windows builders must set that environment variable before compiling the desktop.
3. For manual signed builds in GitHub Actions, configure the matching private key file contents and password as **secrets** `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. Limit access to trusted release maintainers. To retain the private key offline, use the local signing path below instead.
4. Distribute the first verified installer containing the public key manually. Builds without a pinned public key support notifications and a manual download only. An installed copy never learns a new key from a network response. Losing the signing key requires manual installation of a new trusted build.

## Prepare a signed update

Start the repository file `docs/RELEASE_NOTES_NEXT.md` with `# HappyMeasure <runtime version>` or the same title followed by ` · development`. Write a short plain-text paragraph before the first section. This paragraph supplies both the in-app summary and the GitHub release introduction. The build rejects a stale version, a missing paragraph, a section heading in its place or a summary over 500 characters. A deliberate `HAPPYMEASURE_UPDATE_NOTES` override must be a nonempty single line within the same limit. The publishing check validates the candidate manifest again.

An ordinary push to `main` builds candidates with the configured public key and uses a disposable key pair only for the signature test. It never uses the production signing secret, creates a tag or publishes a release. The single update feed is `https://github.com/Xiaolong-6/HappyMeasure/releases/latest/download/latest.json`.

A manual signing request on **main** reuses the successful push for that exact commit. If the build is still running, the request waits for up to 20 minutes. If the build failed or the 14-day artifacts have expired, rerun the original push build for that commit and review it again. A new manual build without signing options is useful for benchmarking but cannot replace the main push as the source for signing.

To check the workflow without using the private key, enable **Check signing inputs only**. This option takes precedence over signing. It validates the source run, both hashes, the signing CLI and the retrieved engine without generating release files.

1. Complete the [release checklist](RELEASE_CHECKLIST.md) at the intended commit. For a signed candidate, use **Actions → CI → Run workflow**, select **main** and enable **Prepare signed files for review**. Alternatively build and test locally, set `TAURI_SIGNING_PRIVATE_KEY_PATH` to the private key path and supply `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` through a secure environment. From the repository root run `node packaging/windows/prepare-update.mjs`. No publishing credentials are needed.
2. The helper uses the pinned Tauri CLI to sign the final installer with the Cargo and npm version in its trusted comment. CI passes the private key only to the signing step. A separate step uses the matching desktop from the verified ZIP to check the signed candidate against its embedded key before upload. The local helper verifies it before copying the signed files. If using Authenticode, complete executable and installer signing before preparing the detached signature. Rebuilding or modifying the installer requires a fresh signature.
3. Inspect the `windows-setup-<commit>` artifact. Confirm the three files belong together. The public tag uses the runtime version, for example `v1.2b24`. The manifest uses SemVer, for example `1.2.0-beta.24`, and the platform key `windows-x86_64`. Keep the exact installer name and repository URL in the manifest.
4. For the [publication workflow](#publish-an-approved-update), confirm that the same signed CI run also contains `windows-portable-<commit>` with the portable ZIP and `release-artifacts.json`. The workflow requires a signed CI run ID. Local signing prepares files for offline verification and cannot supply that ID. Only a published release marked **Latest** advances the feed.
5. On a disposable Windows profile, verify the previously installed build sees the approved release and can defer or install it. Verify the restarted version, saved presets, exports and recovery copies. A downloaded installer with a bad signature or version mismatch must never launch.

## Publish an approved update

Ordinary CI and the manual signing build have read-only access. Only use **Actions → Publish Windows update** on **main** after the release owner has approved that exact candidate. Enter the runtime `version` without a leading v and the signed CI run ID (`signed_run`) from the Actions URL. Leave **Previous signed CI run ID** (`previous_run`) blank to test against the current Latest installer. Keep that release available throughout verification. For the first update, specify the signed build that users already installed.

The Windows job checks provenance, versions, manifest and both package digests. It installs the previous version, applies the new installer in update mode, verifies the two signed bundles using their respective desktops, tests the engines and checks that a sample backup survives the upgrade and uninstall. Look for `HM_UPGRADE_OK` in the Windows log. A separate job with release write access publishes six files together — the installer, its `.sig`, `latest.json`, the portable ZIP, `release-artifacts.json` and `SHA256SUMS.txt`. It checks that main has not moved and tags the approved commit as Latest. It downloads and compares every public asset byte for byte, checks the hashes and reports `HM_PUBLIC_UPDATE_OK` once the Latest feed matches the reviewed manifest. If the post-publication check fails, inspect the existing release before taking further action. Never overwrite an existing version.
