<#
.SYNOPSIS
    Deploys the Montech LUMI Hub plugin into SignalRGB's user Plugins folder.
#>
$ErrorActionPreference = "Stop"

$SourceFile = Join-Path $PSScriptRoot "Montech_LUMI_Hub.js"
$PluginsDir = Join-Path ([Environment]::GetFolderPath("MyDocuments")) "WhirlwindFX\Plugins"

if (-not (Test-Path $SourceFile)) {
    throw "Plugin file not found at: $SourceFile"
}

if (-not (Test-Path $PluginsDir)) {
    New-Item -ItemType Directory -Path $PluginsDir -Force | Out-Null
}

$Destination = Join-Path $PluginsDir "Montech_LUMI_Hub.js"
Copy-Item -Path $SourceFile -Destination $Destination -Force

Write-Host "Deployed Montech_LUMI_Hub.js to: $Destination" -ForegroundColor Green
Write-Host "Make sure LUMI.exe is closed, then restart SignalRGB to load the plugin."
