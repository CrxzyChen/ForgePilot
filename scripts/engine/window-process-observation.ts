import {execFile} from 'node:child_process';
import {promisify} from 'node:util';

const runFile=promisify(execFile);
export type OwnedProcess={pid:number;startUtcTicks:string;role:string};
export type ProcessRow=OwnedProcess&{status:'MEASURED'|'NOT_RUN';observedUtcBefore:string;observedUtcAfter:string;cpuMs?:number;rssBytes?:number;peakRssBytes?:number;privateBytes?:number;error?:string};
export type DriverRow={path:string;instance:string;pid:number;status:number;bytes:number;timestampUtc:string;startUtcTicks:string;identityValidated:boolean};
export type WindowObservation={version:'owned-window-os-observation/1';processes:ProcessRow[];driver:{status:'MEASURED'|'NOT_RUN';rows:DriverRow[];error?:string};observerWallMs:number};

async function powershell(script:string):Promise<unknown>{
 const r=await runFile('powershell.exe',['-NoProfile','-NonInteractive','-Command',"$ErrorActionPreference='Stop';[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false);"+script],{encoding:'utf8',windowsHide:true,timeout:30000,maxBuffer:8*1024*1024});
 return JSON.parse(r.stdout.replace(/^\uFEFF/u,'').trim());
}

function validatePid(pid:number){if(!Number.isSafeInteger(pid)||pid<1)throw Error('OWNED_WINDOW_PROCESS_INVALID_PID');}
function validateIdentity(p:OwnedProcess){validatePid(p.pid);if(!/^[0-9]{16,20}$/u.test(p.startUtcTicks)||!/^[-a-z0-9:]{1,80}$/u.test(p.role))throw Error('OWNED_WINDOW_PROCESS_INVALID_IDENTITY');}

/** Only a caller-owned launched PID can be admitted. Start identity is subsequently
 * checked on every read; an exited/reused PID is never silently treated as zero. */
export async function ownedProcessIdentity(pid:number,role:string):Promise<OwnedProcess>{
 validatePid(pid);if(!/^[-a-z0-9:]{1,80}$/u.test(role))throw Error('OWNED_WINDOW_PROCESS_INVALID_ROLE');
 const r=await powershell(`$taskProcess=Get-Process -Id ${pid};[ordered]@{pid=$taskProcess.Id;startUtcTicks=$taskProcess.StartTime.ToUniversalTime().Ticks.ToString();role='${role}'}|ConvertTo-Json -Compress`) as OwnedProcess;
 validateIdentity(r);if(r.pid!==pid)throw Error('OWNED_WINDOW_PROCESS_IDENTITY_MISMATCH');return r;
}

/** Read-only detached measurements. GPU allocations are reported per address;
 * this does not label them physical residency or de-duplicate shared allocations. */
