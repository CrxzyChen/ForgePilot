param([Parameter(Mandatory=$true)][string]$Trace,[Parameter(Mandatory=$true)][string]$Output,[Parameter(Mandatory=$true)][int]$Version,[Parameter(Mandatory=$true)][int]$Opcode)
$ErrorActionPreference='Stop'
$r16Root=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$r16Trace=[IO.Path]::GetFullPath($Trace)
$r16Output=[IO.Path]::GetFullPath($Output)
$r16Prefix=(Join-Path $r16Root 'artifacts')+[IO.Path]::DirectorySeparatorChar
if(-not $r16Trace.StartsWith($r16Prefix,[StringComparison]::OrdinalIgnoreCase)-or -not $r16Output.StartsWith($r16Prefix,[StringComparison]::OrdinalIgnoreCase)){throw 'ARTIFACT_PATH_REQUIRED'}
if(-not (($Version-eq4-and$Opcode-eq4)-or($Version-eq5-and$Opcode-eq39))){throw 'FIXED_SCHEMA_DISCOVERY_ONLY'}
[IO.Directory]::CreateDirectory($r16Output)|Out-Null
$r16Xml=Join-Path $r16Output 'sample.xml'
$r16Result=Join-Path $r16Output 'sample-result.json'
if([IO.File]::Exists($r16Xml)-or[IO.File]::Exists($r16Result)){throw 'REFUSE_OVERWRITE'}
$r16Query="*[System[(Provider[@Guid='{3d6fa8d0-fe05-11d0-9dda-00c04fd7ba7c}'] or Provider[@Guid='{9e814aad-3204-11d2-9a82-006008a86939}']) and Version=$Version and Opcode=$Opcode]]"
$r16Inputs=@($PSCommandPath,$r16Trace,(Join-Path $r16Root 'docs/testing/R16-PROCESS-RUNDOWN-DISCOVERY.json'),(Join-Path $PSHOME 'pwsh.exe'),(Get-Command Get-WinEvent).ImplementingType.Assembly.Location,(Join-Path $env:SystemRoot 'System32/wevtapi.dll'))
$r16Hashes=@{}
foreach($r16Path in $r16Inputs){$r16Hashes[$r16Path]=(Get-FileHash -LiteralPath $r16Path -Algorithm SHA256).Hash.ToLowerInvariant()}
$r16Failure=$null
$r16Header=$null
$r16Clock=[Diagnostics.Stopwatch]::StartNew()
try{
    $r16Event=Get-WinEvent -Path $r16Trace -Oldest -FilterXPath $r16Query -MaxEvents 1
    if($null-eq$r16Event){throw 'NO_SCHEMA_SAMPLE'}
    try{
        [IO.File]::WriteAllText($r16Xml,$r16Event.ToXml(),[Text.UTF8Encoding]::new($false))
        $r16Header=[ordered]@{providerName=$r16Event.ProviderName;providerId=$r16Event.ProviderId;id=$r16Event.Id;version=$r16Event.Version;opcode=$r16Event.Opcode;task=$r16Event.Task;properties=$r16Event.Properties.Count}
    }finally{$r16Event.Dispose()}
}catch{$r16Failure=$_.Exception.ToString()}
$r16Changed=@()
foreach($r16Path in $r16Inputs){if((Get-FileHash -LiteralPath $r16Path -Algorithm SHA256).Hash.ToLowerInvariant()-ne$r16Hashes[$r16Path]){$r16Changed+=$r16Path}}
$r16Artifacts=@{}
if([IO.File]::Exists($r16Xml)){$r16Artifacts[$r16Xml]=(Get-FileHash -LiteralPath $r16Xml -Algorithm SHA256).Hash.ToLowerInvariant()}
$r16Receipt=[ordered]@{identity='r16-process-rundown-discovery/1';status=$(if($null-eq$r16Failure-and$r16Changed.Count-eq0){'SAMPLE_READ_NOT_QUALIFIED'}else{'FAIL'});maxEvents=1;complete=$false;query=$r16Query;header=$r16Header;failure=$r16Failure;elapsedSeconds=$r16Clock.Elapsed.TotalSeconds;hashes=$r16Hashes;changedInputs=$r16Changed;artifactHashes=$r16Artifacts;qualification='NOT_RUN';scope='One classic event schema sample only;not full process/lifetime/frame/GPU acceptance.'}
[IO.File]::WriteAllText($r16Result,(ConvertTo-Json -InputObject $r16Receipt -Depth 8),[Text.UTF8Encoding]::new($false))
$r16Result
if($r16Receipt.status-eq'FAIL'){exit 1}
