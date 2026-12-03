import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import type {OwnedProcess} from './window-process-observation.ts';

const runFile=promisify(execFile);
export type ThreadRow={tid:number;status:'MEASURED'|'NOT_RUN';startFileTime?:string;cpuMs?:number;name?:string;error?:string};
export type ThreadObservation={version:'owned-window-threads/1';identity:OwnedProcess;status:'MEASURED'|'NOT_RUN';beforeUtc:string;afterUtc:string;cpuMs?:number;threads:ThreadRow[];error?:string};

/** Read only a caller-owned process. Thread creation time and PID, rather than
 * changeable/nonunique descriptions, establish each detached thread identity. */
export async function observeOwnedThreads(identity:OwnedProcess):Promise<ThreadObservation>{
 if(!Number.isSafeInteger(identity.pid)||identity.pid<1||!/^\d{16,20}$/u.test(identity.startUtcTicks)||!/^[-a-z0-9:]{1,80}$/u.test(identity.role))throw Error('OWNED_THREAD_IDENTITY_INVALID');
 const script=String.raw`
$ErrorActionPreference='Stop';[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false);
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class OwnedThreadRead {
 [DllImport("kernel32.dll",SetLastError=true)] public static extern IntPtr OpenThread(uint access,bool inherit,uint tid);
 [DllImport("kernel32.dll",SetLastError=true)] public static extern uint GetProcessIdOfThread(IntPtr thread);
 [DllImport("kernel32.dll",SetLastError=true)] public static extern bool GetThreadTimes(IntPtr thread,out long created,out long exited,out long kernel,out long user);
 [DllImport("kernel32.dll")] public static extern int GetThreadDescription(IntPtr thread,out IntPtr description);
 [DllImport("kernel32.dll")] public static extern bool CloseHandle(IntPtr handle);
 [DllImport("kernel32.dll")] public static extern IntPtr LocalFree(IntPtr value);
}
'@
$taskBefore=[DateTime]::UtcNow.Ticks.ToString();$taskRows=@();$taskStatus='NOT_RUN';$taskCpu=$null;$taskError=$null;
try {
 $taskProcess=Get-Process -Id ${identity.pid};
 if($taskProcess.StartTime.ToUniversalTime().Ticks.ToString() -ne '${identity.startUtcTicks}'){throw 'OWNED_PID_START_IDENTITY_CHANGED'};
 $taskCpu=$taskProcess.TotalProcessorTime.TotalMilliseconds;
 foreach($taskThread in $taskProcess.Threads){
  $taskHandle=[IntPtr]::Zero;$taskDescription=[IntPtr]::Zero;
  try {
   $taskHandle=[OwnedThreadRead]::OpenThread(0x0800,$false,$taskThread.Id);
   if($taskHandle -eq [IntPtr]::Zero){throw 'THREAD_OPEN_FAILED'};
   if([OwnedThreadRead]::GetProcessIdOfThread($taskHandle) -ne ${identity.pid}){throw 'THREAD_OWNER_CHANGED'};
   [long]$taskBirth=0;[long]$taskExit=0;[long]$taskKernel=0;[long]$taskUser=0;
   if(-not [OwnedThreadRead]::GetThreadTimes($taskHandle,[ref]$taskBirth,[ref]$taskExit,[ref]$taskKernel,[ref]$taskUser)){throw 'THREAD_TIMES_FAILED'};
   if([OwnedThreadRead]::GetThreadDescription($taskHandle,[ref]$taskDescription) -lt 0){throw 'THREAD_DESCRIPTION_FAILED'};
   $taskRows+=[ordered]@{tid=$taskThread.Id;status='MEASURED';startFileTime=$taskBirth.ToString();cpuMs=($taskKernel+$taskUser)/10000.0;name=[Runtime.InteropServices.Marshal]::PtrToStringUni($taskDescription)};
  } catch {$taskRows+=[ordered]@{tid=$taskThread.Id;status='NOT_RUN';error=$_.Exception.Message}} finally {
   if($taskDescription -ne [IntPtr]::Zero){[void][OwnedThreadRead]::LocalFree($taskDescription)};
   if($taskHandle -ne [IntPtr]::Zero){[void][OwnedThreadRead]::CloseHandle($taskHandle)};
  }
 };
 $taskProcess=Get-Process -Id ${identity.pid};
 if($taskProcess.StartTime.ToUniversalTime().Ticks.ToString() -ne '${identity.startUtcTicks}'){throw 'OWNED_PID_START_IDENTITY_CHANGED_AFTER_READ'};
 $taskStatus='MEASURED';
} catch {$taskError=$_.Exception.Message;$taskCpu=$null;$taskRows=@()};
$taskResult=[ordered]@{version='owned-window-threads/1';identity=@{pid=${identity.pid};startUtcTicks='${identity.startUtcTicks}';role='${identity.role}'};status=$taskStatus;beforeUtc=$taskBefore;afterUtc=[DateTime]::UtcNow.Ticks.ToString();threads=$taskRows};
if($taskStatus -eq 'MEASURED'){$taskResult.cpuMs=$taskCpu}else{$taskResult.error=$taskError};
$taskResult|ConvertTo-Json -Depth 6 -Compress`;
 const result=await runFile('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],{encoding:'utf8',windowsHide:true,timeout:30000,maxBuffer:4*1024*1024});
 const r=JSON.parse(result.stdout.replace(/^\uFEFF/u,'').trim()) as ThreadObservation;
 validateThreadObservation(r,identity);return r;
}

export function validateThreadObservation(r:ThreadObservation,identity:OwnedProcess):void{
 if(r.version!=='owned-window-threads/1'||r.identity.pid!==identity.pid||r.identity.startUtcTicks!==identity.startUtcTicks||r.identity.role!==identity.role||!Array.isArray(r.threads))throw Error('OWNED_THREAD_OBSERVATION_INVALID');
 if(!/^\d{16,20}$/u.test(r.beforeUtc)||!/^\d{16,20}$/u.test(r.afterUtc)||BigInt(r.afterUtc)<BigInt(r.beforeUtc))throw Error('OWNED_THREAD_CLOCK_INVALID');
 if(r.status==='NOT_RUN'){if(!r.error||r.cpuMs!==undefined||r.threads.length)throw Error('OWNED_THREAD_UNKNOWN_VALUES');return;}
 if(r.status!=='MEASURED'||typeof r.cpuMs!=='number'||!Number.isFinite(r.cpuMs)||r.cpuMs<0)throw Error('OWNED_THREAD_CPU_INVALID');
 const ids=new Set<number>();for(const t of r.threads){
  if(!Number.isSafeInteger(t.tid)||t.tid<1||ids.has(t.tid))throw Error('OWNED_THREAD_ADDRESS_INVALID');ids.add(t.tid);
  if(t.status==='MEASURED'){if(!/^\d{16,20}$/u.test(t.startFileTime??'')||typeof t.cpuMs!=='number'||!Number.isFinite(t.cpuMs)||t.cpuMs<0||typeof t.name!=='string')throw Error('OWNED_THREAD_COUNTER_INVALID');}
  else if(t.status!=='NOT_RUN'||!t.error||t.cpuMs!==undefined||t.startFileTime!==undefined||t.name!==undefined)throw Error('OWNED_THREAD_UNKNOWN_VALUES');
 }
}

export function threadCpuDeltas(first:ThreadObservation,last:ThreadObservation){
 validateThreadObservation(first,first.identity);validateThreadObservation(last,first.identity);
 if(first.status!=='MEASURED'||last.status!=='MEASURED')return{status:'NOT_RUN',rows:[],processCpuMs:undefined};
 const rows=last.threads.map(t=>{
  const old=first.threads.find(p=>p.tid===t.tid&&p.startFileTime===t.startFileTime&&p.status==='MEASURED');
  if(t.status!=='MEASURED'||!old)return{tid:t.tid,startFileTime:t.startFileTime,name:t.name,status:'NOT_RUN',reason:'Not measured at both boundaries'};
  const cpuMs=t.cpuMs!-old.cpuMs!;if(cpuMs<0)throw Error('OWNED_THREAD_CPU_REVERSED');
  return{tid:t.tid,startFileTime:t.startFileTime,name:t.name,status:'MEASURED',cpuMs};
 }).sort((a,b)=>(b.cpuMs??-1)-(a.cpuMs??-1));
 const processCpuMs=last.cpuMs!-first.cpuMs!;if(processCpuMs<0)throw Error('OWNED_THREAD_PROCESS_CPU_REVERSED');
 return{status:'MEASURED',rows,processCpuMs,matchedThreadCpuMs:rows.reduce((sum,t)=>sum+(t.cpuMs??0),0),missingAtLast:first.threads.filter(p=>!last.threads.some(t=>t.tid===p.tid&&t.startFileTime===p.startFileTime)),scope:'Thread CPU reads are sequential, not simultaneous. Process and matched thread sums have different read brackets; unmatched/exited threads and observation uncertainty remain explicit. Names are labels only.'};
}
