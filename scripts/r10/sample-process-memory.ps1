param([int]$TargetProcessId, [string]$OutputPath)
$ErrorActionPreference = 'Stop'
$samples = [System.Collections.Generic.List[object]]::new()
$timer = [System.Diagnostics.Stopwatch]::StartNew()
try {
    $targetProcess = [System.Diagnostics.Process]::GetProcessById($TargetProcessId)
    while ($timer.Elapsed.TotalSeconds -lt 160) {
        $targetProcess.Refresh()
        if ($targetProcess.HasExited) { break }
        $samples.Add([ordered]@{
            elapsedMs = $timer.Elapsed.TotalMilliseconds
            privateBytes = $targetProcess.PrivateMemorySize64
            workingSetBytes = $targetProcess.WorkingSet64
            cpuSeconds = $targetProcess.TotalProcessorTime.TotalSeconds
        })
        Start-Sleep -Milliseconds 500
    }
} catch {
    if ($samples.Count -eq 0) { throw }
}
[ordered]@{ processId = $TargetProcessId; samples = $samples; scope = 'Windows process private bytes and working set, 500ms polling; excludes GPU memory' } |
    ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $OutputPath -Encoding utf8
