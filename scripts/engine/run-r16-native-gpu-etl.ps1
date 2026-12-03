param([Parameter(Mandatory=$true)][string]$Trace,[Parameter(Mandatory=$true)][string]$Output,[switch]$RawClock)
$ErrorActionPreference='Stop'
$r16Root=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$r16Prefix=(Join-Path $r16Root 'artifacts')+[IO.Path]::DirectorySeparatorChar
$r16Trace=[IO.Path]::GetFullPath($Trace)
$r16Output=[IO.Path]::GetFullPath($Output)
if(-not $r16Trace.StartsWith($r16Prefix,[StringComparison]::OrdinalIgnoreCase)-or -not $r16Output.StartsWith($r16Prefix,[StringComparison]::OrdinalIgnoreCase)){throw 'ARTIFACT_PATH_REQUIRED'}
Add-Type -Path (Join-Path $PSScriptRoot 'r16-native-gpu-etl.cs')
$r16Json=[R16NativeGpuEtl]::Run($r16Trace,$r16Output,$RawClock.IsPresent)
$r16Result=$r16Json|ConvertFrom-Json
[ordered]@{status=$r16Result.status;totalEvents=$r16Result.totalEvents;selectedEvents=$r16Result.selectedEvents;seconds=$r16Result.seconds;output=$r16Output}|ConvertTo-Json -Compress
if($r16Result.status-eq'FAIL'){exit 1}
