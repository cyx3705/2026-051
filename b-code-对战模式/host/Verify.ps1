[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
if (Test-Path -LiteralPath (Join-Path $root '.git')) {
    git -C $root -c core.hooksPath=.githooks hook run pre-commit
    if ($LASTEXITCODE -ne 0) { throw 'NOMOS-GIT-001 local resource check failed' }
}
Push-Location $root
try {
    Write-Host '[1/6] Shared Core field provider and CUDA solver...'
    $coreRoot = if ($env:NOMOS_CORE_DIR) { $env:NOMOS_CORE_DIR } else { Join-Path (Split-Path (Split-Path -Parent $root)) '2026-052-NomosCore' }
    if (-not (Test-Path (Join-Path $coreRoot 'b-code-内核/build/NomosCompute.exe'))) {
        & (Join-Path $root 'solver/Build-Field.ps1')
    }
    if ($env:NOMOS_FRONT_SOLVER -ne 'cpu') {
        powershell -NoProfile -ExecutionPolicy Bypass -File .\solver\Build-Cuda.ps1 -IfNeeded
        if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    }

    Write-Host '[2/6] TypeScript typechecks...'
    & .\..\node_modules\.bin\tsc.cmd -p host/tsconfig.json
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    & .\..\node_modules\.bin\tsc.cmd -p host/tsconfig.viewer.json
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

    Write-Host '[3/6] Bundling mode panel, battle plugin, workers, and workflow host...'
    node ../b-Code/build.mjs battle
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

    Write-Host '[4/6] Running Python settlement geometry tests...'
    python video/host/Test-Settlement.py
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

    Write-Host '[5/6] Running architecture and unit tests...'
    node --test host/tests/*.test.mjs
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

    Write-Host '[6/6] Running live end-to-end battle host test...'
    node --test host/tests/battle-host.e2e.mjs
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

    Write-Host 'Battle module verification completed cleanly.'
} finally {
    Pop-Location
}
