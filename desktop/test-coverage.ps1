# The local Windows build and the Python 3.12 CI job share both thresholds.
$ErrorActionPreference = "Stop"
Push-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
try {
    $coverageConfig = "tools/release/desktop-coverage.ini"
    & python -m coverage run --rcfile=$coverageConfig -m pytest -q tests/common tests/happymeasure
    if ($LASTEXITCODE) { throw "Desktop Python tests failed." }
    & python -m coverage report --rcfile=$coverageConfig --include="*/happymeasure/engine/*" --fail-under=90
    if ($LASTEXITCODE) { throw "Desktop engine coverage below 90%." }
    & python -m coverage report --rcfile=$coverageConfig --fail-under=90
    if ($LASTEXITCODE) { throw "Desktop, CSV import and Adaptive coverage below 90%." }
} finally { Pop-Location }
