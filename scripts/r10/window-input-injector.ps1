param(
    [Parameter(Mandatory=$true)][string]$LaunchPath,
    [ValidateSet('cancel','close')][string]$Mode = 'cancel'
)
$ErrorActionPreference = 'Stop'
$launch = Get-Content -LiteralPath $LaunchPath -Raw | ConvertFrom-Json
Add-Type -Path (Join-Path $PSScriptRoot 'window-input-injector.cs') -ReferencedAssemblies 'System.Web.Extensions','System','System.Core'
[R10WindowInputInjector]::Run($launch.binary, [string[]]$launch.args, $launch.output, $Mode -eq 'close')
