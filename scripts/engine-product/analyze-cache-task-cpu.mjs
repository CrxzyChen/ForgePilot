/** Sample weights clipped to observed cache-task waits; never sum inclusive stacks. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {hashFile} from '../engine/evidence.ts';
const require=createRequire(import.meta.url),{SourceMapConsumer}=require('source-map-js');
const read=p=>JSON.parse(readFileSync(p,'utf8')),rawPath=resolve(process.argv[2]),folder=dirname(rawPath),raw=read(rawPath);
const analysisPath=resolve(folder,'fence-callback-analysis.json'),a=read(analysisPath),tracePath=resolve(folder,'gpu-service-trace.json'),trace=read(tracePath);
for(const [p,h]of Object.entries(a.hashes))assert.equal(hashFile(p),h,p);
const cpuPath=resolve(folder,'cache-task.cpuprofile'),cpu=read(cpuPath);
assert.equal(raw.status,'PASS');assert.equal(resolve(raw.cacheTaskCpu.path),cpuPath);assert.equal(raw.cacheTaskCpu.samples,cpu.samples.length);
const gatePath=resolve('artifacts/engine-functional/N08/cache-task-cpu/run-TbwXJO/result.json'),gate=read(gatePath);
assert.equal(gate.status,'PASS');assert.equal(hashFile(cpuPath),gate.artifactHashes[cpuPath]);
const hashes={[rawPath]:hashFile(rawPath),[analysisPath]:hashFile(analysisPath),[tracePath]:hashFile(tracePath),[cpuPath]:hashFile(cpuPath),[gatePath]:hashFile(gatePath),[import.meta.filename]:hashFile(import.meta.filename),[require.resolve('source-map-js')]:hashFile(require.resolve('source-map-js'))};
const mark=name=>{const es=trace.traceEvents.filter(e=>e.name===name);assert.equal(es.length,1);assert.equal(es[0].pid,a.renderer.pid);assert.equal(es[0].tid,a.renderer.tid);return es[0].ts;};
const brackets={start:[mark('cache-cpu-start-before'),mark('cache-cpu-start-after')],end:[mark('cache-cpu-stop-before'),mark('cache-cpu-stop-after')]};
function validateProfile(profile){
 assert(brackets.start[0]<=profile.startTime&&profile.startTime<=brackets.start[1]);assert(brackets.end[0]<=profile.endTime&&profile.endTime<=brackets.end[1]);
 assert(profile.samples.length>0&&profile.samples.length<=30000&&profile.samples.length===profile.timeDeltas.length);
 const ids=new Set(profile.nodes.map(n=>n.id));assert.equal(ids.size,profile.nodes.length);assert(profile.samples.every(id=>ids.has(id)));assert(profile.timeDeltas.every(n=>Number.isFinite(n)));
 let at=profile.startTime;for(const d of profile.timeDeltas){at+=d;assert(at>=profile.startTime&&at<=profile.endTime);}
 assert(profile.startTime+profile.timeDeltas.reduce((s,n)=>s+n,0)<=profile.endTime);
}
validateProfile(cpu);
const negative=[];
for(const [name,edit]of [['wrong-clock',r=>r.startTime=0],['foreign-node',r=>r.samples[0]=-1],['timestamp-before-start',r=>r.timeDeltas[0]=-1],['sample-count',r=>r.timeDeltas.pop()]]){
 const r=structuredClone(cpu);edit(r);assert.throws(()=>validateProfile(r));negative.push(name);
}
function union(rows){const out=[];for(const [lo,hi]of rows.sort((a,b)=>a[0]-b[0])){assert(lo<=hi);if(out.length&&lo<=out.at(-1)[1])out.at(-1)[1]=Math.max(hi,out.at(-1)[1]);else out.push([lo,hi]);}return out;}
const waits=union(a.segments.map(s=>[s.cacheTaskEnd-s.cacheWaitMs*1000,s.cacheTaskEnd]));
const overlap=(lo,hi)=>waits.reduce((sum,[a,b])=>sum+Math.max(0,Math.min(b,hi)-Math.max(a,lo)),0);
const maps=new Map(),nodes=new Map(),parents=new Map();
for(const n of cpu.nodes){
 let mapped=null,sourceExcerpt;
 const f=n.callFrame;
 if(f.url.startsWith('file:')&&f.lineNumber>=0&&f.columnNumber>=0){
  const bundle=fileURLToPath(f.url),mp=bundle+'.map';
  if(existsSync(mp)){
   for(const p of [bundle,mp]){const h=gate.hashes[p]??gate.artifactHashes[p];assert(h,p);assert.equal(hashFile(p),h);hashes[p]=h;}
   if(!maps.has(mp))maps.set(mp,new SourceMapConsumer(read(mp)));
   const map=maps.get(mp);mapped=map.originalPositionFor({line:f.lineNumber+1,column:f.columnNumber});
   if(mapped.source){const text=map.sourceContentFor(mapped.source,true);if(text)sourceExcerpt=text.split('\n').slice(Math.max(0,mapped.line-2),mapped.line+3);}
  }
 }
 nodes.set(n.id,{id:n.id,frame:f,mapped,sourceExcerpt,wholeSelfUs:0,cacheSelfUs:0,cacheInclusiveUs:0,samples:0,cacheSamples:0});
 for(const id of n.children??[]){assert(!parents.has(id));parents.set(id,n.id);}
}
let cursor=cpu.startTime,highWater=cursor,total=0,cacheTotal=0;const timestampAnomalies=[];
for(let i=0;i<cpu.samples.length;i++){
 const next=cursor+cpu.timeDeltas[i];
 if(next<cursor||cursor<highWater){timestampAnomalies.push({index:i,deltaUs:cpu.timeDeltas[i],from:cursor,to:next,highWater});highWater=Math.max(highWater,next);cursor=next;continue;}
 const weight=overlap(cursor,next),n=nodes.get(cpu.samples[i]);n.wholeSelfUs+=next-cursor;n.cacheSelfUs+=weight;n.samples++;if(weight)n.cacheSamples++;total+=next-cursor;cacheTotal+=weight;
 const visited=new Set();for(let at=n;at;at=nodes.get(parents.get(at.id))){assert(!visited.has(at.id));visited.add(at.id);at.cacheInclusiveUs+=weight;}
 cursor=next;highWater=next;
}
const ranked=[...nodes.values()].sort((a,b)=>b.cacheSelfUs-a.cacheSelfUs),inclusive=[...nodes.values()].sort((a,b)=>b.cacheInclusiveUs-a.cacheInclusiveUs);
const grouped=new Map();
for(const row of ranked){
 const source=row.mapped?.source??row.frame.functionName,line=row.mapped?.line??null,key=JSON.stringify([source,line]);
 const sum=grouped.get(key)??{source,line,cacheSelfMs:0,wholeSelfMs:0};sum.cacheSelfMs+=row.cacheSelfUs/1000;sum.wholeSelfMs+=row.wholeSelfUs/1000;grouped.set(key,sum);
}
const groupedSelf=[...grouped.values()].sort((a,b)=>b.cacheSelfMs-a.cacheSelfMs);
const functionRows=[];
for(const e of trace.traceEvents){
 if(e.pid!==a.renderer.pid||e.tid!==a.renderer.tid||e.ph!=='X'||e.name!=='FunctionCall')continue;
 const weight=overlap(e.ts,e.ts+e.dur);if(!weight)continue;
 const d=e.args?.data??{};functionRows.push({functionName:d.functionName,url:d.url,line:d.lineNumber,column:d.columnNumber,overlapUs:weight});
}
const result={identity:'n08-cache-task-cpu-analysis/1',status:'CLOCK_BRACKETED_SOURCE_MAPPED_CACHE_WAIT_SAMPLES',qualification:'NOT_RUN',clockBrackets:brackets,profileStart:cpu.startTime,profileEnd:cpu.endTime,samples:cpu.samples.length,observedCacheWaitMs:waits.reduce((s,[a,b])=>s+b-a,0)/1000,sampledCacheWaitMs:cacheTotal/1000,sampledMs:total/1000,timestampAnomalies,unattributedProfileMs:(cpu.endTime-cpu.startTime-total)/1000,excludedFences:a.excludedFences??[],negativeControls:negative,groupedSelf,ranked,inclusiveTop:inclusive.slice(0,40),functionRows,
 limitations:['CPU sample weights are estimated attribution, not exact function wall durations. Inclusive ancestor weights overlap and must not be summed.','Negative timestamp deltas and recovery intervals overlapping prior samples are excluded whole, never sorted or reassigned; all anomalies and unassigned duration are reported.','Only unambiguous native-task/application-poll lifetimes from the first16input trace are included; excluded identities remain explicit.','Profile start/end fall inside explicit Chrome clock brackets. Instrumentation overhead is included; this capture is not ordinary performance qualification.'],hashes};
const out=resolve(folder,'cache-task-cpu-analysis.json');writeFileSync(out,JSON.stringify(result,null,2),{flag:'wx'});
console.log(JSON.stringify({path:out,cacheMs:result.sampledCacheWaitMs,excluded:result.excludedFences.length,hot:ranked.slice(0,16).map(r=>({fn:r.frame.functionName,mapped:r.mapped,cacheMs:r.cacheSelfUs/1000,wholeMs:r.wholeSelfUs/1000})),inclusive:inclusive.slice(0,12).map(r=>({fn:r.frame.functionName,mapped:r.mapped,cacheMs:r.cacheInclusiveUs/1000}))}));
