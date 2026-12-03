/** Preserve the hardware-bound full window and add separately scoped GPU phases. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/check-profile-hardware-window.mjs');
const contract=resolve('docs/development/contracts/N08-CURRENT-OUTPUT-ACQUISITION-STAGES.json');
let code=readFileSync(source,'utf8');
const anchor="const out=mkdtempSync(resolve('artifacts/engine-product/N08/profile-hardware-collector-'))";
assert.equal(code.split(anchor).length,2);
const start="      if (progress.frames >= 160 && !state.runningProcesses)";
const stop="assert.equal(state.finalPaused.status,'paused');await delay(150);";
const extra=String.raw`state.mainGpuPhases=await evaluate('window.__n08MainGpuPhaseStop()');const phase=state.mainGpuPhases;
assert(phase.start.frames>=600&&phase.start.frames<4200&&phase.stop.at>=phase.start.at);
assert(phase.gpu.samples.length>0&&phase.gpu.samples.length<=4096);assert.equal(phase.gpu.active,false);
assert.equal(phase.retirement.created,phase.retirement.deleted);assert.equal(phase.retirement.pending,0);assert.equal(phase.retirement.active,false);assert(phase.retirement.disposed);
assert.equal(phase.gpu.created,phase.gpu.deleted+phase.gpu.pending);
for(const row of phase.gpu.samples){assert(Number.isSafeInteger(row.tick)&&row.tick>=0);assert(Number.isFinite(row.nanoseconds)&&row.nanoseconds>=0);assert.equal(row.milliseconds,row.nanoseconds/1e6);}
assert(Array.isArray(phase.cpu)&&phase.cpu.length>0&&phase.cpu.length<=128);
for(const row of phase.cpu){assert(Number.isFinite(row.elapsedMs)&&row.elapsedMs>=0);assert(Math.abs(Object.values(row.phases).reduce((a,b)=>a+b,0)-row.elapsedMs)<.001);}
assert(phase.acquisition&&phase.acquisition.rows.length===128&&phase.acquisition.failed===0&&phase.acquisition.active.length<=1);
const phasePath=join(out,'main-gpu-phases.json');writeFileSync(phasePath,JSON.stringify(phase,null,2));artifacts.push(phasePath);saveState();`;
code=code.replace(anchor,`replace(${JSON.stringify(start)},${JSON.stringify("      if(progress.frames>=600&&!state.mainGpuPhaseStart)state.mainGpuPhaseStart=await evaluate('window.__n08MainGpuPhaseStart()');\n"+start)});
replace(${JSON.stringify(stop)},${JSON.stringify("assert.equal(state.finalPaused.status,'paused');"+extra+'await delay(150);')});
replace("'profile-hardware-window','CURRENT_ENGINE_PRESET_ACTUAL_ADAPTER_AND_ORIGINAL4200_WINDOW'","'current-output-acquisition','CURRENT_ACQUISITION_STAGES_ORIGINAL4200_DIAGNOSTIC'");
replace('[process.argv[1],','[process.argv[1],'+${JSON.stringify(JSON.stringify(contract)+',')} );
`+anchor);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/current-output-acquisition-collector-')),generated=join(out,'capture.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,extra,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
