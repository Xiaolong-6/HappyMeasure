# Run separately at the selected Windows display scale. This never changes
# monitor settings. Only the installed/portable shell's simulator probe runs.
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$App,
    [Parameter(Mandatory)][ValidateSet(100, 125, 150)][int]$Percent
)
$ErrorActionPreference = 'Stop'
$exe = (Resolve-Path -LiteralPath $App).Path
$dir = Join-Path $PSScriptRoot 'test-results/native-dpi'
New-Item -ItemType Directory -Force -Path $dir | Out-Null
$path = Join-Path $dir ("probe-" + [guid]::NewGuid().ToString() + ".json")
$old = $env:HAPPYMEASURE_PROBE_RESULT
try {
    $env:HAPPYMEASURE_PROBE_RESULT = $path
    $process = Start-Process -FilePath $exe -ArgumentList '--ui-self-test' -PassThru
    if (!$process.WaitForExit(150000)) {
        Stop-Process -Id $process.Id -Force -ErrorAction SilentlyContinue
        throw 'Simulator probe timed out.'
    }
    if ($process.ExitCode -ne 0) { throw 'Native simulator or layout verification failed.' }
    $result = Get-Content -Raw -LiteralPath $path | ConvertFrom-Json
    $target = (Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot 'package.json') | ConvertFrom-Json).version
    if ($result.rows -ne 1000000 -or $result.version -ne $target -or
        [Math]::Abs(100 * $result.native_scale - $Percent) -gt 0.5 -or
        [Math]::Abs(100 * $result.web_scale - $Percent) -gt 0.5) {
        throw 'Wrong build or scale. Check the Windows display setting on the launch monitor.'
    }
    $dest = Join-Path $dir ("verified-" + $result.version + "-" + $Percent + "-" + [guid]::NewGuid().ToString() + ".json")
    Move-Item -LiteralPath $path -Destination $dest
    Write-Output "Simulator and native scale passed at $Percent% ($dest)"
} finally {
    $env:HAPPYMEASURE_PROBE_RESULT = $old
    if (Test-Path -LiteralPath $path) { Remove-Item -LiteralPath $path }
}
