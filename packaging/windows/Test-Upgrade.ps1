#requires -Version 7.0
param(
    [Parameter(Mandatory)] [string] $PreviousDir,
    [Parameter(Mandatory)] [string] $CandidateDir
)

# Only use a disposable Windows profile and independently authenticated artifacts.
# --verify-update validates a bundle against the installed build's own version.
$ErrorActionPreference = 'Stop'
if (-not $IsWindows -or -not [Environment]::Is64BitProcess) { throw 'Use Windows x64 PowerShell.' }
$homeDir = Join-Path $env:LOCALAPPDATA 'Programs\HappyMeasure'
$program = Join-Path $homeDir 'HappyMeasure.exe'
$arp = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\HappyMeasure'
$link = Join-Path ([Environment]::GetFolderPath('Programs')) 'HappyMeasure.lnk'
$desktopLink = Join-Path ([Environment]::GetFolderPath('DesktopDirectory')) 'HappyMeasure.lnk'

function Assert-Clean {
    foreach ($path in @($homeDir, "$homeDir.installing", $arp, $link, $desktopLink)) {
        if (Test-Path -LiteralPath $path) { throw "Expected a clean Windows profile. Found $path" }
    }
}

function Read-Bundle([string] $Directory) {
    $dir = (Get-Item -LiteralPath $Directory).FullName
    $feed = Get-Content -Raw -LiteralPath "$dir\latest.json" | ConvertFrom-Json
    $asset = $feed.platforms.'windows-x86_64'
    if ($asset.url -cnotmatch '^https://github\.com/Xiaolong-6/HappyMeasure/releases/download/v([0-9.]+(?:b[0-9]+)?)/HappyMeasure-\1-windows-x64-setup\.exe$') {
        throw 'Unexpected Windows update URL.'
    }
    $label = $Matches[1]
    $setup = Join-Path $dir "HappyMeasure-$label-windows-x64-setup.exe"
    if (-not (Test-Path -LiteralPath $setup -PathType Leaf) -or -not $asset.signature -or
            (Get-Content -Raw -LiteralPath "$setup.sig").Trim() -cne $asset.signature) {
        throw "Missing or inconsistent installer bundle for $label."
    }
    return @{ Dir = $dir; Setup = $setup; Label = $label; Version = [semver]$feed.version }
}

function Invoke-Checked([string] $File, [string] $Arguments) {
    $process = Start-Process -FilePath $File -ArgumentList $Arguments -PassThru
    if (-not $process.WaitForExit(90000)) { throw "Timed out running $File $Arguments" }
    if ($process.ExitCode -ne 0) { throw "$File $Arguments exited with $($process.ExitCode)." }
}

function Assert-Installed($Bundle) {
    $record = Get-ItemProperty -LiteralPath $arp
    if ($record.DisplayVersion -cne $Bundle.Label -or $record.InstallLocation -ne $homeDir -or
            (Get-Content -Raw -LiteralPath "$homeDir\installed.flag").Trim() -cne "HappyMeasure`r`n$($Bundle.Label)" -or
            -not (Test-Path -LiteralPath $link -PathType Leaf)) {
        throw "Incorrect installation for $($Bundle.Label)."
    }
    Invoke-Checked $program ('--verify-update "{0}"' -f $Bundle.Dir)
    Invoke-Checked $program '--engine-self-test'
}

Assert-Clean
$previous = Read-Bundle $PreviousDir
$candidate = Read-Bundle $CandidateDir
if ($candidate.Version -le $previous.Version) { throw 'Expected a newer candidate.' }
Invoke-Checked $previous.Setup '/S'
Assert-Installed $previous

$backups = Join-Path $env:LOCALAPPDATA 'HappyMeasure\backups'
$sample = Join-Path $backups "upgrade-$([guid]::NewGuid()).csv"
New-Item -ItemType Directory -Force -Path $backups | Out-Null
Set-Content -LiteralPath $sample -Value "Elapsed_s,V,A`n0,0,0" -Encoding ascii
$expected = (Get-FileHash -LiteralPath $sample).Hash
Invoke-Checked $candidate.Setup '/S /UPDATE'
Assert-Installed $candidate
if ((Get-FileHash -LiteralPath $sample).Hash -ne $expected) { throw 'Upgrade changed the backup.' }

# Run a private copy directly to observe the real uninstaller's exit status.
$uninstaller = Join-Path $env:TEMP "hm-uninstall-$([guid]::NewGuid()).exe"
Copy-Item -LiteralPath "$homeDir\Uninstall.exe" -Destination $uninstaller
Invoke-Checked $uninstaller "/S _?=$homeDir"
Assert-Clean
if ((Get-FileHash -LiteralPath $sample).Hash -ne $expected) { throw 'Uninstall changed the backup.' }
Remove-Item -LiteralPath $uninstaller, $sample
Write-Host "HM_UPGRADE_OK $($previous.Label) -> $($candidate.Label) signatures, engine, backup and uninstall"
