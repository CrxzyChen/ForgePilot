param(
    [Parameter(Mandatory = $true)][string]$PackagePath,
    [Parameter(Mandatory = $true)][string]$OutputDirectory,
    [string]$PlayerPath = 'target/debug/ai-game-player.exe'
)
$ErrorActionPreference = 'Stop'
$player = (Resolve-Path -LiteralPath $PlayerPath).Path
$package = (Resolve-Path -LiteralPath $PackagePath).Path
if (Test-Path -LiteralPath $OutputDirectory) { throw 'Use a new evidence directory.' }
$evidence = (New-Item -ItemType Directory -Path $OutputDirectory).FullName
$capture = Join-Path $evidence 'frame.png'
Add-Type -Namespace ForgePilotSmoke -Name Native -MemberDefinition @'
[System.Runtime.InteropServices.DllImport("user32.dll")]
public static extern System.IntPtr GetForegroundWindow();
[System.Runtime.InteropServices.DllImport("user32.dll")]
public static extern uint GetWindowThreadProcessId(System.IntPtr window, out uint processId);
'@
$child = Start-Process -FilePath $player -ArgumentList @(
    '--package', ('"' + $package + '"'), '--smoke', '1', '--smoke-tick', '1',
    '--smoke-capture', ('"' + $capture + '"')
) -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $evidence 'player.json') -RedirectStandardError (Join-Path $evidence 'player.stderr.log')
$timer = [Diagnostics.Stopwatch]::StartNew()
$samples = 0
$focusViolations = 0
try {
    while (-not $child.HasExited) {
        [uint32]$foregroundProcess = 0
        [void][ForgePilotSmoke.Native]::GetWindowThreadProcessId(
            [ForgePilotSmoke.Native]::GetForegroundWindow(), [ref]$foregroundProcess)
        $samples++
        if ($foregroundProcess -eq $child.Id) { $focusViolations++ }
        if ($timer.Elapsed.TotalSeconds -gt 45) { throw 'Smoke capture timed out.' }
        Start-Sleep -Milliseconds 10
        $child.Refresh()
    }
    $child.WaitForExit()
    if ($child.ExitCode -ne 0) { throw "Player failed: $(Get-Content (Join-Path $evidence 'player.stderr.log') -Raw)" }
    if ($samples -eq 0 -or $focusViolations -ne 0) { throw "Foreground focus violations: $focusViolations / $samples" }
    $report = Get-Content (Join-Path $evidence 'player.json') -Raw | ConvertFrom-Json
    if ($report.renderer -ne 'wgpu-surface' -or -not $report.capturedGpuFrame -or $report.framesPresented -ne 1 -or $report.ticksExecuted -ne 1) {
        throw 'Expected an actual native GPU frame at tick 1.'
    }
    [PSCustomObject]@{
        gate = 'Native smoke window does not steal foreground focus'
        result = 'passed'
        samples = $samples
        focusViolations = $focusViolations
        frameSha256 = (Get-FileHash -LiteralPath $capture -Algorithm SHA256).Hash.ToLowerInvariant()
        evidence = $evidence
    } | ConvertTo-Json
} finally {
    if (-not $child.HasExited) { $child.Kill(); $child.WaitForExit() }
    $child.Dispose()
}
