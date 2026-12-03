# Finite elevated system recorder only. It never launches/elevates a game,
# changes GPU/power/affinity policy, installs tools, or stops another session.
[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'
$repository = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$artifactRoot = Join-Path $repository 'artifacts/resume-off-tails-20261108'
$outputRoot = Join-Path $artifactRoot 'os'
$controlRoot = Join-Path $outputRoot 'control'
$profile = Join-Path $outputRoot 'resume-off-tails.wprp'
$protocol = Join-Path $outputRoot 'capture-protocol.json'
$bindingPath = Join-Path $artifactRoot 'run-bindings-os-01.json'
$wpr = Join-Path $env:SystemRoot 'System32/wpr.exe'
$slots = @(
    @{ slot='vulkan-studio'; label='vulkan-off-studio-tails-01'; backend='Vulkan'; mode='studio' },
    @{ slot='dx12-player'; label='dx12-off-player-tails-01'; backend='Dx12'; mode='player' }
)
if (!(Test-Path -LiteralPath $profile -PathType Leaf) -or !(Test-Path -LiteralPath $protocol -PathType Leaf)) { throw 'Reviewed capture profile/protocol is missing.' }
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
function Read-Control($path, $version, $slotSpec, $instance) {
    if ((Get-Item -LiteralPath $path).Length -gt 8192) { throw 'Control record exceeds its finite bound.' }
    $message = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
    if ($message.version -ne $version -or $message.slot -ne $slotSpec.slot -or $message.label -ne $slotSpec.label -or $message.backend -ne $slotSpec.backend -or $message.mode -ne $slotSpec.mode -or $message.backendValidation -ne 'off' -or $message.instance -ne $instance) {
        throw 'Invalid fixed-slot, expected-backend or collector-instance control record.'
    }
    return $message
}
function Invoke-FixedCapture($slotSpec, $instance) {
    $slot = $slotSpec.slot
    $request = Join-Path $controlRoot "$slot.request"
    while (!(Test-Path -LiteralPath $request)) {
        if ([DateTime]::UtcNow -ge $deadline) { throw "Request deadline expired for $slot" }
        Start-Sleep -Milliseconds 200
    }
    if ([DateTime]::UtcNow -ge $deadline) { throw "Request deadline expired for $slot" }
    $message = Read-Control $request 'resume-off-tails-request/1' $slotSpec $instance
    if ((Get-FileHash -LiteralPath $profile -Algorithm SHA256).Hash -ne $profileHash -or (Get-FileHash -LiteralPath $PSCommandPath -Algorithm SHA256).Hash -ne $scriptHash -or (Get-FileHash -LiteralPath $protocol -Algorithm SHA256).Hash -ne $protocolHash) { throw 'Collector/profile/protocol changed after admission.' }
    if (!$message.runBinding -or ![IO.Path]::IsPathRooted([string]$message.runBinding.path) -or [IO.Path]::GetFullPath([string]$message.runBinding.path) -ne [IO.Path]::GetFullPath($bindingPath)) { throw 'Request does not identify the fixed run binding.' }
    if (!(Test-Path -LiteralPath $bindingPath -PathType Leaf) -or (Get-Item -LiteralPath $bindingPath).Length -gt 4MB) { throw 'Fixed run binding missing or outside finite size.' }
    $bindingHash = (Get-FileHash -LiteralPath $bindingPath -Algorithm SHA256).Hash
    if ($message.runBinding.sha256 -notmatch '^[a-fA-F0-9]{64}$' -or $message.runBinding.sha256 -ne $bindingHash) { throw 'Run binding hash changed.' }
    $etl = Join-Path $outputRoot "$slot.etl"
    $temporaryRoot = Join-Path $outputRoot "$slot-temporary"
    $stopMarker = Join-Path $controlRoot "$slot.stop"
    if ((Test-Path -LiteralPath $etl) -or (Test-Path -LiteralPath $temporaryRoot) -or (Test-Path -LiteralPath $stopMarker)) { throw 'Refusing to overwrite prior trace evidence or consume an early stop marker.' }
    if ([IO.DriveInfo]::new([IO.Path]::GetPathRoot($outputRoot)).AvailableFreeSpace -lt 60GB) { throw 'Insufficient free disk space for bounded trace and merge.' }
    [IO.Directory]::CreateDirectory($temporaryRoot) | Out-Null
    $startUtc = [DateTime]::UtcNow
    $stopDeadline = $startUtc.AddSeconds(100)
    if ($deadline -lt $stopDeadline) { $stopDeadline = $deadline }
    # -instancename is last; only this unique slot instance may be stopped.
    $startOutput = & $wpr -start "${profile}!ResumeOffTails" -filemode -recordtempto $temporaryRoot -instancename $instance 2>&1 | Out-String
    $startCode = $LASTEXITCODE
    if ($startCode -ne 0) {
        Write-Record "$slot.start.json" @{exitCode=$startCode;output=$startOutput;utc=[DateTime]::UtcNow.ToString('o');requestedUtc=$startUtc.ToString('o');instance=$instance;slot=$slot;label=$slotSpec.label;expectedBackend=$slotSpec.backend;mode=$slotSpec.mode;backendValidation='off';actualTraceStarted=$false}
        throw "WPR start failed; no other session will be stopped: $startOutput"
    }
    $stopReason = 'TIME_LIMIT'
    try {
        Write-Record "$slot.start.json" @{exitCode=$startCode;output=$startOutput;utc=[DateTime]::UtcNow.ToString('o');requestedUtc=$startUtc.ToString('o');stopDeadlineUtc=$stopDeadline.ToString('o');instance=$instance;slot=$slot;label=$slotSpec.label;expectedBackend=$slotSpec.backend;mode=$slotSpec.mode;backendValidation='off';requestSha256=(Get-FileHash -LiteralPath $request -Algorithm SHA256).Hash;runBindingSha256=$bindingHash;profileSha256=$profileHash;actualTraceStarted=$true}
        while ([DateTime]::UtcNow -lt $stopDeadline) {
            if (Test-Path -LiteralPath $stopMarker) {
                $stopReason = 'INVALID_STOP_RECORD'
                $stop = Read-Control $stopMarker 'resume-off-tails-stop/1' $slotSpec $instance
                $stopReason = 'OWNER_STOP'
                break
            }
            if ([IO.DriveInfo]::new([IO.Path]::GetPathRoot($outputRoot)).AvailableFreeSpace -lt 30GB) { $stopReason = 'DISK_RESERVE'; break }
            Start-Sleep -Milliseconds 100
        }
    } finally {
        $stopRequestedUtc = [DateTime]::UtcNow
        $stopOutput = & $wpr -stop $etl -skipPdbGen -instancename $instance 2>&1 | Out-String
        $stopCode = $LASTEXITCODE
        # Cancel our own instance before evidence writes if stop failed.
        # An acknowledgement I/O error must never leave a started trace active.
        $cancelRecord = $null
        if ($stopCode -ne 0) {
            $cancelOutput = & $wpr -cancel -instancename $instance 2>&1 | Out-String
            $cancelRecord = @{exitCode=$LASTEXITCODE;output=$cancelOutput;instance=$instance;slot=$slot}
        }
        $exists = Test-Path -LiteralPath $etl -PathType Leaf
        $etlHash = if ($exists) { (Get-FileHash -LiteralPath $etl -Algorithm SHA256).Hash } else { $null }
        Write-Record "$slot.stop.json" @{exitCode=$stopCode;output=$stopOutput;reason=$stopReason;requestedUtc=$stopRequestedUtc.ToString('o');utc=[DateTime]::UtcNow.ToString('o');instance=$instance;slot=$slot;label=$slotSpec.label;expectedBackend=$slotSpec.backend;mode=$slotSpec.mode;backendValidation='off';etl=$etl;exists=$exists;sha256=$etlHash;captureWallSeconds=($stopRequestedUtc-$startUtc).TotalSeconds;runBindingSha256=$bindingHash;scope='Continuous File trace requested immediately after ordinary READY through the 79.5s observation end, bounded at100s. WPR merge/rundown is separate; verify actual [30s,62s] and retained range, exact backend/PID/TID, loss and identity offline. Cold startup is excluded; no GPU-active or full-lifecycle claim.'}
        if ($cancelRecord) { Write-Record "$slot.cancel.json" $cancelRecord }
        if ($stopCode -ne 0) { throw "WPR stop failed: $stopOutput" }
        if (!$exists) { throw 'WPR returned success without the requested ETL.' }
    }
    Write-Record "$slot.complete.json" @{status='CAPTURED_NOT_ANALYZED';utc=[DateTime]::UtcNow.ToString('o');instance=$instance;slot=$slot;label=$slotSpec.label;expectedBackend=$slotSpec.backend}
}
$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$elevated = ([Security.Principal.WindowsPrincipal]::new($identity)).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (!$elevated) {
    Write-Record 'unprivileged.json' @{status='ADMINISTRATOR_REQUIRED';pid=$PID;utc=[DateTime]::UtcNow.ToString('o');actualTraceStarted=$false}
    throw 'The current token is not elevated. Use the administrator project terminal.'
}
$owner = [IO.File]::Open((Join-Path $controlRoot 'collector.owner'), [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::Read)
$owner.Dispose()
$instance = 'ResumeOffTails-' + [Guid]::NewGuid().ToString('N')
$deadline = [DateTime]::UtcNow.AddMinutes(20)
$scriptHash = (Get-FileHash -LiteralPath $PSCommandPath -Algorithm SHA256).Hash
$profileHash = (Get-FileHash -LiteralPath $profile -Algorithm SHA256).Hash
$protocolHash = (Get-FileHash -LiteralPath $protocol -Algorithm SHA256).Hash
$descriptors = @($slots | ForEach-Object { @{slot=$_.slot;label=$_.label;backend=$_.backend;mode=$_.mode;instance="$instance-$($_.slot)"} })
Write-Record 'ready.json' @{status='WAITING_FOR_FIXED_CAPTURE_REQUESTS';administrator=$true;pid=$PID;instance=$instance;utc=[DateTime]::UtcNow.ToString('o');expiresUtc=$deadline.ToString('o');scriptSha256=$scriptHash;profileSha256=$profileHash;protocolSha256=$protocolHash;slots=$descriptors;maximumCaptureSeconds=100;loggingMode='File';scope='Two sequential ordinary-entry observations: Vulkan Studio then DX12 Player, native validationoff. File trace bounded100s each. Actual backend, retained coverage and zero loss require separate verification.'}
Write-Host 'Recorder ready: fixed Vulkan Studio then DX12 Player slots; total wait20min, each capture<=100s. No game is elevated.'
$completed = @()
try {
    foreach ($spec in $descriptors) {
        Invoke-FixedCapture $spec $spec.instance
        $completed += $spec.slot
    }
    Write-Record 'complete.json' @{status='CAPTURED_NOT_ANALYZED';utc=[DateTime]::UtcNow.ToString('o');instance=$instance;completedSlots=$completed}
} catch {
    Write-Record 'failed.json' @{status='FAILED_RETAINED';utc=[DateTime]::UtcNow.ToString('o');instance=$instance;completedSlots=$completed;message=$_.Exception.Message}
    throw
}
