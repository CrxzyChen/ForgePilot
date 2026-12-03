$ErrorActionPreference = 'Stop'
$descriptorPath = 'docs/testing/R10-THREAD-CPU-PROBE-v1.json'
$descriptor = Get-Content -LiteralPath $descriptorPath -Raw | ConvertFrom-Json
$files = @($descriptorPath, 'scripts/r10/probe-thread-cpu.ps1')
$hashes = [ordered]@{}
foreach ($file in $files) { $hashes[$file] = (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash }
$output = Join-Path 'artifacts/r10-thread-cpu-probe-v1' ('run-' + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $output -Force | Out-Null
$samples = @()
$status = 'ERROR'
$failure = $null
$hashesVerified = $false
try {
    Add-Type -TypeDefinition @'
using System;
using System.Diagnostics;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Threading;
public static class R10ThreadCpuProbe {
    [StructLayout(LayoutKind.Sequential)]
    public struct FileTime { public uint Low, High; public ulong Value { get { return ((ulong)High << 32) | Low; } } }
    [DllImport("kernel32.dll")] static extern IntPtr GetCurrentThread();
    [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
    [DllImport("kernel32.dll", SetLastError=true)]
    static extern bool GetThreadTimes(IntPtr thread, out FileTime creation, out FileTime exit, out FileTime kernel, out FileTime user);
    [DllImport("kernel32.dll", SetLastError=true)]
    static extern bool QueryThreadCycleTime(IntPtr thread, out ulong cycles);
    public sealed class Counter {
        public string Kernel100ns, User100ns, Cycles;
        public uint ThreadId;
    }
    public sealed class Sample {
        public string Kind;
        public double ElapsedMs;
        public Counter Before, After;
    }
    static Counter Read() {
        FileTime creation, exit, kernel, user; ulong cycles;
        IntPtr thread = GetCurrentThread();
        if (!GetThreadTimes(thread, out creation, out exit, out kernel, out user)) throw new Win32Exception(Marshal.GetLastWin32Error());
        if (!QueryThreadCycleTime(thread, out cycles)) throw new Win32Exception(Marshal.GetLastWin32Error());
        return new Counter { Kernel100ns=kernel.Value.ToString(), User100ns=user.Value.ToString(), Cycles=cycles.ToString(), ThreadId=GetCurrentThreadId() };
    }
    public static Sample Measure(bool sleep, int milliseconds) {
        Counter before = Read();
        long start = Stopwatch.GetTimestamp();
        if (sleep) Thread.Sleep(milliseconds);
        else while ((Stopwatch.GetTimestamp() - start) * 1000.0 / Stopwatch.Frequency < milliseconds) { Thread.SpinWait(64); }
        long end = Stopwatch.GetTimestamp();
        Counter after = Read();
        if (before.ThreadId != after.ThreadId) throw new Exception("Measured thread changed");
        return new Sample { Kind=sleep ? "sleep" : "busy", Before=before, After=after, ElapsedMs=(end-start)*1000.0/Stopwatch.Frequency };
    }
}
'@
    for ($i = 0; $i -lt $descriptor.warmupBusySamples; $i++) {
        $sample = [R10ThreadCpuProbe]::Measure($false, $descriptor.busyTargetMs)
        $samples += [ordered]@{ phase='warmup'; index=$i; measurement=$sample }
    }
    foreach ($kind in @('busy', 'sleep')) {
        $count = if ($kind -eq 'busy') { $descriptor.busySamples } else { $descriptor.sleepSamples }
        $targetMs = if ($kind -eq 'busy') { $descriptor.busyTargetMs } else { $descriptor.sleepTargetMs }
        for ($i = 0; $i -lt $count; $i++) {
            $sample = [R10ThreadCpuProbe]::Measure(($kind -eq 'sleep'), $targetMs)
            $samples += [ordered]@{ phase='sample'; index=$i; measurement=$sample }
        }
    }
    $hashesVerified = $true
    foreach ($file in $files) {
        if ($hashes[$file] -ne (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash) { $hashesVerified = $false }
    }
    if (-not $hashesVerified) { throw 'Probe source changed' }
    $status = 'COMPLETE'
} catch { $failure = $_.Exception.Message }
$analysis = @()
foreach ($kind in @('busy', 'sleep')) {
    $rows = @($samples | Where-Object { $_.phase -eq 'sample' -and $_.measurement.Kind -eq $kind })
    $deltas = @($rows | ForEach-Object {
        $m = $_.measurement
        ([decimal]$m.After.Kernel100ns - [decimal]$m.Before.Kernel100ns) + ([decimal]$m.After.User100ns - [decimal]$m.Before.User100ns)
    })
    $positive = @($deltas | Where-Object { $_ -gt 0 } | Sort-Object)
    $analysis += [ordered]@{
        kind=$kind; count=$rows.Count; zeroCpuDeltas=@($deltas | Where-Object { $_ -eq 0 }).Count
        minimumPositiveCpuDelta100ns=if ($positive.Count) { [string]$positive[0] } else { $null }
        distinctCpuDeltas100ns=@($deltas | Sort-Object -Unique | ForEach-Object { [string]$_ })
    }
}
$result = [ordered]@{
    revision=$descriptor.revision; status=$status; qualification='NOT_RUN'; recordedAt=[DateTime]::UtcNow.ToString('o')
    os=[Environment]::OSVersion.VersionString; processId=$PID; stopwatchFrequency=[Diagnostics.Stopwatch]::Frequency
    samples=$samples; analysis=$analysis; sourceHashes=$hashes; hashesVerified=$hashesVerified; error=$failure
}
$result | ConvertTo-Json -Depth 9 | Set-Content -LiteralPath (Join-Path $output 'result.json') -Encoding UTF8
[ordered]@{status=$status; output=$output; analysis=$analysis; error=$failure} | ConvertTo-Json -Depth 5
if ($status -ne 'COMPLETE') { exit 1 }
