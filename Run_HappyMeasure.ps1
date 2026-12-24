# Open the desktop only. A source checkout does not include the native binaries.
$ErrorActionPreference = 'Stop'

function Test-HappyMeasureBundle([string]$Folder) {
    return (Test-Path -LiteralPath (Join-Path $Folder 'HappyMeasure.exe') -PathType Leaf) -and
           (Test-Path -LiteralPath (Join-Path $Folder 'HappyMeasure.Engine.exe') -PathType Leaf) -and
           (Test-Path -LiteralPath (Join-Path $Folder '_internal') -PathType Container)
}

$Folder = Join-Path $PSScriptRoot 'dist/HappyMeasure'
# Require an absolute path, including on Windows PowerShell 5.1.
if ($env:LOCALAPPDATA -and [IO.Path]::GetFullPath($env:LOCALAPPDATA) -eq $env:LOCALAPPDATA) {
    $Installed = Join-Path $env:LOCALAPPDATA 'Programs/HappyMeasure'
    if (Test-Path -LiteralPath "$Installed.installing") {
        throw 'Setup is in progress. Wait for setup to finish before launching HappyMeasure.'
    }
    $Marker = Join-Path $Installed 'installed.flag'
    if ((Test-Path -LiteralPath $Marker -PathType Leaf) -and
        (Get-Content -LiteralPath $Marker -TotalCount 1) -ceq 'HappyMeasure' -and
        (Test-HappyMeasureBundle $Installed)) {
        $Folder = $Installed
    }
}
if (-not (Test-HappyMeasureBundle $Folder)) {
    throw 'Install HappyMeasure from GitHub Releases or build dist/HappyMeasure with tools/build/Build_Portable_Windows_App.ps1. Portable users should extract the full ZIP and start HappyMeasure.exe.'
}
# ProcessStartInfo treats brackets in the working directory literally.
$Launch = New-Object System.Diagnostics.ProcessStartInfo
$Launch.FileName = Join-Path $Folder 'HappyMeasure.exe'
$Launch.WorkingDirectory = $Folder
$Launch.UseShellExecute = $false
$Launch.CreateNoWindow = $true
$Desktop = [System.Diagnostics.Process]::Start($Launch)
$Desktop.Dispose()
Write-Output "Opened HappyMeasure from $Folder"
