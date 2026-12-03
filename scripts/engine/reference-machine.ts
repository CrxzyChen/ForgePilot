import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';

function powershell(script: string) {
  return JSON.parse(
    execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        '[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); ' +
          script,
      ],
      { encoding: 'utf8', windowsHide: true, timeout: 30000 },
    )
      .replace(/^\uFEFF/u, '')
      .trim(),
  );
}
/** Read-only reference identity. No power mode, display or running application is changed. */
export function referenceMachine() {
  const details = powershell(
    `$ErrorActionPreference='Stop'; $os=Get-CimInstance Win32_OperatingSystem; $cpu=Get-CimInstance Win32_Processor; $gpu=Get-CimInstance Win32_VideoController; $power=powercfg /getactivescheme; [ordered]@{os=[ordered]@{caption=$os.Caption;version=$os.Version;build=$os.BuildNumber;memoryKiB=$os.TotalVisibleMemorySize};cpu=@($cpu|Select-Object Name,NumberOfCores,NumberOfLogicalProcessors,MaxClockSpeed);gpu=@($gpu|Select-Object Name,DriverVersion,AdapterRAM,CurrentHorizontalResolution,CurrentVerticalResolution,CurrentRefreshRate);power=$power;architecture=$env:PROCESSOR_ARCHITECTURE}|ConvertTo-Json -Depth 6 -Compress`,
  );
  return {
    version: 'engine-reference-machine/1',
    id: createHash('sha256').update(JSON.stringify(details)).digest('hex'),
    details,
    scope: 'HEADLESS_CPU_BASELINE',
    windowQualification: 'NOT_RUN',
  };
}
export function processObservation(pid: number) {
  if (!Number.isSafeInteger(pid) || pid < 1)
    throw Error('Invalid process identity');
  return powershell(
    `$ErrorActionPreference='Stop'; $taskProcess=Get-Process -Id ${pid}; [ordered]@{pid=$taskProcess.Id;cpuMs=$taskProcess.TotalProcessorTime.TotalMilliseconds;rssBytes=$taskProcess.WorkingSet64;peakRssBytes=$taskProcess.PeakWorkingSet64;privateBytes=$taskProcess.PrivateMemorySize64;handles=$taskProcess.HandleCount}|ConvertTo-Json -Compress`,
  ) as {
    pid: number;
    cpuMs: number;
    rssBytes: number;
    peakRssBytes: number;
    privateBytes: number;
    handles: number;
  };
}
