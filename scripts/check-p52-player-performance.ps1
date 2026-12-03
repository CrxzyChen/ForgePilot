param([Parameter(Mandatory=$true)][string]$Fixture,[int[]]$Counts=@(1,32,256),[int]$TargetTick=60,[string]$PlayerPath='target/debug/ai-game-player.exe')
$ErrorActionPreference='Stop'
$base=Get-Content -LiteralPath $Fixture -Raw | ConvertFrom-Json
$workspace=(Get-Location).Path
$output=Join-Path $workspace ('artifacts/p52-player-performance-'+[guid]::NewGuid().ToString('N').Substring(0,8))
New-Item -ItemType Directory -Path $output | Out-Null
$player=(Resolve-Path -LiteralPath $PlayerPath).Path
# Initialize the Windows counter provider before the measured child starts.
$null=Get-CimInstance Win32_PerfRawData_GPUPerformanceCounters_GPUProcessMemory -ErrorAction SilentlyContinue
$results=@()
foreach($count in $Counts) {
  $folder=Join-Path $output "instances-$count"
  New-Item -ItemType Directory -Path $folder | Out-Null
  Copy-Item -LiteralPath (Join-Path $base.report.outputDirectory 'game') -Destination $folder -Recurse
  $packagePath=Join-Path $folder 'game/player-package.json'
  $package=Get-Content -LiteralPath $packagePath -Raw | ConvertFrom-Json
  $source=$package.scene.objects | Where-Object { $_.components | Where-Object {$_.data.animation} } | Select-Object -First 1
  if(!$source){throw 'Missing animated fixture'}
  $other=@($package.scene.objects | Where-Object { $_.id -ne $source.id })
  $columns=[int][Math]::Ceiling([Math]::Sqrt($count))
  $objects=@()
  for($i=0;$i -lt $count;$i++) {
    $object=$source | ConvertTo-Json -Depth 80 | ConvertFrom-Json
    $object.id="object:performance-$i"; $object.order=$i
    foreach($component in $object.components) {
      $component.id="$($component.id)-$i"
      if($component.type -eq 'core:transform3d') {
        $spacing=2.4/$columns
        $component.data.position=[pscustomobject]@{x=($i%$columns)*$spacing-1.2+$spacing/2;y=[Math]::Floor($i/$columns)*$spacing-0.8;z=0}
        $component.data.scale=[pscustomobject]@{x=$spacing*0.65;y=$spacing*0.65;z=$spacing*0.65}
      }
      if($component.data.animation) {
        $component.data.animation.state.instanceId="animation-instance:performance-$i"
        $component.data.animation.state.loop=$true
      }
    }
    $objects+=$object
  }
  $package.scene.objects=@($objects)+$other
  $package.scenes.($package.entryScene)=$package.scene
  $package | ConvertTo-Json -Depth 90 | Set-Content -LiteralPath $packagePath
  $info=[Diagnostics.ProcessStartInfo]::new($player)
  $info.UseShellExecute=$false; $info.CreateNoWindow=$true
  $info.RedirectStandardOutput=$true; $info.RedirectStandardError=$true
  $info.WorkingDirectory=$folder
  foreach($arg in @('--package',$packagePath,'--smoke','60','--smoke-tick',"$TargetTick",'--smoke-capture',(Join-Path $folder 'frame.png'))){$info.ArgumentList.Add($arg)}
  $process=[Diagnostics.Process]::new(); $process.StartInfo=$info
  $watch=[Diagnostics.Stopwatch]::StartNew(); [void]$process.Start()
  $stdout=$process.StandardOutput.ReadToEndAsync(); $stderr=$process.StandardError.ReadToEndAsync()
  $memory=@(); $gpuSamples=@(); $iteration=0
  while(!$process.HasExited) {
    if($watch.Elapsed.TotalSeconds -gt 45){$process.Kill();throw 'Bounded performance run timed out'}
    try {
      $process.Refresh()
      $memory+=@{elapsedMs=$watch.Elapsed.TotalMilliseconds;workingSet=$process.WorkingSet64;peakWorkingSet=$process.PeakWorkingSet64;privateBytes=$process.PrivateMemorySize64;cpuMs=$process.TotalProcessorTime.TotalMilliseconds}
      if(($iteration++ % 5) -eq 0) {
        $rows=Get-CimInstance Win32_PerfRawData_GPUPerformanceCounters_GPUProcessMemory -Filter "Name LIKE 'pid_$($process.Id)_%'" -ErrorAction SilentlyContinue
        foreach($row in $rows){$gpuSamples+=@{name=$row.Name;dedicatedBytes=[long]$row.DedicatedUsage;sharedBytes=[long]$row.SharedUsage;elapsedMs=$watch.Elapsed.TotalMilliseconds}}
      }
    } catch {if(!$process.HasExited){throw}}
    Start-Sleep -Milliseconds 50
  }
  $process.WaitForExit(); $watch.Stop()
  $totalCpuMs=$null
  try {$totalCpuMs=$process.TotalProcessorTime.TotalMilliseconds} catch {}
  $text=$stdout.GetAwaiter().GetResult(); $errorText=$stderr.GetAwaiter().GetResult()
  $text | Set-Content -LiteralPath (Join-Path $folder 'stdout.json')
  $errorText | Set-Content -LiteralPath (Join-Path $folder 'stderr.txt')
  @{instances=$count;fixedTick=$TargetTick;exitCode=$process.ExitCode;totalProcessCpuMs=$totalCpuMs;wallMs=$watch.Elapsed.TotalMilliseconds;processSamples=$memory;gpuMemorySamples=$gpuSamples;stderr=$errorText} | ConvertTo-Json -Depth 10 | Set-Content -LiteralPath (Join-Path $folder 'observations.json')
  if($process.ExitCode -ne 0){throw "Player failed: $errorText"}
  $receipt=$text | ConvertFrom-Json
  if(!$receipt.ok -or $receipt.drawableCount -ne $count -or $receipt.framesPresented -ne 60 -or $receipt.ticksExecuted -ne $TargetTick){throw 'Incorrect benchmark scale/tick/frame count'}
  $times=@($receipt.frameTimings | Select-Object -Skip 10 | Where-Object {!$_.capture} | ForEach-Object {$_.hostRenderMs} | Sort-Object)
  if($times.Count -ne 49){throw 'Missing measured frame timings'}
  $results+=@{instances=$count;fixedTick=$TargetTick;frames=60;totalProcessCpuMs=$totalCpuMs;warmup=10;measuredFrames=$times.Count;p50HostRenderMs=$times[[int]($times.Count/2)];p95HostRenderMs=$times[[int][Math]::Ceiling($times.Count*0.95)-1];wallMs=$watch.Elapsed.TotalMilliseconds;processSamples=$memory;gpuMemorySamples=$gpuSamples;frame=Join-Path $folder 'frame.png'}
  Write-Output "PASS $count instances, P95 host render $($results[-1].p95HostRenderMs) ms"
}
@{passed=$true;results=$results;playerPath=$player;playerSha256=(Get-FileHash $player).Hash.ToLower();environment=@{cpu=(Get-CimInstance Win32_Processor | Select-Object Name,NumberOfCores,NumberOfLogicalProcessors);gpu=(Get-CimInstance Win32_VideoController|Select-Object Name,DriverVersion);os=[Environment]::OSVersion.VersionString};limitations=@("Selected local binary; fixed Tick $TargetTick render workload, not live simulation FPS.",'Host redraw includes acquire/present; GPU dispatch timings recorded separately.','Driver GPU-memory observations are sampled per-process adapter counters, not exact allocation peaks; empty samples mean unavailable.','Process CPU/memory include startup and monitoring overhead.','Technical triangle morph asset; not full character production complexity.')} | ConvertTo-Json -Depth 20 | Set-Content -LiteralPath (Join-Path $output 'result.json')
Write-Output $output
