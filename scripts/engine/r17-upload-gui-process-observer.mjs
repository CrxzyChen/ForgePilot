import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {appendFileSync} from 'node:fs';
import {createInterface} from 'node:readline';
import {resolve} from 'node:path';

export function ownedProcessInventory(){
 const code=`$ErrorActionPreference='Stop'; [Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false); $all=@(Get-CimInstance Win32_Process); $ids=[System.Collections.Generic.HashSet[int]]::new(); [void]$ids.Add(${process.pid}); do {$changed=$false; foreach($p in $all){if($ids.Contains([int]$p.ParentProcessId)-and !$ids.Contains([int]$p.ProcessId)){[void]$ids.Add([int]$p.ProcessId);$changed=$true}}}while($changed); @($all | Where-Object {$ids.Contains([int]$_.ProcessId)} | ForEach-Object {[ordered]@{pid=[int]$_.ProcessId;parentPid=[int]$_.ParentProcessId;name=$_.Name;executable=$_.ExecutablePath;commandLine=$_.CommandLine;cimBirthFileTime100ns=$_.CreationDate.ToUniversalTime().ToFileTimeUtc().ToString()}})|ConvertTo-Json -Depth 4 -Compress`;
 const value=JSON.parse(execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',code],{windowsHide:true,encoding:'utf8',timeout:15000}).replace(/^\uFEFF/u,'').trim());
 return Array.isArray(value)?value:[value];
}

export function cpuObserver(python,log){
 const child=spawn(python,[resolve('scripts/engine/r17-host-cpu-observer.py')],{windowsHide:true,stdio:['pipe','pipe','pipe']});let next=0,pending,stderr='';
 const closed=new Promise(r=>child.once('close',code=>r(code)));child.stderr.on('data',b=>{stderr+=b;});
 const lines=createInterface({input:child.stdout});lines.on('line',line=>{appendFileSync(log,line+'\n');const v=JSON.parse(line);if(pending&&v.id===pending.id){const p=pending;pending=null;clearTimeout(p.timer);if(v.status==='PASS')p.resolve(v);else p.reject(Error(JSON.stringify(v)));}});
 return{call(op,args={}){assert(!pending);const id=++next;return new Promise((resolve,reject)=>{pending={id,resolve,reject,timer:setTimeout(()=>{pending=null;reject(Error('CPU observer timeout'));},10000)};child.stdin.write(JSON.stringify({id,op,...args})+'\n');});},async close(){try{await this.call('close');child.stdin.end();assert.equal(await closed,0,stderr);}finally{lines.close();if(child.exitCode===null)child.kill();}}};
}
