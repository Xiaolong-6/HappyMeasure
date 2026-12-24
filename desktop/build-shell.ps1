# Build the embedded UI and the native host together. CI also transfers the
# compiled Rust tests so the packaging runner needs no second Cargo build.
param([switch]$StageForCI)
$ErrorActionPreference = 'Stop'

Push-Location -LiteralPath $PSScriptRoot
try {
    & npm.cmd run build
    if ($LASTEXITCODE) { throw "Desktop type check or frontend build failed." }
    $unitTests = @(Get-ChildItem -LiteralPath tests -File -Filter "*.test.mjs" | Sort-Object Name | ForEach-Object { $_.FullName })
    if (!$unitTests.Count) { throw "No desktop tests discovered." }
    & node --experimental-strip-types --test @unitTests
    if ($LASTEXITCODE) { throw "Desktop unit tests failed." }

    Set-Location -LiteralPath src-tauri
    cargo build --locked --release --target-dir target
    if ($LASTEXITCODE) { throw "Tauri shell build failed." }
    if ($StageForCI) {
        $messages = cargo test --locked --release --target-dir target --no-run --message-format=json
        if ($LASTEXITCODE) { throw 'Could not compile desktop tests.' }
        $binaries = @($messages | ForEach-Object { $_ | ConvertFrom-Json } | Where-Object {
            $_.reason -eq 'compiler-artifact' -and $_.profile.test -and
            $_.target.name -eq 'happymeasure-desktop' -and $_.executable
        })
        if ($binaries.Count -ne 1) { throw 'Expected a single desktop test executable.' }
        $out = Join-Path $PSScriptRoot 'test-results/native'
        New-Item -ItemType Directory -Force -Path $out | Out-Null
        Copy-Item -LiteralPath 'target/release/happymeasure-desktop.exe' -Destination "$out/HappyMeasure.exe"
        Copy-Item -LiteralPath $binaries[0].executable -Destination "$out/desktop-tests.exe"
        # Cache dependencies only. The next build must embed its own assets,
        # version and update public key even on an exact cache hit.
        cargo clean --release --target-dir target -p happymeasure-desktop
        if ($LASTEXITCODE) { throw 'Could not isolate cached dependencies.' }
    }
} finally { Pop-Location }
