/** Sample weights locate work; they do not replace exact task/GC wall spans. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {hashFile} from '../engine/evidence.ts';
const require=createRequire(import.meta.url),{SourceMapConsumer}=require('source-map-js');
const folder=resolve(process.argv[2]),read=p=>JSON.parse(readFileSync(p,'utf8'));
const profilePath=join(folder,'main-reentry-cpu.json'),rawPath=join(folder,'result.json');
const raw=read(rawPath),profile=read(profilePath);
assert.equal(raw.status,'PASS');assert.equal(raw.progress.frames,4200);
assert.equal(raw.retirement.checked,13);assert.deepEqual(raw.retirement.alive,[]);
const preparedPath=join(dirname(folder),'prepared.json'),prepared=read(preparedPath);
const expected={...prepared.sourceHashes,...prepared.artifactHashes};
const bindings=Object.fromEntries([profilePath,rawPath,preparedPath,import.meta.filename,require.resolve('source-map-js')].map(p=>[p,hashFile(p)]));
const nodes=new Map(),parents=new Map(),maps=new Map();
for(const node of profile.nodes){
 assert(!nodes.has(node.id));const frame=node.callFrame;let mapped=null;
 if(frame.url.startsWith('file:')&&frame.lineNumber>=0&&frame.columnNumber>=0){
  const bundle=fileURLToPath(frame.url),path=bundle+'.map';
  if(existsSync(path)){
   for(const p of [bundle,path]){assert(expected[p],p);assert.equal(hashFile(p),expected[p],p);bindings[p]=expected[p];}
   let map=maps.get(path);if(!map){map=new SourceMapConsumer(read(path));maps.set(path,map);}
   mapped=map.originalPositionFor({line:frame.lineNumber+1,column:frame.columnNumber});
  }
 }
 nodes.set(node.id,{id:node.id,frame,mapped,selfUs:0,inclusiveUs:0,samples:0});
 for(const child of node.children??[]){assert(!parents.has(child));parents.set(child,node.id);}
}
assert.equal(profile.samples.length,profile.timeDeltas.length);
const bySource=new Map(),byOwner=new Map();let total=0;
for(let i=0;i<profile.samples.length;i++){
 const node=nodes.get(profile.samples[i]),delta=profile.timeDeltas[i];assert(node&&Number.isFinite(delta)&&delta>=0);
 node.selfUs+=delta;node.samples++;total+=delta;const chain=[];
 for(let n=node;n;n=nodes.get(parents.get(n.id))){chain.push(n);n.inclusiveUs+=delta;}
 const source=node.mapped?.source??node.frame.functionName??'(unknown)';
 bySource.set(source,(bySource.get(source)??0)+delta);
 const owner=['(idle)','(program)','(garbage collector)'].includes(node.frame.functionName)?node.frame.functionName:
  chain.find(n=>n.mapped?.source?.includes('/studio/'))?.mapped.source??'(unmapped)';
 byOwner.set(owner,(byOwner.get(owner)??0)+delta);
}
const rank=m=>[...m].map(([name,us])=>({name,sampledMs:us/1000,percent:100*us/total})).sort((a,b)=>b.sampledMs-a.sampledMs);
const rows=[...nodes.values()].sort((a,b)=>b.selfUs-a.selfUs);
const result={identity:'n08-main-reentry-cpu/1',status:'SAMPLED_NOT_QUALIFIED',samples:profile.samples.length,
 sampledMs:total/1000,durationMs:(profile.endTime-profile.startTime)/1000,owners:rank(byOwner),selfSources:rank(bySource),
 nodes:rows,hashes:bindings,productionChanged:false,
 limitations:['Sampling and tracing can perturb scheduling.','Inclusive stack weights overlap and must not be summed.',
 'Program/native samples do not prove a specific native function.','GC samples are not exact GC wall time; use trace unions.']};
const output=join(folder,'main-reentry-cpu-analysis.json');writeFileSync(output,JSON.stringify(result,null,2),{flag:'wx'});
console.log(JSON.stringify({output,samples:result.samples,owners:result.owners.slice(0,10),
 hot:rows.slice(0,18).map(n=>({function:n.frame.functionName,mapped:n.mapped,selfMs:n.selfUs/1000,inclusiveMs:n.inclusiveUs/1000}))}));
