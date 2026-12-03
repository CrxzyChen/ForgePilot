param([Parameter(Mandatory=$true)][string]$Trace, [Parameter(Mandatory=$true)][string]$Output)
$ErrorActionPreference = 'Stop'
$r16Root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$r16Artifacts = (Join-Path $r16Root 'artifacts') + [IO.Path]::DirectorySeparatorChar
$r16Trace = [IO.Path]::GetFullPath($Trace)
$r16Output = [IO.Path]::GetFullPath($Output)
if (-not $r16Trace.StartsWith($r16Artifacts, [StringComparison]::OrdinalIgnoreCase) -or -not $r16Output.StartsWith($r16Artifacts, [StringComparison]::OrdinalIgnoreCase)) { throw 'ARTIFACT_PATH_REQUIRED' }
if (-not [IO.File]::Exists($r16Trace)) { throw 'EXISTING_TRACE_REQUIRED' }
if ([IO.Directory]::Exists($r16Output)) { throw 'FRESH_OUTPUT_REQUIRED' }
$r16Tools = Join-Path $r16Artifacts 'engine-functional/r16-winheap-analysis-tools'
$r16Libraries = @('Processing', 'Processes', 'Metadata', 'Memory') | ForEach-Object {
    Join-Path $r16Tools "Microsoft.Windows.EventTracing.$_/lib/netstandard2.0/Microsoft.Windows.EventTracing.$_.dll"
}
$r16Toolkit = Join-Path $r16Tools 'Microsoft.Windows.EventTracing.Processing.Toolkit/build/x64/wpt'
$r16Inputs = @($PSCommandPath, $r16Trace, (Join-Path $r16Tools 'packages.json')) + $r16Libraries + @(Get-ChildItem -LiteralPath $r16Toolkit -File | ForEach-Object FullName)
$r16Hashes = @{}
foreach ($r16File in $r16Inputs) { $r16Hashes[$r16File] = (Get-FileHash -LiteralPath $r16File -Algorithm SHA256).Hash.ToLowerInvariant() }
foreach ($r16Library in $r16Libraries) { [void][Reflection.Assembly]::LoadFrom($r16Library) }
$r16Code = @'
using System;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;
using System.Collections.Generic;
using Microsoft.Windows.EventTracing;
public static class R16WinHeapSnapshotExport {
    public static object Run(string path, string output, string toolkit) {
        Directory.CreateDirectory(output);
        var settings = new TraceProcessorSettings {
            ToolkitPath = toolkit, AllowLostEvents = false,
            AllowTimeInversion = false, SuppressFirstTimeSetupMessage = true
        };
        var snapshots = new List<object>();
        using (var trace = TraceProcessor.Create(path, settings)) {
            var pending = trace.UseHeapSnapshots();
            var processes = trace.UseProcesses();
            var metadata = trace.UseMetadata();
            trace.Process();
            if (metadata.LostEventCount != 0 || metadata.LostBufferCount != 0)
                throw new Exception("TRACE_LOSS");
            foreach (var snapshot in pending.Result.Snapshots) {
                var name = "snapshot-" + snapshot.ProcessId + "-" + snapshot.Index + "-" + (snapshot.Is32Bit ? "32" : "64");
                long sizeSum = 0, referenceSum = 0, stackRows = 0;
                using (var file = new StreamWriter(new FileStream(Path.Combine(output, name + ".json-lines"), FileMode.CreateNew), new UTF8Encoding(false))) {
                    foreach (var allocation in snapshot.Allocations) {
                        var ips = allocation.StackInstructionPointers;
                        if (ips != null && ips.Count > 0) stackRows++;
                        sizeSum = checked(sizeSum + allocation.Size.Bytes);
                        referenceSum = checked(referenceSum + allocation.SnapshotReferenceCount);
                        file.WriteLine(JsonSerializer.Serialize(new {
                            address = allocation.AllocationAddress.Value.ToString("x"),
                            heap = allocation.HeapHandle.ToString("x"),
                            bytes = allocation.Size.Bytes,
                            referenceCount = allocation.SnapshotReferenceCount,
                            snapshotStackId = allocation.SnapshotUniqueStackId,
                            traceStackId = allocation.TraceUniqueStackId,
                            stack = ips == null ? null : ips.Select(ip => ip.Value.ToString("x")).ToArray()
                        }));
                    }
                }
                var process = snapshot.Process;
                var images = process == null ? null : process.Images.Select(image => new {
                    image.Path, image.ProcessId, image.Timestamp, image.Checksum,
                    start = image.AddressRange.BaseAddress.Value.ToString("x"), size = image.Size.Bytes,
                    loadNs = image.LoadTime?.Nanoseconds.ToString(), unloadNs = image.UnloadTime?.Nanoseconds.ToString(),
                    pdb = image.Pdb == null ? null : new { image.Pdb.Path, id = image.Pdb.Id.ToString("N"), image.Pdb.Age }
                }).ToArray();
                snapshots.Add(new {
                    name, snapshot.Index, snapshot.ProcessId, snapshot.Is32Bit,
                    timestampNs = snapshot.Timestamp.Nanoseconds.ToString(),
                    timestampUtc = snapshot.Timestamp.DateTimeOffset.ToString("O"),
                    allocationRows = snapshot.Allocations.Count, sizeSum, referenceSum, stackRows,
                    process = process == null ? null : new {
                        process.Id, process.ParentId, process.ImageName, process.CommandLine,
                        createUtc = process.CreateTime?.DateTimeOffset.ToString("O"),
                        exitUtc = process.ExitTime?.DateTimeOffset.ToString("O")
                    }, images
                });
            }
            return new {
                identity = "r16-winheap-snapshot-export/1", status = "DECODED_NOT_QUALIFIED",
                qualification = "NOT_RUN", snapshots,
                lostEvents = metadata.LostEventCount, lostBuffers = metadata.LostBufferCount,
                startUtc = metadata.StartTime.ToString("O"), stopUtc = metadata.StopTime.ToString("O"),
                scope = "Raw Microsoft TraceProcessing heap snapshot rows, instruction pointers and module identities. Size and reference-count fields exported separately; no assumed multiplication, RSS equivalence or exclusive retaining ownership."
            };
        }
    }
}
'@
$r16References = @(Get-ChildItem -LiteralPath (Join-Path $PSHOME 'ref') -Filter '*.dll' | ForEach-Object FullName) + $r16Libraries
Add-Type -TypeDefinition $r16Code -ReferencedAssemblies $r16References
$r16Result = [R16WinHeapSnapshotExport]::Run($r16Trace, $r16Output, $r16Toolkit)
$r16Changed = @($r16Inputs | Where-Object { (Get-FileHash -LiteralPath $_ -Algorithm SHA256).Hash.ToLowerInvariant() -ne $r16Hashes[$_] })
if ($r16Changed.Count -ne 0) { throw 'INPUT_CHANGED_DURING_DECODE' }
[ordered]@{result=$r16Result;hashes=$r16Hashes;changedInputs=$r16Changed} | ConvertTo-Json -Depth 12 | Set-Content -LiteralPath (Join-Path $r16Output 'export.json') -Encoding utf8
[ordered]@{status=$r16Result.status;snapshots=$r16Result.snapshots.Count;output=$r16Output} | ConvertTo-Json -Compress
