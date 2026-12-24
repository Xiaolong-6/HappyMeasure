param(
    [Parameter(Mandatory)]
    [ValidatePattern('^\d+\.\d+(?:\.\d+)?(?:(?:a|b|rc)\d*)?$')]
    [string] $Version
)

# Input is the complete, audited onedir build. Never embed a working tree.
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path "$PSScriptRoot\..\..").Path
$source = Join-Path $root 'dist\HappyMeasure'
$output = Join-Path $root "dist\HappyMeasure-$Version-windows-x64-setup.exe"
$compiler = Join-Path ${env:ProgramFiles(x86)} 'NSIS\makensis.exe'
if (-not (Test-Path -LiteralPath $compiler)) {
    $compiler = (Get-Command makensis.exe -ErrorAction Stop).Source
}
foreach ($name in @('HappyMeasure.exe', 'HappyMeasure.Engine.exe', '_internal\base_library.zip')) {
    if (-not (Test-Path -LiteralPath (Join-Path $source $name) -PathType Leaf)) {
        throw "Missing desktop payload file $name"
    }
}
foreach ($name in @('installed.flag', 'Uninstall.exe')) {
    if (Test-Path -LiteralPath (Join-Path $source $name)) {
        throw "Unexpected installer-only file $name in portable build"
    }
}

# Generate literal cleanup instructions from the build. Never consume a mutable
# manifest, wildcard, or recursive deletion command on the operator's machine.
$work = Join-Path $root 'build\installer'
New-Item -ItemType Directory -Force -Path $work | Out-Null
$dirs = @()
$files = @()
foreach ($item in (Get-ChildItem -LiteralPath $source -Force -Recurse)) {
    $relative = $item.FullName.Substring($source.Length + 1)
    if ($relative -notmatch '^[A-Za-z0-9_.+() @\\-]+$' -or
            ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw "Unsupported installer entry $relative"
    }
    if ($item.PSIsContainer) { $dirs += $relative } else { $files += $relative }
}
$cleanup = Join-Path $work 'files.nsh'
$commands = @(
    '!macro CheckPayloadDirectories'
    foreach ($path in ($dirs | Sort-Object Length)) {
        '!insertmacro CheckDirectory "$CleanRoot\{0}" unsafe' -f $path
    }
    '!macroend'
    '!macro DeletePayload'
    foreach ($path in $files) { 'Delete "$CleanRoot\{0}"' -f $path }
    foreach ($path in ($dirs | Sort-Object Length -Descending)) {
        'RMDir "$CleanRoot\{0}"' -f $path
    }
    '!macroend'
)
Set-Content -LiteralPath $cleanup -Encoding ascii -Value $commands
$icon = Join-Path $root 'src\keith_ivt\assets\happymeasure.ico'
& $compiler /V3 "/DAPP_VERSION=$Version" "/DSOURCE_DIR=$source" "/DCLEANUP=$cleanup" `
    "/DICON_FILE=$icon" "/DOUTPUT_FILE=$output" "$PSScriptRoot\HappyMeasure.nsi"
if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $output -PathType Leaf)) {
    throw 'Failed to build the Windows installer.'
}
Write-Host "Built $output"
