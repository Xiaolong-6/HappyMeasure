# Called by tools/build/Build_Portable_Windows_App.ps1 in its build venv.
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot

Push-Location -LiteralPath $PSScriptRoot
try {
    if (Test-Path -LiteralPath 'package-lock.json') {
        & npm.cmd ci
    } else {
        & npm.cmd install --package-lock
    }
    if ($LASTEXITCODE) { throw "Desktop dependency install failed." }
    & npm.cmd run build
    if ($LASTEXITCODE) { throw "Desktop type check or frontend build failed." }

    & node --experimental-strip-types --test tests/plot.test.mjs
    if ($LASTEXITCODE) { throw "Plot correctness tests failed." }

    $env:PYTHONPATH = Join-Path $Root "src"
    $env:PYTHON = (Get-Command python).Source
    $env:PYTHONUTF8 = "1"
    & npx.cmd --no-install playwright-core install chromium
    if ($LASTEXITCODE) { throw "Chromium installation failed." }
    & npm.cmd test
    if ($LASTEXITCODE) { throw "React simulator tests failed." }

    Push-Location -LiteralPath (Join-Path $PSScriptRoot "src-tauri")
    try {
        if (-not (Test-Path -LiteralPath 'Cargo.lock')) {
            cargo generate-lockfile
            if ($LASTEXITCODE) { throw "Cargo dependency resolution failed." }
        }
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
        --name HappyMeasure.Engine --distpath dist --workpath build --specpath build `
        --paths src --hidden-import serial.tools.list_ports_windows `
        --exclude-module tkinter --exclude-module matplotlib --exclude-module PIL `
        packaging\engine_entry.py
    if ($LASTEXITCODE) { throw "Python measurement engine freeze failed." }

    Rename-Item -LiteralPath "dist\HappyMeasure.Engine" -NewName "HappyMeasure"
    $App = Join-Path $Root "dist\HappyMeasure\HappyMeasure.exe"
    Copy-Item -LiteralPath "desktop\src-tauri\target\release\happymeasure-desktop.exe" -Destination $App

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
    $Window = Start-Process -FilePath $App -ArgumentList "--ui-self-test" -PassThru
    if (-not $Window.WaitForExit(60000)) {
        Stop-Process -Id $Window.Id -Force -ErrorAction SilentlyContinue
        throw "WebView did not complete its simulator preview within 60 seconds."
    }
    if ($Window.ExitCode -ne 0) {
        throw "WebView preview failed with exit code $($Window.ExitCode)."
    }
    Write-Host "Packaged React + WebView2 + simulator preview passed."
} finally {
    Pop-Location
}
