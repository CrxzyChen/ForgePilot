import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {hashFile} from '../engine/evidence.ts';
const read=p=>JSON.parse(readFileSync(p,'utf8')),bindings={[import.meta.filename]:hashFile(import.meta.filename)};
function validate(ledger){
 assert.equal(ledger.finalCount,1);const r=ledger.report;assert.equal(r.status,'COMPLETE');assert.equal(r.completionClock.status,'COMPLETE');assert.equal(r.omitted,0);assert.equal(r.completionClock.omitted,0);
 assert.equal(r.commits.length,r.afterTick);assert.equal(r.completionClock.commits.length,r.afterTick);let previous=-1n;
 for(let i=0;i<r.afterTick;i++){const c=r.completionClock.commits[i],s=r.commits[i];assert.equal(c.tick,i+1);assert.equal(s.tick,c.tick);assert(Number.isFinite(s.simulationMs)&&s.simulationMs>=0);assert.match(c.completedAtNs,/^(0|[1-9]\d*)$/u);const time=BigInt(c.completedAtNs);assert(time>=previous);previous=time;}
}
const stats=values=>{const a=values.slice().sort((a,b)=>a-b);return{count:a.length,min:a[0],p50:a[Math.ceil(a.length*.5)-1],p95:a[Math.ceil(a.length*.95)-1],max:a.at(-1)};};
const summaries=[];let controlLedger;
for(const [name,folder,gatePath] of [
 ['unprofiled','capture-2pH6lR','artifacts/engine-functional/N08/bounds-version-window/run-5cLDwR/result.json'],
 ['profiled','capture-RofMo7','artifacts/engine-functional/N08/cold-host-profile/run-t9bJ0E/result.json'],
]){
 const dir=resolve('artifacts/engine-product/N08/studio-engine-profile-prepared-xn6afO',folder),rawPath=join(dir,'result.json'),ledgerPath=join(dir,'ledger.json'),raw=read(rawPath),ledger=read(ledgerPath),gate=read(gatePath);
 assert.equal(raw.status,'FAIL');assert.equal(gate.status,'FAIL');assert.equal(gate.failures.length,1);assert.deepEqual(gate.skips,[]);assert.deepEqual(gate.changedInputs,[]);validate(ledger);
 assert.equal(ledger.report.afterTick,raw.warmupRuntime.tick);assert.equal(raw.failedRuntime.hostScheduleOverload.tick,raw.warmupRuntime.tick);
 const commits=ledger.report.completionClock.commits,intervals=[];for(let i=2;i<commits.length;i++)intervals.push({tick:commits[i].tick,gapMs:Number(BigInt(commits[i].completedAtNs)-BigInt(commits[i-1].completedAtNs))/1e6,simulationMs:ledger.report.commits[i].simulationMs});
 summaries.push({name,rawPath,ledgerPath,overload:raw.failedRuntime.hostScheduleOverload,commits:commits.length,excludedStartupInterval:'Tick1 manual start to Tick2 continuous resume only',gapsMs:stats(intervals.map(r=>r.gapMs)),simulationMs:stats(ledger.report.commits.map(r=>r.simulationMs)),above16_7Ms:intervals.filter(r=>r.gapMs>16.7).length,intervals});
 for(const p of [rawPath,ledgerPath,resolve(gatePath)])bindings[p]=hashFile(p);controlLedger=ledger;
}
const controls={omitted:r=>{r.report.omitted++;},missing:r=>{r.report.completionClock.commits.pop();},order:r=>{r.report.commits[3].tick++;},backward:r=>{r.report.completionClock.commits[3].completedAtNs='0';},nonfinite:r=>{r.report.commits[3].simulationMs=NaN;}};
for(const mutate of Object.values(controls)){const bad=structuredClone(controlLedger);mutate(bad);assert.throws(()=>validate(bad));}
const out=mkdtempSync(resolve('artifacts/engine-product/N08/cold-commit-gaps-')),path=join(out,'result.json');
const report={identity:'n08-cold-commit-gaps/1',status:'FAILED_WINDOW_INTERVALS_ANALYZED',qualification:'NOT_RUN',summaries,negativeControls:Object.keys(controls),bindings,limitations:['These are native commit-clock differences, not main-process timestamps, host permit durations, GPU completion or physical presentation. No cross-process origin alignment is established.','Unprofiled29continuous intervals have median19.2373ms/max27.355ms; accumulated host debt is not a single108.54ms blocked function. This motivates direct permit/worker/native/publish stage timing.','Profiler overhead differs between runs; do not treat their different failure ticks as a performance comparison or infer missing wall-clock intervals by subtracting simulationMs.']};
writeFileSync(path,JSON.stringify(report,null,2));console.log(JSON.stringify({path,summaries:summaries.map(({intervals:_intervals,...rest})=>rest),negativeControls:report.negativeControls}));
