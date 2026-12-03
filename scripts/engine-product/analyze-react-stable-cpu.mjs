/** Exclusive sample weights in an explicitly bracketed stable React cohort. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {hashFile} from '../engine/evidence.ts';
const require=createRequire(import.meta.url),{SourceMapConsumer}=require('source-map-js');
const folder=resolve(process.argv[2]),gatePath=resolve(process.argv[3]),hashes={};
const read=p=>{hashes[p]=hashFile(p);return JSON.parse(readFileSync(p,'utf8'));};
const mapped=read(join(folder,'cache-task-cpu-analysis.json')),cpu=read(join(folder,'cache-task.cpuprofile')),trace=read(join(folder,'gpu-service-trace.json')),fence=read(join(folder,'fence-callback-analysis.json')),gate=read(gatePath);
for(const[p,h]of Object.entries(mapped.hashes))assert.equal(hashFile(p),h,p);
assert.equal(gate.status,'PASS');assert.equal(gate.failures.length,0);assert.equal(gate.skips.length,0);
const bounds=[mapped.clockBrackets.start[1],mapped.clockBrackets.end[0]];assert(bounds[0]<bounds[1]);
function union(rows){const out=[];for(const[a,b]of [...rows].sort((a,b)=>a[0]-b[0])){assert(a<=b);if(a===b)continue;if(out.length&&a<=out.at(-1)[1])out.at(-1)[1]=Math.max(b,out.at(-1)[1]);else out.push([a,b]);}return out;}
function intersect(a,b){const out=[];for(const[x,y]of a)for(const[p,q]of b){const lo=Math.max(x,p),hi=Math.min(y,q);if(lo<hi)out.push([lo,hi]);}return union(out);}
const maps=new Map();
function mapFrame(f){
 if(!f.url?.startsWith('file:'))return null;
 const bundle=fileURLToPath(f.url),mp=bundle+'.map';for(const p of[bundle,mp]){const h=gate.hashes[p]??gate.artifactHashes[p];assert(h,p);assert.equal(hashFile(p),h);hashes[p]=h;}
 if(!maps.has(mp))maps.set(mp,new SourceMapConsumer(read(mp)));
 return maps.get(mp).originalPositionFor({line:f.lineNumber,column:f.columnNumber-1});
}
const callbacks=[];
for(const e of trace.traceEvents){
 if(e.name!=='FunctionCall'||e.ph!=='X'||e.pid!==fence.renderer.pid||e.tid!==fence.renderer.tid||e.ts>=bounds[1]||e.ts+e.dur<=bounds[0])continue;
 const f=e.args?.data??{},position=mapFrame(f);
 if(position?.source?.includes('/react-dom/'))callbacks.push({start:e.ts,end:e.ts+e.dur,frame:f,mapped:position});
}
assert(callbacks.length>0);
const stable=[bounds],waits=intersect(union(fence.segments.map(s=>[s.cacheTaskEnd-s.cacheWaitMs*1000,s.cacheTaskEnd])),stable),react=intersect(union(callbacks.map(c=>[c.start,c.end])),stable);
const cohorts={stable,cache:waits,react,reactCache:intersect(waits,react)};
const weight=(lo,hi,windows)=>windows.reduce((s,[a,b])=>s+Math.max(0,Math.min(b,hi)-Math.max(a,lo)),0);
const nodes=new Map(mapped.ranked.map(r=>[r.id,{...r,weights:{stable:0,cache:0,react:0,reactCache:0},inclusive:{stable:0,cache:0,react:0,reactCache:0}}])),parents=new Map();
for(const n of cpu.nodes)for(const id of n.children??[]){assert(!parents.has(id));parents.set(id,n.id);}
let cursor=cpu.startTime,high=cursor;const anomalies=[];
for(let i=0;i<cpu.samples.length;i++){
 const next=cursor+cpu.timeDeltas[i];if(next<cursor||cursor<high){anomalies.push(i);high=Math.max(high,next);cursor=next;continue;}
 const node=nodes.get(cpu.samples[i]);assert(node);for(const[name,windows]of Object.entries(cohorts)){const w=weight(cursor,next,windows);node.weights[name]+=w;const visited=new Set();for(let n=node;n;n=nodes.get(parents.get(n.id))){assert(!visited.has(n.id));visited.add(n.id);n.inclusive[name]+=w;}}
 cursor=next;high=next;
}
assert.deepEqual(anomalies,mapped.timestampAnomalies.map(r=>r.index));
const grouped=new Map();for(const n of nodes.values()){const source=n.mapped?.source??n.frame.functionName,line=n.mapped?.line??null,key=JSON.stringify([source,line]);const row=grouped.get(key)??{source,line,excerpt:n.sourceExcerpt,weightsMs:{stable:0,cache:0,react:0,reactCache:0}};for(const k of Object.keys(cohorts))row.weightsMs[k]+=n.weights[k]/1000;grouped.set(key,row);}
const rows=[...grouped.values()],totals={};for(const[k,windows]of Object.entries(cohorts)){const sampledMs=rows.reduce((s,r)=>s+r.weightsMs[k],0),wallMs=windows.reduce((s,[a,b])=>s+b-a,0)/1000;assert(sampledMs<=wallMs+.00001);totals[k]={wallMs,sampledMs,unassignedMs:wallMs-sampledMs};}
assert.deepEqual(intersect([[0,10]],[[2,3],[5,8]]),[[2,3],[5,8]]);assert.equal(weight(0,10,[[2,3],[5,8]]),4);assert.deepEqual(union([[0,3],[2,5]]),[[0,5]]);
assert.equal(weight(bounds[0]-100,bounds[0],stable),0);assert.equal(weight(bounds[1],bounds[1]+100,stable),0);
const result={identity:'n08-react-stable-cpu-analysis/1',status:'BRACKETED_STABLE_REACT_AND_CACHE_SAMPLE_COHORTS',qualification:'NOT_RUN',boundsUs:bounds,totals,samples:cpu.samples.length,timestampAnomalies:mapped.timestampAnomalies,callbacks,rankedReactSelf:rows.filter(r=>r.weightsMs.react>0).sort((a,b)=>b.weightsMs.react-a.weightsMs.react),rankedReactCacheSelf:rows.filter(r=>r.weightsMs.reactCache>0).sort((a,b)=>b.weightsMs.reactCache-a.weightsMs.reactCache),rankedCacheSelf:rows.filter(r=>r.weightsMs.cache>0).sort((a,b)=>b.weightsMs.cache-a.weightsMs.cache),reactInclusive:[...nodes.values()].filter(r=>r.inclusive.react>0).sort((a,b)=>b.inclusive.react-a.inclusive.react).slice(0,40).map(r=>({frame:r.frame,mapped:r.mapped,excerpt:r.sourceExcerpt,weightsUs:r.inclusive})),checks:['source-map bundles match gate','startup and stop brackets excluded from supplementary cohort','negative and overlapping timestamps retained and excluded identically','nested callback intervals unioned','sample weights never exceed wall scope','synthetic disjoint intersection and overlap conservation'],limitations:['Samples are estimated time weights, not exact native self CPU. Program/idle/GC weights remain explicit.','React callback enclosures identify caller scope; sample ancestry helps identify nested work, not causality or counterfactual savings.','Original full profile and original cache analysis preserved. Different stable cohort must not replace full input qualification.'],hashes:{...hashes,[import.meta.filename]:hashFile(import.meta.filename)}};
writeFileSync(join(folder,'react-stable-cpu-analysis.json'),JSON.stringify(result,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify({totals,callbacks:callbacks.length,hot:result.rankedReactSelf.slice(0,12),cache:result.rankedReactCacheSelf.slice(0,8)}));
