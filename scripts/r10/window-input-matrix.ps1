param([Parameter(Mandatory=$true)][string]$LaunchPath,[ValidateSet('overload','focus-step')][string]$Mode)
$ErrorActionPreference='Stop'
$launch=Get-Content -LiteralPath $LaunchPath -Raw | ConvertFrom-Json
Add-Type -Path (Join-Path $PSScriptRoot 'window-input-matrix.cs') -ReferencedAssemblies 'System.Web.Extensions','System','System.Core','System.Windows.Forms','System.Drawing'
[R10WindowInputMatrix]::Run($launch.binary,[string[]]$launch.args,$launch.output,$Mode)
