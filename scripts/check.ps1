[CmdletBinding()]
param(
    [string]$Pattern = 'test_*.py',
    [string]$PythonPath,
    [switch]$Detailed
)

$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
if ($PythonPath) {
    $python = (Get-Command $PythonPath -CommandType Application | Select-Object -First 1).Source
}
else {
    $python = Join-Path $projectRoot '.venv/Scripts/python.exe'
    if (-not (Test-Path -LiteralPath $python -PathType Leaf)) {
        throw 'Project .venv Python is missing. Supply -PythonPath with an available interpreter.'
    }
}

$testArgs = @('-B', '-m', 'unittest', 'discover', '-s', 'tests', '-p', $Pattern)
if ($Detailed) {
    $testArgs += '-v'
}

Push-Location -LiteralPath $projectRoot
try {
    Write-Host "Python: $python"
    & $python @testArgs
    $testExitCode = $LASTEXITCODE
}
finally {
    Pop-Location
}
exit $testExitCode
