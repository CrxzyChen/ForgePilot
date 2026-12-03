# Run only in the owner's elevated project terminal. This finite collector does
# not launch/elevate a game, change affinity/power, install tools, or stop others.
[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'
$repository = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$outputRoot = Join-Path $repository 'artifacts/resume-acquire-20261108/os'
$controlRoot = Join-Path $outputRoot 'control'
$profile = Join-Path $outputRoot 'resume-acquire.wprp'
$wpr = Join-Path $env:SystemRoot 'System32/wpr.exe'
$slot = 'player'
$label = 'candidate-player-os-01'
if (!(Test-Path -LiteralPath $profile -PathType Leaf)) { throw 'The reviewed WPR profile is missing.' }
[IO.Directory]::CreateDirectory($controlRoot) | Out-Null
function Write-Record($name, $value) {
    $destination = Join-Path $controlRoot $name
    if (Test-Path -LiteralPath $destination) { throw "Preserve existing evidence: $destination" }
    $temporary = "$destination.$PID.tmp"
    $stream = [IO.File]::Open($temporary, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::None)
    try {
        $bytes = [Text.UTF8Encoding]::new($false).GetBytes(($value | ConvertTo-Json -Depth 12))
        $stream.Write($bytes, 0, $bytes.Length)
    } finally { $stream.Dispose() }
    Move-Item -LiteralPath $temporary -Destination $destination
}
function Read-Control($path, $version, $instance) {
    if ((Get-Item -LiteralPath $path).Length -gt 8192) { throw 'Control record exceeds its finite bound.' }
    $message = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
    if ($message.version -ne $version -or $message.slot -ne $slot -or $message.label -ne $label -or $message.instance -ne $instance) {
        throw 'Invalid fixed-slot or collector-instance control record.'
    }
    return $message
}
$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$elevated = ([Security.Principal.WindowsPrincipal]::new($identity)).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (!$elevated) {
    Write-Record 'unprivileged.json' @{status='ADMINISTRATOR_REQUIRED';pid=$PID;utc=[DateTime]::UtcNow.ToString('o');actualTraceStarted=$false}
    throw 'The current token is not elevated. Use the administrator project terminal.'
}
# The finite slot can never silently reuse an old owner or overwrite old ETL.
$owner = [IO.File]::Open((Join-Path $controlRoot 'collector.owner'), [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::Read)
$owner.Dispose()
$instance = 'ResumeAcquire-' + [Guid]::NewGuid().ToString('N')
$deadline = [DateTime]::UtcNow.AddMinutes(20)
$scriptHash = (Get-FileHash -LiteralPath $PSCommandPath -Algorithm SHA256).Hash
$profileHash = (Get-FileHash -LiteralPath $profile -Algorithm SHA256).Hash
Write-Record 'ready.json' @{status='WAITING_FOR_FIXED_CAPTURE_REQUEST';administrator=$true;pid=$PID;instance=$instance;utc=[DateTime]::UtcNow.ToString('o');expiresUtc=$deadline.ToString('o');scriptSha256=$scriptHash;profileSha256=$profileHash;slots=@($slot);label=$label;maximumCaptureSeconds=25;loggingMode='File';scope='Resume neighborhood only; not whole-session or full-owner lifecycle coverage.'}
Write-Host 'Recorder ready: one candidate-player-os-01 slot; waits up to 20 minutes, records at most 25 seconds, then preserves its ETL.'
$request = Join-Path $controlRoot "$slot.request"
while (!(Test-Path -LiteralPath $request)) {
    if ([DateTime]::UtcNow -ge $deadline) { Write-Record 'expired.json' @{status='EXPIRED';slot=$slot;utc=[DateTime]::UtcNow.ToString('o')}; return }
    Start-Sleep -Milliseconds 200
}
if ([DateTime]::UtcNow -ge $deadline) { Write-Record 'expired.json' @{status='EXPIRED';slot=$slot;utc=[DateTime]::UtcNow.ToString('o')}; return }
$message = Read-Control $request 'resume-acquire-request/1' $instance
if ((Get-FileHash -LiteralPath $profile -Algorithm SHA256).Hash -ne $profileHash -or (Get-FileHash -LiteralPath $PSCommandPath -Algorithm SHA256).Hash -ne $scriptHash) { throw 'Collector/profile changed after admission.' }
$etl = Join-Path $outputRoot "$slot.etl"
$temporaryRoot = Join-Path $outputRoot "$slot-temporary"
$stopMarker = Join-Path $controlRoot "$slot.stop"
if ((Test-Path -LiteralPath $etl) -or (Test-Path -LiteralPath $temporaryRoot)) { throw 'Refusing to overwrite prior trace evidence.' }
if (Test-Path -LiteralPath $stopMarker) { throw 'Stop marker exists before capture admission.' }
if ([IO.DriveInfo]::new([IO.Path]::GetPathRoot($outputRoot)).AvailableFreeSpace -lt 30GB) { throw 'Insufficient free disk space for the bounded trace and merge.' }
[IO.Directory]::CreateDirectory($temporaryRoot) | Out-Null
$startUtc = [DateTime]::UtcNow
$stopDeadline = $startUtc.AddSeconds(25)
if ($deadline -lt $stopDeadline) { $stopDeadline = $deadline }
# -instancename must be the last argument; only this unique instance is stopped.
$startOutput = & $wpr -start "${profile}!ResumeAcquire" -filemode -recordtempto $temporaryRoot -instancename $instance 2>&1 | Out-String
$startCode = $LASTEXITCODE
if ($startCode -ne 0) {
    Write-Record "$slot.start.json" @{exitCode=$startCode;output=$startOutput;utc=[DateTime]::UtcNow.ToString('o');requestedUtc=$startUtc.ToString('o');stopDeadlineUtc=$stopDeadline.ToString('o');instance=$instance;label=$label;actualTraceStarted=$false}
    throw "WPR start failed; no other session will be stopped: $startOutput"
}
$stopReason = 'TIME_LIMIT'
try {
    # A failed acknowledgement write must still stop this successfully started trace.
    Write-Record "$slot.start.json" @{exitCode=$startCode;output=$startOutput;utc=[DateTime]::UtcNow.ToString('o');requestedUtc=$startUtc.ToString('o');stopDeadlineUtc=$stopDeadline.ToString('o');instance=$instance;label=$label;requestSha256=(Get-FileHash -LiteralPath $request -Algorithm SHA256).Hash;profileSha256=$profileHash;actualTraceStarted=$true}
    while ([DateTime]::UtcNow -lt $stopDeadline) {
        if (Test-Path -LiteralPath $stopMarker) {
            $stopReason = 'INVALID_STOP_RECORD'
            $stop = Read-Control $stopMarker 'resume-acquire-stop/1' $instance
            $stopReason = 'OWNER_STOP'
            break
        }
        if ([IO.DriveInfo]::new([IO.Path]::GetPathRoot($outputRoot)).AvailableFreeSpace -lt 15GB) { $stopReason = 'DISK_RESERVE'; break }
        Start-Sleep -Milliseconds 100
    }
} finally {
    $stopRequestedUtc = [DateTime]::UtcNow
    $stopOutput = & $wpr -stop $etl -skipPdbGen -instancename $instance 2>&1 | Out-String
    $stopCode = $LASTEXITCODE
    $exists = Test-Path -LiteralPath $etl -PathType Leaf
    $etlHash = if ($exists) { (Get-FileHash -LiteralPath $etl -Algorithm SHA256).Hash } else { $null }
    Write-Record "$slot.stop.json" @{exitCode=$stopCode;output=$stopOutput;reason=$stopReason;requestedUtc=$stopRequestedUtc.ToString('o');utc=[DateTime]::UtcNow.ToString('o');instance=$instance;label=$label;etl=$etl;exists=$exists;sha256=$etlHash;captureWallSeconds=($stopRequestedUtc-$startUtc).TotalSeconds;scope='Only requested resume neighborhood; WPR merge/rundown is separate. Validate ETL loss, interval coverage and exact process/thread lifetime offline. No full-session lifecycle claim.'}
    if ($stopCode -ne 0) {
        $cancelOutput = & $wpr -cancel -instancename $instance 2>&1 | Out-String
        Write-Record "$slot.cancel.json" @{exitCode=$LASTEXITCODE;output=$cancelOutput;instance=$instance}
        throw "WPR stop failed: $stopOutput"
    }
    if (!$exists) { throw 'WPR returned success without the requested ETL.' }
}
Write-Record 'complete.json' @{status='CAPTURED_NOT_ANALYZED';utc=[DateTime]::UtcNow.ToString('o');instance=$instance;label=$label}
