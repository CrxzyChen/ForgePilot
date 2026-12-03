import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
export function currentNativeProcesses(){
 if(process.platform==='win32'){const r=spawnSync('powershell',['-NoProfile','-NonInteractive','-Command',"@((Get-CimInstance Win32_Process | Where-Object { $_.Name -in @('ai-game-player.exe','candidate-player.exe','player.exe','cargo.exe','rustc.exe','rust-lld.exe') }) | Select-Object ProcessId,Name) | ConvertTo-Json -Compress"],{encoding:'utf8',windowsHide:true});assert.equal(r.status,0,r.stderr);return r.stdout.trim()?JSON.parse(r.stdout):[]}
 const r=spawnSync('ps',['-A','-o','pid=,comm='],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);
 const names=new Set(['ai-game-player','candidate-player','player','cargo','rustc','rust-lld']);
 return r.stdout.trim().split('\n').flatMap(line=>{const m=line.trim().match(/^(\d+)\s+(.+)$/);if(!m)return [];const name=m[2].split('/').at(-1);return names.has(name)?[{ProcessId:Number(m[1]),Name:name}]:[];});
}
