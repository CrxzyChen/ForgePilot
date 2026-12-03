param([Parameter(Mandatory=$true)][string]$Root)
$ErrorActionPreference = 'Stop'
$resolvedRoot = [System.IO.Path]::GetFullPath($Root)
$rows = @(Get-CimInstance Win32_Process | Where-Object {
  $_.Name -eq 'node.exe' -and $_.CommandLine -and
  $_.CommandLine.IndexOf($resolvedRoot, [System.StringComparison]::OrdinalIgnoreCase) -ge 0
} | Select-Object ProcessId, ParentProcessId, CommandLine)
ConvertTo-Json -InputObject $rows -Depth 4 -Compress
