# Run this script in the owner's elevated project terminal. It never launches
# game processes elevated, changes CPU affinity, installs tools, or stops an
# unrelated recording. Request files select only the two fixed capture slots.
[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'
$repository = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$outputRoot = Join-Path $repository 'artifacts/g07-submit-wait-20261031/os'
$controlRoot = Join-Path $outputRoot 'control'
$profile = Join-Path $PSScriptRoot 'n08-scheduling.wprp'
$wpr = Join-Path $env:SystemRoot 'System32/wpr.exe'
[IO.Directory]::CreateDirectory($controlRoot) | Out-Null
function Write-Record($name, $value) {
    $destination = Join-Path $controlRoot $name
    $temporary = "$destination.$PID.tmp"
    [IO.File]::WriteAllText($temporary, ($value | ConvertTo-Json -Depth 8), [Text.UTF8Encoding]::new($false))
    Move-Item -LiteralPath $temporary -Destination $destination -Force
}
$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$elevated = ([Security.Principal.WindowsPrincipal]::new($identity)).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (!$elevated) {
    Write-Record 'unprivileged.json' @{status='ADMINISTRATOR_REQUIRED';pid=$PID;utc=[DateTime]::UtcNow.ToString('o')}
    throw 'The current token is not elevated. Use the administrator project terminal.'
}
if (Test-Path -LiteralPath (Join-Path $controlRoot 'ready.json')) { throw 'This capture directory already has an owner. Do not overwrite previous evidence.' }
$instance = 'G07SubmitWait-' + [Guid]::NewGuid().ToString('N')
$deadline = [DateTime]::UtcNow.AddMinutes(45)
Write-Record 'ready.json' @{status='WAITING_FOR_FIXED_CAPTURE_REQUEST';administrator=$true;pid=$PID;instance=$instance;utc=[DateTime]::UtcNow.ToString('o');expiresUtc=$deadline.ToString('o');scriptSha256=(Get-FileHash -LiteralPath $PSCommandPath -Algorithm SHA256).Hash;profileSha256=(Get-FileHash -LiteralPath $profile -Algorithm SHA256).Hash}
Write-Host 'Administrator recorder ready; waiting for Player and Studio capture requests (45 minute limit; 120s per capture).'
foreach ($slot in @('player', 'studio')) {
    $request = Join-Path $controlRoot "$slot.request"
    while (!(Test-Path -LiteralPath $request)) {
        if ([DateTime]::UtcNow -ge $deadline) { Write-Record 'expired.json' @{status='EXPIRED';slot=$slot}; return }
        Start-Sleep -Milliseconds 200
    }
    $message = Get-Content -LiteralPath $request -Raw | ConvertFrom-Json
    if ($message.version -ne 'g07-submit-wait-request/1' -or $message.slot -ne $slot) { throw 'Invalid fixed-slot capture request' }
    $etl = Join-Path $outputRoot "$slot.etl"
    if (Test-Path -LiteralPath $etl) { throw "Refusing to overwrite $etl" }
    $temporaryRoot = Join-Path $outputRoot "$slot-temporary"
    [IO.Directory]::CreateDirectory($temporaryRoot) | Out-Null
    if ([IO.DriveInfo]::new([IO.Path]::GetPathRoot($outputRoot)).AvailableFreeSpace -lt 30GB) { throw 'Insufficient free disk space for bounded full trace.' }
    $startOutput = & $wpr -start "${profile}!N08Scheduling" -filemode -recordtempto $temporaryRoot -instancename $instance 2>&1 | Out-String
    $startCode = $LASTEXITCODE
    Write-Record "$slot.start.json" @{exitCode=$startCode;output=$startOutput;utc=[DateTime]::UtcNow.ToString('o');instance=$instance}
    if ($startCode -ne 0) { throw "WPR start failed: $startOutput" }
    try {
        $stopDeadline = [DateTime]::UtcNow.AddSeconds(120)
        while (!(Test-Path -LiteralPath (Join-Path $controlRoot "$slot.stop")) -and [DateTime]::UtcNow -lt $stopDeadline) {
            if ([IO.DriveInfo]::new([IO.Path]::GetPathRoot($outputRoot)).AvailableFreeSpace -lt 15GB) { Write-Record "$slot.disk-limit.json" @{status='STOPPED_DISK_RESERVE'}; break }
            Start-Sleep -Milliseconds 100
        }
    } finally {
        $stopOutput = & $wpr -stop $etl -instancename $instance -skipPdbGen 2>&1 | Out-String
        $stopCode = $LASTEXITCODE
        Write-Record "$slot.stop.json" @{exitCode=$stopCode;output=$stopOutput;utc=[DateTime]::UtcNow.ToString('o');instance=$instance;etl=$etl;exists=(Test-Path -LiteralPath $etl)}
        if ($stopCode -ne 0) {
            # Cancel only the instance that this script successfully started.
            $cancelOutput = & $wpr -cancel -instancename $instance 2>&1 | Out-String
            Write-Record "$slot.cancel.json" @{exitCode=$LASTEXITCODE;output=$cancelOutput;instance=$instance}
            throw "WPR stop failed: $stopOutput"
        }
    }
}
Write-Record 'complete.json' @{status='CAPTURED_NOT_ANALYZED';utc=[DateTime]::UtcNow.ToString('o')}
