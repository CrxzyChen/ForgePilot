import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {hashFile} from '../engine/evidence.ts';
const gate=resolve('artifacts/engine-functional/N08/renderer-phases/run-LmTF7c/result.json'),g=JSON.parse(readFileSync(gate,'utf8'));
assert.equal(g.status,'FAIL');assert.equal(g.failures.length,1);assert.deepEqual(g.skips,[]);assert.deepEqual(g.changedInputs,[]);
const rawPath=resolve('artifacts/engine-product/N08/studio-engine-profile-prepared-sagudE/capture-YGmrNi/result.json'),raw=JSON.parse(readFileSync(rawPath,'utf8'));
assert.equal(raw.status,'FAIL');assert.equal(raw.warmupRuntime.tick,133);assert.equal(raw.failedRuntime.hostScheduleOverload.initialDebtNs,104707256);assert.deepEqual(raw.cleanupExit,{code:0,signal:null});
const path=raw.warmupCpuPath;assert.equal(hashFile(path),g.artifactHashes[path]);const rows=JSON.parse(readFileSync(path,'utf8'));
function validate(rows){
 assert(Array.isArray(rows)&&rows.length>0&&rows.length<=128);let tick=-1;
 for(const row of rows){assert(Number.isSafeInteger(row.tick)&&row.tick>=tick);tick=row.tick;assert(Number.isFinite(row.elapsedMs)&&row.elapsedMs>=0);
  for(const group of [row.phases,row.subcosts,row.work]){assert(group&&typeof group==='object'&&!Array.isArray(group));for(const value of Object.values(group))assert(Number.isFinite(value)&&value>=0);}
  assert(Math.abs(Object.values(row.phases).reduce((a,b)=>a+b,0)-row.elapsedMs)<.001);
 }
}
validate(rows);assert.equal(rows.length,108);
const mutations={negative:r=>{r[0].elapsedMs=-1;},missing:r=>{delete r[0].phases;},sum:r=>{r[0].elapsedMs+=1;},backward:r=>{r[1].tick=r[0].tick-1;},overflow:r=>{while(r.length<=128)r.push(r.at(-1));},nonfinite:r=>{r[0].subcosts.invalid=Infinity;}};
for(const change of Object.values(mutations)){const bad=structuredClone(rows);change(bad);assert.throws(()=>validate(bad));}
const values=rows.filter(r=>!r.work.retained_picture),stats=input=>{const a=input.slice().sort((a,b)=>a-b);return{count:a.length,p50:a[Math.ceil(a.length*.5)-1],p95:a[Math.ceil(a.length*.95)-1],max:a.at(-1)};};
const summary={rows:rows.length,transactions:values.length,elapsedMs:stats(values.map(r=>r.elapsedMs)),phases:{},subcosts:{}};
for(const group of ['phases','subcosts'])for(const key of new Set(values.flatMap(r=>Object.keys(r[group]))))summary[group][key]=stats(values.map(r=>r[group][key]??0));
const files=[import.meta.filename,gate,rawPath,path,resolve('docs/development/contracts/N08-RENDERER-PHASES.json')],bindings=Object.fromEntries(files.map(p=>[p,hashFile(p)]));
const out=join(dirname(rawPath),'renderer-phase-failure-analysis.json'),record={identity:'n08-renderer-phase-failure-analysis/1',status:'FAILED_WINDOW_DIAGNOSTIC_ONLY',qualification:'NOT_RUN',overload:raw.failedRuntime.hostScheduleOverload,summary,negativeControls:Object.keys(mutations),bindings,limitations:['Pre600warmup completed transactions only. Observer adds measurement overhead; phase and nested subcost intervals overlap. No sole overload-cause attribution.','Two captures failed before measurement activation. Normal root cleanup exit is recorded, but the successful-window thirteen-owner retirement assertion was not reached for these failed captures.','Repeated sameTick transactions remain valid; initial prose strictness corrected to the existing nondecreasing capture check.']};
writeFileSync(out,JSON.stringify(record,null,2),{flag:'wx'});console.log(JSON.stringify({output:out,...summary}));
