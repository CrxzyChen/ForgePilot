param(
    [Parameter(Mandatory=$true)][int]$CoordinatorPid,
    [Parameter(Mandatory=$true)][long]$CoordinatorBirthUnixMs,
    [Parameter(Mandatory=$true)][string]$MatrixPath
)
$ErrorActionPreference = 'Stop'
$taskRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
Set-Location -LiteralPath $taskRoot
$matrixFile = (Resolve-Path -LiteralPath $MatrixPath).Path
$matrixProcess = Get-Process -Id $CoordinatorPid
# Hold the actual kernel process handle before waiting; PID reuse cannot switch it.
[void]$matrixProcess.Handle
if (([DateTimeOffset]$matrixProcess.StartTime).ToUnixTimeMilliseconds() -ne $CoordinatorBirthUnixMs) {
    throw 'Coordinator creation identity mismatch'
}
$processInfo = Get-CimInstance Win32_Process -Filter "ProcessId=$CoordinatorPid"
if ($processInfo.CommandLine -notmatch 'scripts[\\/]engine[\\/]measure-r17-workbench-capture-cost-pair-v2\.mjs') {
    throw 'Unexpected coordinator command'
}
$initial = Get-Content -LiteralPath $matrixFile -Raw | ConvertFrom-Json
if ($initial.status -ne 'RUNNING' -or $initial.identity -ne 'r17-workbench-capture-cost-pair/2' -or $initial.mode -ne 'FULL_PER_SLOT_PAIR') {
    throw 'This waiter requires the already-running full matrix'
}
function File-Reference([string]$Path) {
    $resolved = (Resolve-Path -LiteralPath $Path).Path
    return @{path=$resolved;sha256=(Get-FileHash -LiteralPath $resolved -Algorithm SHA256).Hash.ToLowerInvariant()}
}
function Write-Record([string]$Path, $Value) {
    [IO.File]::WriteAllText($Path, ($Value | ConvertTo-Json -Depth 10) + "`n", [Text.UTF8Encoding]::new($false))
}
$sources = @(
    File-Reference (Join-Path $PSScriptRoot 'run-r17-workbench-capture-pair-verification-v2.py')
    File-Reference (Join-Path $PSScriptRoot 'verify-r17-workbench-capture-cost-pair-v2.py')
    File-Reference (Join-Path $PSScriptRoot 'r17_authoring_source_oracle.py')
    File-Reference (Join-Path $PSScriptRoot 'r17_authoring_pair_source_oracle.py')
    File-Reference $PSCommandPath
)
$pythonExecutable = (Get-Command python -CommandType Application | Select-Object -First 1).Source
$pythonReference = File-Reference $pythonExecutable
$queueDirectory = Join-Path (Split-Path -Parent (Split-Path -Parent $matrixFile)) ('queued-verification-' + [Guid]::NewGuid().ToString('N'))
[void][IO.Directory]::CreateDirectory($queueDirectory)
foreach ($source in $sources) {
    Copy-Item -LiteralPath $source.path -Destination (Join-Path $queueDirectory ([IO.Path]::GetFileName($source.path)))
}
$before = @{identity='r17-full-capture-pair-verification-queue/2';coordinator=@{pid=$CoordinatorPid;birthUnixMs=$CoordinatorBirthUnixMs;commandLine=$processInfo.CommandLine};waiterPid=$PID;matrix=$matrixFile;sources=$sources;python=$pythonReference;command=@($pythonExecutable,'-X','utf8',$sources[0].path,$matrixFile);qualification='NOT_RUN';formalAdmission=$false}
Write-Record (Join-Path $queueDirectory 'before.json') $before
$statePath = Join-Path $queueDirectory 'state.json'
Write-Record $statePath @{status='WAITING_FOR_OWNED_COORDINATOR';matrix=$matrixFile;waiterPid=$PID;formalAdmission=$false}
@{queue=$queueDirectory;status='WAITING_FOR_OWNED_COORDINATOR';waiterPid=$PID} | ConvertTo-Json -Compress
$matrixProcess.WaitForExit()
$matrixProcess.Dispose()
if (Test-Path -LiteralPath (Join-Path $queueDirectory 'cancel-request.json')) {
    Write-Record $statePath @{status='CANCELLED_BEFORE_VERIFICATION';formalAdmission=$false}
    exit 0
}
try {
    foreach ($source in @($sources) + @($pythonReference)) {
        if ((File-Reference $source.path).sha256 -ne $source.sha256) { throw ('Verification input changed: ' + $source.path) }
    }
    $terminal = Get-Content -LiteralPath $matrixFile -Raw | ConvertFrom-Json
    if ($terminal.status -ne 'COLLECTED_CAPTURE_PAIR_FULL_REQUIRES_REVIEW' -or $terminal.mode -ne 'FULL_PER_SLOT_PAIR' -or $terminal.cells.Count -ne 18) {
        throw ('Sampling did not complete: ' + $terminal.status)
    }
    Write-Record $statePath @{status='RUNNING_INDEPENDENT_VERIFICATION';matrix=(File-Reference $matrixFile);formalAdmission=$false}
    & $pythonExecutable -X utf8 $sources[0].path $matrixFile 1> (Join-Path $queueDirectory 'verification.stdout.txt') 2> (Join-Path $queueDirectory 'verification.stderr.txt')
    $verificationExit = $LASTEXITCODE
    Write-Record $statePath @{status='VERIFICATION_PROCESS_EXITED';exitCode=$verificationExit;stdout=(File-Reference (Join-Path $queueDirectory 'verification.stdout.txt'));stderr=(File-Reference (Join-Path $queueDirectory 'verification.stderr.txt'));qualification='NOT_RUN';formalAdmission=$false}
    Get-Content -LiteralPath (Join-Path $queueDirectory 'verification.stdout.txt')
    if ($verificationExit -ne 0) { Get-Content -LiteralPath (Join-Path $queueDirectory 'verification.stderr.txt') }
    exit $verificationExit
} catch {
    Write-Record $statePath @{status='VERIFICATION_NOT_STARTED_OR_FAILED';error=$_.Exception.Message;qualification='NOT_RUN';formalAdmission=$false}
    throw
}