export async function observeWindowProcesses(owned:readonly OwnedProcess[],driver=true):Promise<WindowObservation>{
 if(!owned.length||owned.length>32)throw Error('OWNED_WINDOW_PROCESS_GROUP_INVALID_SIZE');
 owned.forEach(validateIdentity);if(new Set(owned.map(p=>p.pid)).size!==owned.length)throw Error('OWNED_WINDOW_PROCESS_GROUP_DUPLICATE_PID');
 // Only validated digits/static roles enter the shell. No JSON strings, paths or
 // externally supplied script text are interpolated as commands.
 const records=owned.map(p=>`@{pid=${p.pid};startUtcTicks='${p.startUtcTicks}';role='${p.role}'}`).join(',');
 const script=`$taskOwned=@(${records});$taskRows=@();foreach($taskIdentity in $taskOwned){$taskBefore=[DateTime]::UtcNow.Ticks.ToString();try{$taskProcess=Get-Process -Id $taskIdentity.pid;$taskStart=$taskProcess.StartTime.ToUniversalTime().Ticks.ToString();if($taskStart -ne $taskIdentity.startUtcTicks){throw 'OWNED_PID_START_IDENTITY_CHANGED'};$taskRows+=[ordered]@{pid=$taskIdentity.pid;startUtcTicks=$taskStart;role=$taskIdentity.role;status='MEASURED';observedUtcBefore=$taskBefore;observedUtcAfter=[DateTime]::UtcNow.Ticks.ToString();cpuMs=$taskProcess.TotalProcessorTime.TotalMilliseconds;rssBytes=$taskProcess.WorkingSet64;peakRssBytes=$taskProcess.PeakWorkingSet64;privateBytes=$taskProcess.PrivateMemorySize64}}catch{$taskRows+=[ordered]@{pid=$taskIdentity.pid;startUtcTicks=$taskIdentity.startUtcTicks;role=$taskIdentity.role;status='NOT_RUN';observedUtcBefore=$taskBefore;observedUtcAfter=[DateTime]::UtcNow.Ticks.ToString();error=$_.Exception.Message}}};$taskGpu=[ordered]@{status='NOT_RUN';rows=@()};${driver?`try{$taskPaths=@('Dedicated Usage','Shared Usage','Local Usage','Non Local Usage','Total Committed')|ForEach-Object{'\\GPU Process Memory(*)\\'+$_};$taskCounter=Get-Counter -Counter $taskPaths;$taskGpuRows=@();$taskIdentityChecks=@{};foreach($taskIdentity in $taskOwned){try{$taskProcess=Get-Process -Id $taskIdentity.pid;$taskIdentityChecks[$taskIdentity.pid]=($taskProcess.StartTime.ToUniversalTime().Ticks.ToString() -eq $taskIdentity.startUtcTicks)}catch{$taskIdentityChecks[$taskIdentity.pid]=$false}};foreach($taskSample in $taskCounter.CounterSamples){if($taskSample.InstanceName -match '^pid_(\\d+)_'){$taskCounterPid=[int]$Matches[1];if($taskOwned.pid -contains $taskCounterPid){$taskGpuRows+=[ordered]@{path=$taskSample.Path;instance=$taskSample.InstanceName;pid=$taskCounterPid;status=$taskSample.Status;bytes=$taskSample.CookedValue;timestampUtc=$taskSample.Timestamp.ToUniversalTime().Ticks.ToString();startUtcTicks=($taskOwned|Where-Object{$_.pid -eq $taskCounterPid}).startUtcTicks;identityValidated=$taskIdentityChecks[$taskCounterPid]}}};};$taskGpu=[ordered]@{status='MEASURED';rows=$taskGpuRows}}catch{$taskGpu.error=$_.Exception.Message};`:''}[ordered]@{version='owned-window-os-observation/1';processes=$taskRows;driver=$taskGpu}|ConvertTo-Json -Depth 8 -Compress`;
 const started=performance.now(),r=await powershell(script) as WindowObservation;
 r.observerWallMs=performance.now()-started;validateWindowObservation(r,owned);return r;
}

