param(
    [Parameter(Mandatory)]
    [ValidatePattern('^\d+\.\d+(?:\.\d+)?(?:(?:a|b|rc)\d*)?$')]
    [string] $Version
)

# Only run in a disposable Windows user profile. The test refuses to reuse
# anyone's installed copy, shortcuts, Settings entry or installer lock.
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path "$PSScriptRoot\..\..").Path
$source = Join-Path $root 'dist\HappyMeasure'
$setup = Join-Path $root "dist\HappyMeasure-$Version-windows-x64-setup.exe"
$homeDir = Join-Path $env:LOCALAPPDATA 'Programs\HappyMeasure'
$program = Join-Path $homeDir 'HappyMeasure.exe'
$engine = Join-Path $homeDir 'HappyMeasure.Engine.exe'
$arp = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\HappyMeasure'
$link = Join-Path ([Environment]::GetFolderPath('Programs')) 'HappyMeasure.lnk'
$desktopLink = Join-Path ([Environment]::GetFolderPath('DesktopDirectory')) 'HappyMeasure.lnk'
foreach ($path in @($homeDir, "$homeDir.installing", $arp, $link, $desktopLink)) {
    if (Test-Path -LiteralPath $path) { throw "Expected a clean Windows profile. Found $path" }
}

function Assert-ProcessExit($Process, [int] $Expected = 0) {
    if (-not $Process.WaitForExit(90000)) { throw 'Timed out waiting for the installer test.' }
    if ($Process.ExitCode -ne $Expected) {
        throw "Process $($Process.Id) returned $($Process.ExitCode), expected $Expected"
    }
}

function Assert-Installed {
    $record = Get-ItemProperty -LiteralPath $arp
    if ($record.DisplayVersion -ne $Version -or $record.InstallLocation -ne $homeDir -or
            $record.UninstallString -ne ('"' + $homeDir + '\Uninstall.exe"')) {
        throw 'Incorrect installation registration.'
    }
    foreach ($path in @($link, "$homeDir\installed.flag", "$homeDir\Uninstall.exe")) {
        if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { throw "Missing $path" }
    }
    foreach ($item in (Get-ChildItem -LiteralPath $source -Force -File -Recurse)) {
        $path = Join-Path $homeDir ($item.FullName.Substring($source.Length + 1))
        if ((Get-FileHash -LiteralPath $path).Hash -ne (Get-FileHash -LiteralPath $item.FullName).Hash) {
            throw "Incorrect installed file $path"
        }
    }
    Assert-ProcessExit (Start-Process -FilePath $program -ArgumentList '--engine-self-test' -PassThru)
}

Assert-ProcessExit (Start-Process -FilePath $setup -ArgumentList '/S /UPDATE' -PassThru) 1
Assert-ProcessExit (Start-Process -FilePath $setup -ArgumentList '/S' -PassThru)
Assert-Installed

# The target may be a portable copy or an unrelated directory. Fail closed.
$marker = Join-Path $homeDir 'installed.flag'
Move-Item -LiteralPath $marker -Destination "$marker.held"
try {
    Assert-ProcessExit (Start-Process -FilePath $setup -ArgumentList '/S' -PassThru) 1
} finally {
    Move-Item -LiteralPath "$marker.held" -Destination $marker
}

# A lock on either executable must block normal setup and preserve both binaries.
foreach ($path in @($program, $engine)) {
    $lock = [IO.File]::Open($path, 'Open', 'Read', 'None')
    try {
        Assert-ProcessExit (Start-Process -FilePath $setup -ArgumentList '/S' -PassThru) 1
    } finally { $lock.Dispose() }
}
Assert-Installed

# Exercise the in-app switch with an explicit silent flag to suppress relaunch.
# Changing a payload file prevents a skipped second install from passing.
Set-Content -LiteralPath "$homeDir\README_FIRST.txt" -Value 'Old installation'
$lock = [IO.File]::Open($program, 'Open', 'Read', 'None')
try {
    $upgrade = Start-Process -FilePath $setup -ArgumentList '/S /UPDATE' -PassThru
    Start-Sleep -Milliseconds 1200
} finally { $lock.Dispose() }
Assert-ProcessExit $upgrade
Assert-Installed

# The normal uninstaller relaunches from TEMP. Use its documented _?= mode
# with a private copy so the test observes the actual exit status.
$uninstaller = Join-Path $root 'build\installer\test-uninstall.exe'
Copy-Item -LiteralPath "$homeDir\Uninstall.exe" -Destination $uninstaller -Force
$keep = Join-Path $homeDir 'sample-note.txt'
Set-Content -LiteralPath $keep -Value 'preserve'
Assert-ProcessExit (Start-Process -FilePath $uninstaller -ArgumentList "/S _?=$homeDir" -PassThru)
if ((Get-Content -LiteralPath $keep) -ne 'preserve') { throw 'Setup removed a non-package file.' }
Remove-Item -LiteralPath $keep
if (Get-ChildItem -LiteralPath $homeDir -Force) { throw 'Uninstall left program files behind.' }
Remove-Item -LiteralPath $homeDir
foreach ($path in @($arp, $link, $desktopLink, "$homeDir.installing")) {
    if (Test-Path -LiteralPath $path) { throw "Uninstall left $path behind." }
}
Write-Host 'HM_INSTALL_OK per-user install, file hashes, engine launch, busy refusal, upgrade and uninstall'
