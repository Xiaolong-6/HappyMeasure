# Called by tools/build/Build_Portable_Windows_App.ps1 in its build venv.
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot

Push-Location -LiteralPath $PSScriptRoot
try {
    & npm.cmd ci
    if ($LASTEXITCODE) { throw "Desktop dependency install failed." }
    & npm.cmd run build
    if ($LASTEXITCODE) { throw "Desktop type check or frontend build failed." }

    $unitTests = @(Get-ChildItem -LiteralPath tests -File -Filter "*.test.mjs" | Sort-Object Name | ForEach-Object { $_.FullName })
    if (!$unitTests.Count) { throw "No desktop tests discovered." }
    & node --experimental-strip-types --test @unitTests
    if ($LASTEXITCODE) { throw "Desktop unit tests failed." }

    $env:PYTHONPATH = Join-Path $Root "src"
    $env:PYTHON = (Get-Command python).Source
    $env:PYTHONUTF8 = "1"
    Push-Location -LiteralPath $Root
    try {
        $coverageConfig = "tools/release/desktop-coverage.ini"
        & python -m coverage run --rcfile=$coverageConfig -m pytest -q tests/common tests/happymeasure
        if ($LASTEXITCODE) { throw "Desktop Python tests failed." }
        & python -m coverage report --rcfile=$coverageConfig --include="*/happymeasure/engine/*" --fail-under=90
        if ($LASTEXITCODE) { throw "Desktop engine coverage below 90%." }
        & python -m coverage report --rcfile=$coverageConfig --fail-under=90
        if ($LASTEXITCODE) { throw "Desktop, CSV import and Adaptive coverage below 90%." }
    } finally { Pop-Location }

    & npx.cmd --no-install playwright-core install chromium
    if ($LASTEXITCODE) { throw "Chromium installation failed." }
    & npm.cmd test
    if ($LASTEXITCODE) { throw "React simulator tests failed." }

    Push-Location -LiteralPath (Join-Path $PSScriptRoot "src-tauri")
    try {
        cargo build --locked --release --target-dir target
        if ($LASTEXITCODE) { throw "Tauri shell build failed." }
    } finally {
        Pop-Location
    }
} finally {
    Pop-Location
}

Push-Location -LiteralPath $Root
try {
    # Console mode supplies UTF-8 pipes. Rust sets CREATE_NO_WINDOW at launch.
    python -m PyInstaller --noconfirm --clean --console --onedir `
        --icon "$Root\src\keith_ivt\assets\happymeasure.ico" `
        --name HappyMeasure.Engine --distpath dist --workpath build --specpath build `
        --paths src --hidden-import serial.tools.list_ports_windows `
        --exclude-module tkinter --exclude-module matplotlib --exclude-module PIL `
        packaging\engine_entry.py
    if ($LASTEXITCODE) { throw "Python measurement engine freeze failed." }

    Rename-Item -LiteralPath "dist\HappyMeasure.Engine" -NewName "HappyMeasure"
    $App = Join-Path $Root "dist\HappyMeasure\HappyMeasure.exe"
    Copy-Item -LiteralPath "desktop\src-tauri\target\release\happymeasure-desktop.exe" -Destination $App

    & node desktop\icons.mjs $App "dist\HappyMeasure\HappyMeasure.Engine.exe"
    if ($LASTEXITCODE) { throw "Desktop icon verification failed." }

    $Docs = Join-Path $Root "dist\HappyMeasure\docs"
    $Deps = Join-Path $Docs "dependencies"
    New-Item -ItemType Directory -Force -Path $Deps | Out-Null
    Copy-Item -LiteralPath "desktop\src-tauri\Cargo.lock", "desktop\package-lock.json" -Destination $Deps
    $Screens = Join-Path $Docs "screenshots"
    New-Item -ItemType Directory -Force -Path $Screens | Out-Null
    Get-ChildItem -LiteralPath "desktop\test-results\screenshots" -File |
        Where-Object { $_.Extension -in ".png", ".json" } |
        Copy-Item -Destination $Screens

    # Fail before archiving if Python imports, framing, Unicode or shutdown break.
    $Probe = Start-Process -FilePath $App -ArgumentList "--engine-self-test" -PassThru
    if (-not $Probe.WaitForExit(30000)) {
        throw "Packaged engine handshake timed out."
    }
    if ($Probe.ExitCode -ne 0) {
        throw "Packaged engine handshake failed with exit code $($Probe.ExitCode)."
    }

    # The packaged WebView must mount React and round-trip through the
    # actual Tauri transport. A splash screen or blocking error dialog fails.
    $Scale = Join-Path (Resolve-Path $Screens).Path "native-scale.json"
    $env:HAPPYMEASURE_PROBE_RESULT = $Scale
    $Window = Start-Process -FilePath $App -ArgumentList "--ui-self-test" -PassThru
    if (-not $Window.WaitForExit(150000)) {
        Stop-Process -Id $Window.Id -Force -ErrorAction SilentlyContinue
        throw "WebView did not complete the two-window simulator and recovery check within 150 seconds."
    }
    if ($Window.ExitCode -ne 0) {
        throw "WebView recovery test failed with exit code $($Window.ExitCode)."
    }
    Remove-Item Env:HAPPYMEASURE_PROBE_RESULT
    $Measured = Get-Content -LiteralPath $Scale -Raw | ConvertFrom-Json
    if ($Measured.rows -ne 1000000 -or $Measured.import_to_draw_ms -le 0) {
        throw "Missing packaged million-point verification."
    }
    Write-Host "HM_NATIVE_SCALE $(Get-Content -LiteralPath $Scale -Raw)"
    $Endurance = & "dist\HappyMeasure\HappyMeasure.Engine.exe" --endurance replay 2
    if ($LASTEXITCODE -or (($Endurance -join [Environment]::NewLine | ConvertFrom-Json).verified_rows -ne 240)) {
        throw "The packaged synthetic endurance command failed."
    }
    Write-Host "Packaged React + WebView2 panel, rejected close, recovery CSV, native CSV export and clean shutdown passed."
} finally {
    Pop-Location
}