export function validateWindowObservation(r:WindowObservation,owned:readonly OwnedProcess[]):void{
 if(r.version!=='owned-window-os-observation/1'||!Number.isFinite(r.observerWallMs)||r.observerWallMs<0||!Array.isArray(r.processes)||r.processes.length!==owned.length)throw Error('OWNED_WINDOW_OBSERVATION_INVALID');
 const actual=new Set<number>();for(const p of r.processes){
  const expected=owned.find(o=>o.pid===p.pid);if(!expected||actual.has(p.pid)||p.startUtcTicks!==expected.startUtcTicks||p.role!==expected.role)throw Error('OWNED_WINDOW_OBSERVATION_IDENTITY_MISMATCH');actual.add(p.pid);
  for(const t of[p.observedUtcBefore,p.observedUtcAfter])if(!/^[0-9]{16,20}$/u.test(t))throw Error('OWNED_WINDOW_OBSERVATION_CLOCK_INVALID');
  if(BigInt(p.observedUtcAfter)<BigInt(p.observedUtcBefore))throw Error('OWNED_WINDOW_OBSERVATION_CLOCK_REVERSED');
  if(p.status==='MEASURED'){for(const v of[p.cpuMs,p.rssBytes,p.peakRssBytes,p.privateBytes])if(typeof v!=='number'||!Number.isFinite(v)||v<0)throw Error('OWNED_WINDOW_OBSERVATION_COUNTER_INVALID');}
  else if(p.status!=='NOT_RUN'||!p.error||[p.cpuMs,p.rssBytes,p.peakRssBytes,p.privateBytes].some(v=>v!==undefined))throw Error('OWNED_WINDOW_OBSERVATION_UNMEASURED_ZERO');
 }
 if(!r.driver||!Array.isArray(r.driver.rows)||!['MEASURED','NOT_RUN'].includes(r.driver.status))throw Error('OWNED_WINDOW_DRIVER_INVALID');
 if(r.driver.status==='NOT_RUN'&&r.driver.rows.length)throw Error('OWNED_WINDOW_DRIVER_UNMEASURED_VALUES');
 const addresses=new Set<string>();for(const row of r.driver.rows){
  const match=/^pid_(\d+)_luid_0x[0-9a-f]+_0x[0-9a-f]+_phys_\d+$/iu.exec(row.instance);
  if(!match||Number(match[1])!==row.pid||!owned.some(p=>p.pid===row.pid)||!row.path.toLowerCase().includes('('+row.instance.toLowerCase()+')'))throw Error('OWNED_WINDOW_DRIVER_ADDRESS_INVALID');
  if(typeof row.identityValidated!=='boolean'||row.startUtcTicks!==owned.find(p=>p.pid===row.pid)?.startUtcTicks)throw Error('OWNED_WINDOW_DRIVER_START_IDENTITY_INVALID');
  if(!Number.isFinite(row.bytes)||row.bytes<0||!Number.isInteger(row.status)||!/^\d{16,20}$/u.test(row.timestampUtc))throw Error('OWNED_WINDOW_DRIVER_COUNTER_INVALID');
  const key=row.path.toLowerCase();if(addresses.has(key))throw Error('OWNED_WINDOW_DRIVER_DUPLICATE_ADDRESS');addresses.add(key);
 }
}

export function summarizeWindowObservation(r:WindowObservation){
 const processesMeasured=r.processes.every(p=>p.status==='MEASURED');
 const counterNames=['dedicated usage','shared usage','local usage','non local usage','total committed'];
 const driverByProcess=r.processes.map(p=>{
  const rows=r.driver.rows.filter(row=>row.pid===p.pid),adapters=[...new Set(rows.map(row=>row.instance))];
  const complete=p.status==='MEASURED'&&rows.every(row=>row.identityValidated)&&r.driver.status==='MEASURED'&&adapters.length>0&&adapters.every(instance=>counterNames.every(name=>rows.some(row=>row.instance===instance&&row.path.toLowerCase().endsWith('\\'+name)&&row.status===0)));
  return{...p,driverStatus:complete?'MEASURED':'NOT_RUN',adapterInstances:adapters,
   driverBytes:complete?Object.fromEntries(counterNames.map(name=>[name,rows.filter(row=>row.path.toLowerCase().endsWith('\\'+name)).reduce((sum,row)=>sum+row.bytes,0)])):undefined};
 });
 return{processStatus:processesMeasured?'MEASURED':'NOT_RUN',cpuMs:processesMeasured?r.processes.reduce((sum,p)=>sum+p.cpuMs!,0):undefined,
  rssBytes:processesMeasured?r.processes.reduce((sum,p)=>sum+p.rssBytes!,0):undefined,peakRssUpperBoundBytes:processesMeasured?r.processes.reduce((sum,p)=>sum+p.peakRssBytes!,0):undefined,
  driverByProcess,physicalGpuResidency:'NOT_RUN',driverScope:'Driver per-process allocation counters. Cross-process shared allocation sums are a conservative upper bound, not unique physical residency.',observerWallMs:r.observerWallMs};
}
