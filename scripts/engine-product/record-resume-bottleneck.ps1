# Run only in the owner's elevated project terminal. This collector never
# launches a game, changes affinity, installs tools, or touches other sessions.
[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'
$repository = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$outputRoot = Join-Path $repository 'artifacts/resume-bottleneck-20261107/os'
$controlRoot = Join-Path $outputRoot 'control'
$profile = Join-Path $outputRoot 'resume-bottleneck.wprp'
$wpr = Join-Path $env:SystemRoot 'System32/wpr.exe'
if (!(Test-Path -LiteralPath $profile -PathType Leaf)) { throw 'The reviewed WPR profile is missing.' }
[IO.Directory]::CreateDirectory($controlRoot) | Out-Null
function Write-Record($name, $value) {
    $destination = Join-Path $controlRoot $name
    if (Test-Path -LiteralPath $destination) { throw "Preserve existing evidence: $destination" }
    $temporary = "$destination.$PID.tmp"
    [IO.File]::WriteAllText($temporary, ($value | ConvertTo-Json -Depth 12), [Text.UTF8Encoding]::new($false))
    Move-Item -LiteralPath $temporary -Destination $destination
}
$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$elevated = ([Security.Principal.WindowsPrincipal]::new($identity)).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (!$elevated) {
    Write-Record 'unprivileged.json' @{status='ADMINISTRATOR_REQUIRED';pid=$PID;utc=[DateTime]::UtcNow.ToString('o');actualTraceStarted=$false}
    throw 'The current token is not elevated. Use the administrator project terminal.'
}
# CreateNew reserves this finite collector; do not silently reuse a stale owner.
$owner = [IO.File]::Open((Join-Path $controlRoot 'collector.owner'), [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::Read)
$owner.Dispose()
$instance = 'ResumeBottleneck-' + [Guid]::NewGuid().ToString('N')
$deadline = [DateTime]::UtcNow.AddMinutes(30)
$scriptHash = (Get-FileHash -LiteralPath $PSCommandPath -Algorithm SHA256).Hash
$profileHash = (Get-FileHash -LiteralPath $profile -Algorithm SHA256).Hash
Write-Record 'ready.json' @{status='WAITING_FOR_FIXED_CAPTURE_REQUEST';administrator=$true;pid=$PID;instance=$instance;utc=[DateTime]::UtcNow.ToString('o');expiresUtc=$deadline.ToString('o');scriptSha256=$scriptHash;profileSha256=$profileHash;slots=@('player','studio');maximumCaptureSeconds=100;loggingMode='File'}
Write-Host 'Recorder ready: Player then Studio; 30 minutes total waiting, up to 100 seconds per capture.'
foreach ($slot in @('player','studio')) {
    $request = Join-Path $controlRoot "$slot.request"
    while (!(Test-Path -LiteralPath $request)) {
        if ([DateTime]::UtcNow -ge $deadline) { Write-Record 'expired.json' @{status='EXPIRED';slot=$slot;utc=[DateTime]::UtcNow.ToString('o')}; return }
        Start-Sleep -Milliseconds 200
    }
    if ([DateTime]::UtcNow -ge $deadline) { Write-Record 'expired.json' @{status='EXPIRED';slot=$slot;utc=[DateTime]::UtcNow.ToString('o')}; return }
    $message = Get-Content -LiteralPath $request -Raw | ConvertFrom-Json
    if ($message.version -ne 'resume-bottleneck-request/1' -or $message.slot -ne $slot) { throw 'Invalid fixed-slot capture request.' }
    if ((Get-FileHash -LiteralPath $profile -Algorithm SHA256).Hash -ne $profileHash -or (Get-FileHash -LiteralPath $PSCommandPath -Algorithm SHA256).Hash -ne $scriptHash) { throw 'Collector/profile changed after admission.' }
    $etl = Join-Path $outputRoot "$slot.etl"
    $temporaryRoot = Join-Path $outputRoot "$slot-temporary"
    if ((Test-Path -LiteralPath $etl) -or (Test-Path -LiteralPath $temporaryRoot)) { throw "Refusing to overwrite $slot evidence." }
    if (Test-Path -LiteralPath (Join-Path $controlRoot "$slot.stop")) { throw 'Stop marker exists before capture admission.' }
    if ([IO.DriveInfo]::new([IO.Path]::GetPathRoot($outputRoot)).AvailableFreeSpace -lt 30GB) { throw 'Insufficient free disk space for full-range trace.' }
    [IO.Directory]::CreateDirectory($temporaryRoot) | Out-Null
    $startUtc = [DateTime]::UtcNow
    $stopDeadline = $startUtc.AddSeconds(100)
    if ($deadline -lt $stopDeadline) { $stopDeadline = $deadline }
    # WPR documents -instancename as the last argument for every session command.
    $startOutput = & $wpr -start "${profile}!ResumeBottleneck" -filemode -recordtempto $temporaryRoot -instancename $instance 2>&1 | Out-String
    $startCode = $LASTEXITCODE
    Write-Record "$slot.start.json" @{exitCode=$startCode;output=$startOutput;utc=[DateTime]::UtcNow.ToString('o');requestedUtc=$startUtc.ToString('o');stopDeadlineUtc=$stopDeadline.ToString('o');instance=$instance;requestSha256=(Get-FileHash -LiteralPath $request -Algorithm SHA256).Hash;profileSha256=$profileHash}
    if ($startCode -ne 0) { throw "WPR start failed; no other session will be stopped: $startOutput" }
    $stopReason = 'TIME_LIMIT'
    try {
        while ([DateTime]::UtcNow -lt $stopDeadline) {
            if (Test-Path -LiteralPath (Join-Path $controlRoot "$slot.stop")) { $stopReason = 'OWNER_STOP'; break }
            if ([IO.DriveInfo]::new([IO.Path]::GetPathRoot($outputRoot)).AvailableFreeSpace -lt 15GB) { $stopReason = 'DISK_RESERVE'; break }
            Start-Sleep -Milliseconds 100
        }
    } finally {
        $stopRequestedUtc = [DateTime]::UtcNow
        $stopOutput = & $wpr -stop $etl -skipPdbGen -instancename $instance 2>&1 | Out-String
        $stopCode = $LASTEXITCODE
        $exists = Test-Path -LiteralPath $etl -PathType Leaf
        $etlHash = if ($exists) { (Get-FileHash -LiteralPath $etl -Algorithm SHA256).Hash } else { $null }
        Write-Record "$slot.stop.json" @{exitCode=$stopCode;output=$stopOutput;reason=$stopReason;requestedUtc=$stopRequestedUtc.ToString('o');utc=[DateTime]::UtcNow.ToString('o');instance=$instance;etl=$etl;exists=$exists;sha256=$etlHash;scope='Capture limited to requested interval; WPR final merge duration is separate. ETL loss and full-range coverage still require offline validation.'}
        if ($stopCode -ne 0) {
            # Only the successfully started unique instance can be cancelled.
            $cancelOutput = & $wpr -cancel -instancename $instance 2>&1 | Out-String
            Write-Record "$slot.cancel.json" @{exitCode=$LASTEXITCODE;output=$cancelOutput;instance=$instance}
            throw "WPR stop failed: $stopOutput"
        }
        if (!$exists) { throw 'WPR returned success without the requested ETL.' }
    }
}
Write-Record 'complete.json' @{status='CAPTURED_NOT_ANALYZED';utc=[DateTime]::UtcNow.ToString('o');instance=$instance}
