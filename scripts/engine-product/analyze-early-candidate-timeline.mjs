import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {hashFile} from '../engine/evidence.ts';
const read=p=>JSON.parse(readFileSync(p,'utf8'));
const gatePath=resolve(process.argv[2]),gate=read(gatePath);
assert.equal(gate.status,'PASS');assert.deepEqual(gate.failures,[]);assert.deepEqual(gate.skips,[]);assert.deepEqual(gate.changedInputs,[]);
const bindings={[gatePath]:hashFile(gatePath),[import.meta.filename]:hashFile(import.meta.filename)};
for(const [p,h] of Object.entries({...gate.hashes,...gate.artifactHashes})){assert.equal(hashFile(p),h,p);bindings[p]=h;}
const paths=Object.keys(gate.artifactHashes).filter(p=>p.endsWith('presentation-fence-timeline.json'));assert.equal(paths.length,1);
const path=paths[0],trace=read(path);
function parse(trace){
  assert.equal(trace.version,'n08-presentation-fence-timeline/2');assert.equal(trace.overflow,0);
  assert(trace.rows.length>0&&trace.rows.length<=16384);assert(Number.isSafeInteger(trace.candidates)&&trace.candidates>=0);
  const fences=new Map(),draws=[],preparations=[];let active,previous=-Infinity;
  for(const [index,row] of trace.rows.entries()){
    assert(Array.isArray(row)&&row.length===5&&row.every(Number.isFinite));
    const [kind,at,id,value,extra]=row;assert(Number.isInteger(kind)&&kind>=1&&kind<=8);assert(at>=0&&at>=previous);previous=at;
    assert(Number.isSafeInteger(id)&&id>=0);
    if(kind===5||kind===7){assert.equal(id,0);assert.equal(active,undefined);active={index:draws.length+(kind===5?1:0),start:at,kind};continue;}
    if(kind===6||kind===8){assert.equal(id,0);assert(active);assert.equal(active.kind,kind-1);
      if(kind===6){assert(Number.isSafeInteger(value)&&value>=-1);assert(extra===0||extra===1);draws.push({...active,end:at,elapsedMs:at-active.start,tick:value,pending:extra===1});}
      else{assert([0,1,2].includes(value));preparations.push({...active,end:at,elapsedMs:at-active.start,result:value});}
      active=undefined;continue;
    }
    assert(id>0&&id<=trace.candidates);assert(active,'GPU event outside observed draw/preparation callback');
    if(kind===1){assert(!fences.has(id));fences.set(id,{id,submittedAt:at,submitDraw:active.index,submitPhase:active.kind===5?'raf':'preparation',polls:[]});continue;}
    const fence=fences.get(id);assert(fence);assert.equal(fence.validatedAt,undefined);
    if(kind===2){assert.equal(fence.validationStart,undefined);assert(Number.isInteger(value)&&extra>=0);fence.polls.push({at,status:value,candidateElapsedMs:extra,draw:active.index,phase:active.kind===5?'raf':'preparation'});}
    else if(kind===3){assert(fence.polls.length>0);assert.equal(fence.validationStart,undefined);assert.equal(trace.rows[index-1][0],2);assert.equal(trace.rows[index-1][2],id);fence.validationStart=at;fence.readyDraw=active.index;}
    else{assert.notEqual(fence.validationStart,undefined);fence.validatedAt=at;}
  }
  assert.equal(active,undefined);assert.equal(fences.size,trace.candidates);
  const completed=[],unfinished=[];
  for(const fence of fences.values()){
    if(fence.validatedAt===undefined){unfinished.push(fence);continue;}
    completed.push({...fence,submitToFirstPollMs:fence.polls[0].at-fence.submittedAt,
      submitToValidationMs:fence.validatedAt-fence.submittedAt,validationMs:fence.validatedAt-fence.validationStart,
      rafStepsToFirstPoll:fence.polls[0].draw-fence.submitDraw});
  }
  assert(completed.length>0);return{completed,unfinished,draws,preparations};
}
assert.deepEqual(Object.keys(trace.work).sort(),['cancelFrame','cancelTask','created','installed','uninstalled']);assert(Object.values(trace.work).every(n=>Number.isSafeInteger(n)&&n>=0));const parsed=parse(trace),negativeControls=[];
for(const [name,mutate] of [
  ['overflow',t=>{t.overflow=1;}],
  ['negative-time',t=>{t.rows[0][1]=-1;}],
  ['backward-time',t=>{t.rows.at(-1)[1]=t.rows[0][1]-1;}],
  ['invalid-kind',t=>{t.rows[0][0]=9;}],
  ['unknown-fence',t=>{t.rows.find(r=>r[0]===2)[2]=t.candidates+1;}],
  ['unpaired-validation',t=>{const r=t.rows.find(r=>r[0]===3);r[0]=4;}],
  ['unclosed-draw',t=>{const i=t.rows.findIndex(r=>r[0]===6);t.rows.splice(i,1);}]
]){const copy=structuredClone(trace);mutate(copy);assert.throws(()=>parse(copy),undefined,name);negativeControls.push(name);}
function stats(values){const sorted=values.toSorted((a,b)=>a-b);return{count:sorted.length,min:sorted[0],p50:sorted[Math.ceil(sorted.length*.5)-1],p95:sorted[Math.ceil(sorted.length*.95)-1],max:sorted.at(-1)};}
const statuses={};for(const f of parsed.completed)for(const p of f.polls)statuses[p.status]=(statuses[p.status]??0)+1;
let carriedCpu=0;const frameCpu=[];
for(const callback of [...parsed.draws,...parsed.preparations].sort((a,b)=>a.start-b.start)){
  carriedCpu+=callback.elapsedMs;
  if(callback.kind===5&&!callback.pending){frameCpu.push({tick:callback.tick,cpuMs:carriedCpu});carriedCpu=0;}
}
assert(Math.abs(frameCpu.reduce((n,r)=>n+r.cpuMs,0)+carriedCpu-[...parsed.draws,...parsed.preparations].reduce((n,r)=>n+r.elapsedMs,0))<1e-7);
const result={identity:'n08-early-candidate-analysis/1',schedulerWork:trace.work,status:'ANALYZED',qualification:'NOT_RUN',trace:path,
  rows:trace.rows.length,candidates:trace.candidates,completed:parsed.completed.length,unfinished:parsed.unfinished,
  submittedInPreparation:parsed.completed.filter(f=>f.submitPhase==='preparation').length,
  firstPollReady:parsed.completed.filter(f=>f.polls.length===1).length,statuses,
  submitToFirstPollMs:stats(parsed.completed.map(f=>f.submitToFirstPollMs)),
  submitToValidationMs:stats(parsed.completed.map(f=>f.submitToValidationMs)),validationMs:stats(parsed.completed.map(f=>f.validationMs)),
  rafStepsToFirstPoll:stats(parsed.completed.map(f=>f.rafStepsToFirstPoll)),
  drawCpuMs:stats(parsed.draws.map(d=>d.elapsedMs)),drawStartCadenceMs:stats(parsed.draws.slice(1).map((d,i)=>d.start-parsed.draws[i].start)),
  preparationCallbacks:parsed.preparations.length,preparationCpuMs:stats(parsed.preparations.map(p=>p.elapsedMs)),completedFrameCpuMs:stats(frameCpu.map(r=>r.cpuMs)),unattributedCpuMs:carriedCpu,firstPollInPreparation:parsed.completed.filter(f=>f.polls[0].phase==='preparation').length,
  pendingDraws:parsed.draws.filter(d=>d.pending).length,draws:parsed.draws,preparations:parsed.preparations,frameCpu,fences:parsed.completed,negativeControls,bindings,
  limitations:['Fifteen-second instrumented ordinary timeline; candidates without a recorded validation are reported separately, never counted as completed. Cancellation and capture-end pending cannot be distinguished by this event schema.',
    'Submission-to-first-poll includes scheduling and GPU availability. A successful first poll gives no earlier GPU-ready timestamp; no unique GPU/CPU cause or timing subtraction is justified.',
    'CPU callbacks and existing zero-timeout availability checks do not establish GPU elapsed time, OS presents, scanout, physical input latency, or full performance acceptance.']};
const output=join(dirname(path),'early-candidate-analysis.json');writeFileSync(output,JSON.stringify(result,null,2),{flag:'wx'});
console.log(JSON.stringify({output,...Object.fromEntries(Object.entries(result).filter(([k])=>!['draws','preparations','frameCpu','fences','bindings','unfinished'].includes(k))),unfinished:parsed.unfinished.length}));
