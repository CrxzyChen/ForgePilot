import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {hashFile} from '../engine/evidence.ts';
const folder=resolve('artifacts/engine-product/N08/studio-engine-profile-prepared-P12t4N/capture-FvoNex');
const read=p=>JSON.parse(readFileSync(p,'utf8'));
const tracePath=join(folder,'schedule-timeline.json'),rawPath=join(folder,'result.json'),ledgerPath=join(folder,'ledger.json');
const gatePath=resolve('artifacts/engine-functional/N08/cold-schedule-stages/run-PAuYnx/result.json');
const trace=read(tracePath),raw=read(rawPath),ledger=read(ledgerPath),gate=read(gatePath);
assert.equal(gate.status,'FAIL');assert.equal(gate.failures.length,1);assert.deepEqual(gate.skips,[]);assert.deepEqual(gate.changedInputs,[]);
assert.equal(raw.status,'FAIL');assert.deepEqual(raw.cleanupExit,{code:0,signal:null});assert(!raw.forcedCleanup);
assert.equal(ledger.finalCount,1);assert.equal(ledger.report.status,'COMPLETE');assert.equal(ledger.report.completionClock.status,'COMPLETE');assert.equal(ledger.report.omitted,0);assert.equal(ledger.report.completionClock.omitted,0);
function validate(t){assert.equal(t.capacity,4096);assert.equal(t.overwritten,0);assert.equal(t.rows.length,t.seen);assert.equal(t.frozenAtOverload,true);
 t.rows.forEach((r,i)=>{assert.equal(r.length,6);assert(r.every(Number.isFinite));assert.equal(r[0],i);assert(r[3]>=r[2]);assert(Object.hasOwn(t.kinds,r[1]));});
 assert.equal(t.rows.at(-1)[1],5);assert.equal(t.rows.at(-1)[4],raw.failedRuntime.hostScheduleOverload.tick);
}
validate(trace);
const stats=values=>{const a=values.slice().sort((a,b)=>a-b);return {count:a.length,p50:a[Math.ceil(a.length*.5)-1],p95:a[Math.ceil(a.length*.95)-1],max:a.at(-1)};};
const kind=k=>trace.rows.filter(r=>r[1]===k),pairs=[];
for(const permit of kind(1)){
 const contained=k=>kind(k).filter(r=>r[2]>=permit[2]&&r[3]<=permit[3]);
 const replies=contained(8),publishes=contained(4),renders=contained(7);assert.equal(replies.length,1);assert.equal(publishes.length,1);assert.equal(renders.length,1);
 const [reply]=replies,[publish]=publishes,[render]=renders,tick=reply[4];assert.equal(tick,permit[4]+1);assert.equal(publish[4],tick);assert.equal(render[4],tick);
 assert(reply[2]<=render[2]&&render[3]<=reply[3]&&reply[3]<=publish[2]);
 const complete=kind(2).filter(r=>r[4]===permit[4]&&r[5]===permit[5]);assert(complete.length<=1);
 const simulation=ledger.report.commits.find(r=>r.tick===tick);assert(simulation);
 pairs.push({tick,permit:permit[4],advanceMs:permit[3]-permit[2],beforeMainReplyMs:reply[2]-permit[2],replyAdmissionMs:reply[3]-reply[2],renderAdmissionMs:render[3]-render[2],publishMs:publish[3]-publish[2],afterReplyMs:permit[3]-reply[3],completionAckMs:complete.length?complete[0][3]-complete[0][2]:null,simulationMs:simulation.simulationMs});
}
assert.equal(pairs.length,27);assert.deepEqual(pairs.map(r=>r.tick),Array.from({length:27},(_,i)=>i+2));
assert.equal(pairs.filter(r=>r.completionAckMs===null).length,1);assert.equal(pairs.at(-1).completionAckMs,null);
const controls={missing:r=>r.rows.pop(),ordinal:r=>{r.rows[3][0]++;},nonfinite:r=>{r.rows[3][2]=NaN;},backward:r=>{r.rows[3][3]=r.rows[3][2]-1;},overflow:r=>{r.overwritten=1;},unfrozen:r=>{r.frozenAtOverload=false;}};
for(const mutate of Object.values(controls)){const bad=structuredClone(trace);mutate(bad);assert.throws(()=>validate(bad));}
const bindings={};for(const[p,h]of Object.entries({...gate.hashes,...gate.artifactHashes})){assert.equal(hashFile(p),h,p);bindings[p]=h;}
for(const p of [import.meta.filename,tracePath,rawPath,ledgerPath,gatePath,resolve('docs/development/contracts/N08-COLD-SCHEDULE-STAGES.json')])bindings[p]=hashFile(p);
const summary={};for(const key of Object.keys(pairs[0]).filter(k=>k.endsWith('Ms')))summary[key]=stats(pairs.map(r=>r[key]).filter(v=>v!==null));
const report={identity:'n08-cold-schedule-stages-analysis/1',status:'FAILED_COLD_STAGES_ANALYZED_NOT_QUALIFIED',qualification:'NOT_RUN',rows:trace.seen,overwritten:trace.overwritten,overload:raw.failedRuntime.hostScheduleOverload,pairs,summary,negativeControls:Object.keys(controls),bindings,
 limitations:['27 continuous advances pair with exactly one contained reply, render admission and publication; Tick1 manual/startup and unrelated startup pulse gaps excluded from paired statistics.','The final completion acknowledgement lies beyond overload freeze and remains unobserved, not zero.','Before-main-reply span includes worker work, native work, transport and OS delivery; it does not isolate any of them or establish thread CPU. Main reply and render spans overlap. Simulation is separate native evidence and is not subtracted across clock domains.','Collector failed at Tick28 before600 warmup; neither15second interval nor13-owner normal-success retirement checks were reached. Root cleanup exited0. No frame/input/performance qualification.']};
const output=join(folder,'cold-schedule-analysis.json');writeFileSync(output,JSON.stringify(report,null,2),{flag:'wx'});console.log(JSON.stringify({output,rows:trace.seen,overload:report.overload,summary,negativeControls:report.negativeControls}));
