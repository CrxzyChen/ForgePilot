$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class R10EnvironmentCounters {
    [StructLayout(LayoutKind.Sequential)]
    public struct Power { public byte ACLineStatus, BatteryFlag, BatteryLifePercent, SystemStatusFlag; public uint BatteryLifeTime, BatteryFullLifeTime; }
    [DllImport("kernel32.dll", SetLastError=true)]
    public static extern bool GetSystemTimes(out long idle, out long kernel, out long user);
    [DllImport("kernel32.dll", SetLastError=true)]
    public static extern bool GetSystemPowerStatus(out Power power);
}
'@
$logicalProcessors = [int](Get-CimInstance Win32_ComputerSystem).NumberOfLogicalProcessors
if ($logicalProcessors -lt 1 -or $logicalProcessors -gt 64) { throw 'Unsupported processor-group scope' }
$timer = [System.Diagnostics.Stopwatch]::StartNew()
while ($null -ne ($requestLine = [Console]::ReadLine())) {
    try {
        $request = ConvertFrom-Json $requestLine
        $rows = @()
        $targetIds = @($request.ids) + @($PID) | Select-Object -Unique
        foreach ($targetId in $targetIds) {
            $target = [System.Diagnostics.Process]::GetProcessById([int]$targetId)
            try {
                $target.Refresh()
                $rows += [ordered]@{ pid = [int]$targetId; startTicks = [string]$target.StartTime.ToUniversalTime().Ticks; cpuTicks = [string]$target.TotalProcessorTime.Ticks }
            } finally { $target.Dispose() }
        }
        [long]$idleTicks = 0; [long]$kernelTicks = 0; [long]$userTicks = 0
        if (-not [R10EnvironmentCounters]::GetSystemTimes([ref]$idleTicks, [ref]$kernelTicks, [ref]$userTicks)) { throw 'GetSystemTimes failed' }
        $power = New-Object R10EnvironmentCounters+Power
        if (-not [R10EnvironmentCounters]::GetSystemPowerStatus([ref]$power)) { throw 'GetSystemPowerStatus failed' }
        $result = [ordered]@{ logicalProcessors = $logicalProcessors; elapsedMs = $timer.Elapsed.TotalMilliseconds; acLineStatus = [int]$power.ACLineStatus; idleTicks = [string]$idleTicks; kernelTicks = [string]$kernelTicks; userTicks = [string]$userTicks; samplerPid = $PID; processes = $rows }
    } catch { $result = [ordered]@{ error = $_.Exception.Message } }
    [Console]::WriteLine((ConvertTo-Json -InputObject $result -Depth 4 -Compress))
}
