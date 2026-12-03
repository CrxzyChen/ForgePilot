param(
    [Parameter(Mandatory=$true)][string]$Trace,
    [Parameter(Mandatory=$true)][string]$Output
)
$ErrorActionPreference = 'Stop'
$r16Root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$r16Artifacts = [IO.Path]::GetFullPath((Join-Path $r16Root 'artifacts')) + [IO.Path]::DirectorySeparatorChar
$r16Trace = [IO.Path]::GetFullPath($Trace)
$r16Output = [IO.Path]::GetFullPath($Output)
if (-not $r16Trace.StartsWith($r16Artifacts, [StringComparison]::OrdinalIgnoreCase) -or -not $r16Output.StartsWith($r16Artifacts, [StringComparison]::OrdinalIgnoreCase)) { throw 'ARTIFACT_PATH_REQUIRED' }
if ([IO.Path]::GetExtension($r16Trace) -ne '.etl' -or -not [IO.File]::Exists($r16Trace)) { throw 'EXISTING_ETL_REQUIRED' }
[IO.Directory]::CreateDirectory($r16Output) | Out-Null
$r16Names = @('Adapter','Device','Context','HwQueue','QueuePacket','DmaPacket','PresentHistory','RecordQueuePacketTimestamps','NodeMetadata')
$r16Providers = @('Microsoft-Windows-DxgKrnl','Microsoft-Windows-DXGI')
$r16Metadata = @()
$r16Predicates = @()
$r16Inputs = @($PSCommandPath, $r16Trace, (Join-Path $r16Root 'docs/testing/R16-ETW-GPU-ATTRIBUTION.json'), (Join-Path $env:SystemRoot 'System32/drivers/dxgkrnl.sys'), (Join-Path $env:SystemRoot 'System32/wevtapi.dll'), (Join-Path $PSHOME 'pwsh.exe'), (Get-Command Get-WinEvent).ImplementingType.Assembly.Location)
$r16Before = @{}
foreach ($r16Path in $r16Inputs) { $r16Before[$r16Path] = (Get-FileHash -LiteralPath $r16Path -Algorithm SHA256).Hash.ToLowerInvariant() }
foreach ($r16Provider in $r16Providers) {
    $r16Info = Get-WinEvent -ListProvider $r16Provider
    $r16Events = @($r16Info.Events | Where-Object { $r16Provider -eq 'Microsoft-Windows-DXGI' -or $_.Task.Name -in $r16Names })
    $r16Tasks = @($r16Events | ForEach-Object {$_.Task.Value} | Sort-Object -Unique)
    if ($r16Tasks.Count -eq 0) { throw "NO_SELECTED_TASKS:$r16Provider" }
    foreach ($r16Event in $r16Events) {
        $r16Metadata += [ordered]@{provider=$r16Provider;id=$r16Event.Id;version=$r16Event.Version;task=$r16Event.Task.Value;taskName=$r16Event.Task.Name;opcode=$r16Event.Opcode.Value;opcodeName=$r16Event.Opcode.Name;template=$r16Event.Template}
    }
    if ($r16Provider -eq 'Microsoft-Windows-DXGI') {
        $r16Predicates += "Provider[@Name='$r16Provider']"
    } else {
        $r16TaskFilter = ($r16Tasks | ForEach-Object {"Task=$_"}) -join ' or '
        $r16Predicates += "(Provider[@Name='$r16Provider'] and ($r16TaskFilter))"
    }
}
$r16XPath = '*[System[' + ($r16Predicates -join ' or ') + ']]'
$r16Utf8 = [Text.UTF8Encoding]::new($false)
$r16Raw = Join-Path $r16Output 'events.xml-lines'
$r16MetadataPath = Join-Path $r16Output 'metadata.json'
$r16ResultPath = Join-Path $r16Output 'decoder-result.json'
foreach ($r16Path in @($r16Raw,$r16MetadataPath,$r16ResultPath)) { if ([IO.File]::Exists($r16Path)) { throw "REFUSE_OVERWRITE:$r16Path" } }
[IO.File]::WriteAllText($r16MetadataPath, (ConvertTo-Json -InputObject $r16Metadata -Depth 8), $r16Utf8)
$r16Writer = [IO.StreamWriter]::new($r16Raw, $false, $r16Utf8)
$r16Count = 0
$r16Failure = $null
$r16Watch = [Diagnostics.Stopwatch]::StartNew()
try {
    Get-WinEvent -Path $r16Trace -Oldest -FilterXPath $r16XPath | ForEach-Object {
        if ($r16Watch.Elapsed.TotalSeconds -gt 300) { throw 'INCOMPLETE_TIME_BOUND' }
        $r16Writer.WriteLine($_.ToXml())
        $r16Count++
        $_.Dispose()
    }
} catch { $r16Failure = $_.Exception.ToString() } finally { $r16Writer.Dispose() }
$r16Changed = @()
foreach ($r16Path in $r16Inputs) { if ((Get-FileHash -LiteralPath $r16Path -Algorithm SHA256).Hash.ToLowerInvariant() -ne $r16Before[$r16Path]) { $r16Changed += $r16Path } }
$r16Result = [ordered]@{identity='r16-etw-gpu-decoder/1';status=$(if ($null -eq $r16Failure -and $r16Changed.Count -eq 0) {'PASS'} else {'FAIL'});qualification='NOT_RUN';events=$r16Count;complete=($null -eq $r16Failure);failure=$r16Failure;elapsedSeconds=$r16Watch.Elapsed.TotalSeconds;xpath=$r16XPath;versions=$PSVersionTable;hashes=$r16Before;changedInputs=$r16Changed;artifactHashes=@{};scope='Offline filtered events only; no main-pass GPU timing or owned workload/frame qualification.'}
foreach ($r16Path in @($r16Raw,$r16MetadataPath)) { $r16Result.artifactHashes[$r16Path] = (Get-FileHash -LiteralPath $r16Path -Algorithm SHA256).Hash.ToLowerInvariant() }
[IO.File]::WriteAllText($r16ResultPath, (ConvertTo-Json -InputObject $r16Result -Depth 8), $r16Utf8)
$r16ResultPath
if ($r16Result.status -ne 'PASS') { exit 1 }
