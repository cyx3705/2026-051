[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'
# Keep the existing build:field command as a forwarding entry point.
$coreRoot = if ($env:NOMOS_CORE_DIR) { $env:NOMOS_CORE_DIR } else {
    Join-Path (Split-Path (Split-Path (Split-Path $PSScriptRoot))) '2026-052-NomosCore'
}
& (Join-Path $coreRoot 'b-code-内核/Build.ps1') -Action Build
if ($LASTEXITCODE) { throw 'Core field build failed' }
