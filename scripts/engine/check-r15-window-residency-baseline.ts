import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {runEngineGate} from './evidence.ts';
await runEngineGate('R15','r15-render-animation/1','window-residency-before','BASELINE',[
 {id:'existing-complete-frame-runners-have-no-whole-window-process-group-memory-or-cold-close-qualification',run(){
  for(const p of ['scripts/engine/check-r15-controller-qualified-studio-frames.ts','scripts/engine/check-r15-controller-qualified-player-frames.ts']){
   const s=readFileSync(p,'utf8');assert(s.includes("rss:'NOT_RUN'"));assert(s.includes("inputToPixel:'NOT_RUN'"));assert(s.includes("wholeParentQualification:'NOT_RUN'"));
  }
  assert(!existsSync('scripts/engine/window-process-observation.ts'));
  const paths=JSON.parse(execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',"$ErrorActionPreference='Stop';[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false);@((Get-Counter -ListSet 'GPU Process Memory').Paths)|ConvertTo-Json -Compress"],{encoding:'utf8',windowsHide:true,timeout:30000}).replace(/^\uFEFF/u,'').trim()) as string[];
  assert.equal(paths.length,5);for(const name of ['Dedicated Usage','Shared Usage','Local Usage','Non Local Usage','Total Committed'])assert(paths.some(p=>p.endsWith('\\'+name)));
  return{wholeWindowMemory:'NOT_IMPLEMENTED',actualGameBudget:'NOT_RUN',discoveredDriverCounterPaths:paths,physicalGpuResidency:'NOT_RUN',scope:'Actual counter path discovery only. Existing complete-frame/source720 evidence is scoped separately; no counter access or static mapping grants game memory/latency acceptance.'};
 }}
],['scripts/engine/check-r15-window-residency-baseline.ts','scripts/engine/check-r15-controller-qualified-studio-frames.ts','scripts/engine/check-r15-controller-qualified-player-frames.ts','docs/design/R15-WINDOW-RESIDENCY-MEASUREMENT-CONTRACT.json','docs/testing/R15-WINDOW-MEMORY-MEASUREMENT-NOTES.md','docs/design/R15-RENDER-ANIMATION-CONTRACT.json']);
