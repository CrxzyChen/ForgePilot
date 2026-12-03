/** Source-map attribution plus conservative profile-clock overlap brackets. */
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { hashFile } from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/analyze-engine-main-cpu.mjs');
const contract=resolve('docs/development/contracts/N08-WORKER-SEND-TIMELINE.json');
const receipt=resolve(process.argv[2]), read=p=>JSON.parse(readFileSync(p,'utf8'));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/send-main-analysis-'));
let code=readFileSync(source,'utf8');
const before="const receipt = resolve('artifacts/engine-functional/N08/studio-engine-profile-main-cpu/run-q062y5/result.json');";
assert.equal(code.split(before).length,2);code=code.replace(before,'const receipt = '+JSON.stringify(receipt)+';');
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
const generated=join(out,'analyze.mjs');writeFileSync(generated,code);
await import(pathToFileURL(generated).href);
const gate=read(receipt),profilePath=gate.cases[0].details.cpu.path,folder=dirname(profilePath);
const analysisPath=join(folder,'main-cpu-analysis.json'),analysis=read(analysisPath),rawPath=join(folder,'result.json'),raw=read(rawPath),tracePath=join(folder,'schedule-timeline.json'),trace=read(tracePath),profile=read(profilePath);
assert.equal(raw.status,'PASS');assert.equal(raw.mainProfilerClockBefore.origin,raw.mainProfilerClockAfter.origin);assert.equal(raw.mainProfilerClockBefore.origin,trace.timeOrigin);
const lower=raw.mainProfilerClockBefore.now,upper=raw.mainProfilerClockAfter.now;assert(upper>=lower);
const rows=trace.rows,permits=rows.filter(r=>r[1]===1),active=[Math.min(...permits.map(r=>r[2])),Math.max(...permits.map(r=>r[3]))];
const nodes=new Map(analysis.nodes.map(r=>[r.id,r])),parents=new Map();for(const node of profile.nodes)for(const child of node.children??[])parents.set(child,node.id);
let elapsed=0;const samples=profile.samples.map((id,i)=>{const start=elapsed;elapsed+=profile.timeDeltas[i]/1000;return{id,startLower:lower+start,endUpper:upper+elapsed,weightUs:profile.timeDeltas[i]};});
const gaps=[];
for(const received of rows.filter(r=>r[1]===17&&r[2]>=active[0]&&r[3]<=active[1])){
  const post=rows.filter(r=>r[1]===21&&r[4]===received[4]&&r[2]<=received[3]).sort((a,b)=>b[2]-a[2])[0];
  if(!post)continue;
  const prepare=rows.find(r=>r[1]===20&&r[4]===post[4]&&r[3]===post[2]);assert(prepare);
  const selected=samples.filter(s=>s.startLower>=post[3]&&s.endUpper<=received[2]);
  const counts=new Map();for(const s of selected){const row=nodes.get(s.id);assert(row);const count=counts.get(s.id)??{id:s.id,samples:0,weightUs:0,frame:row.frame,mapped:row.mapped,stack:[]};if(!count.stack.length){for(let id=s.id;id;id=parents.get(id)){const n=nodes.get(id);count.stack.push({frame:n.frame,mapped:n.mapped});}}count.samples++;count.weightUs+=s.weightUs;counts.set(s.id,count);}
  gaps.push({tick:received[4],prepareMs:prepare[3]-prepare[2],postMessageMs:post[3]-post[2],postEndMs:post[3],receiveStartMs:received[2],remainingGapMs:received[2]-post[3],clockContainedSamples:selected.length,samples:[...counts.values()].sort((a,b)=>b.weightUs-a.weightUs)});
}
const statistics={};for(const [kind,name]of [[20,'workerReplyPrepare'],[21,'workerPostMessage']]){const values=rows.filter(r=>r[1]===kind&&r[2]>=active[0]&&r[3]<=active[1]).map(r=>r[3]-r[2]).sort((a,b)=>a-b);assert(values.length);statistics[name]={samples:values.length,p50Ms:values[Math.floor((values.length-1)/2)],p95Ms:values[Math.ceil(values.length*.95)-1],maxMs:values.at(-1)};}
const result={identity:'n08-worker-send-main-profile-analysis/1',status:'DIAGNOSTIC_NOT_QUALIFICATION',runtime:raw.profileRuntime.status,overload:raw.profileRuntime.hostScheduleOverload??null,rows:rows.length,overwritten:trace.overwritten,active,clock:{lower,upper,uncertaintyMs:upper-lower},statistics,longestGaps:gaps.sort((a,b)=>b.remainingGapMs-a.remainingGapMs).slice(0,8),hashes:Object.fromEntries([source,contract,receipt,import.meta.filename,generated,analysisPath,rawPath,tracePath,profilePath].map(p=>[p,hashFile(p)])),limitations:['V8 sample weights are not CPU times. Only samples whose complete start/end uncertainty interval lies within the gap are selected. Function mapping denotes function entry, not precise executing line.','Remaining gap can include transfer/deserialization, event dispatch or OS scheduling. No unique cause follows from a sample label alone.','Worker sender intervals ride in the next existing reply; final pending interval can be missing. Ring overwrites explicit; no qualification claim.']};
const path=join(folder,'send-main-analysis.json');writeFileSync(path,JSON.stringify(result,null,2),{flag:'wx'});
console.log(JSON.stringify({path,runtime:result.runtime,overload:result.overload,statistics,clock:result.clock,gaps:result.longestGaps.map(r=>({...r,samples:r.samples.slice(0,4)}))}));
