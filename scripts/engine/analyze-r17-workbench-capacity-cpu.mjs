import assert from 'node:assert/strict';
import { existsSync,writeFileSync } from 'node:fs';
import { dirname,join,resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { hashFile,readJson } from './evidence.ts';
const require=createRequire(import.meta.url),{SourceMapConsumer}=require('source-map-js');
const receipt=process.argv[2];assert(receipt);const gate=readJson(receipt);assert.equal(gate.status,'PASS');assert.deepEqual(gate.failures,[]);assert.deepEqual(gate.skips,[]);assert.deepEqual(gate.changedInputs,[]);
for(const [p,h]of Object.entries({...gate.hashes,...gate.artifactHashes}))assert.equal(hashFile(p),h,p);
const profilePath=gate.cases[0].details.cpuProfile,profile=readJson(profilePath),out=dirname(profilePath),config=readJson(join(out,'config.json'));
const maps=new Map(),bindings={[receipt]:hashFile(receipt),[profilePath]:hashFile(profilePath),[process.argv[1]]:hashFile(process.argv[1]),[require.resolve('source-map-js')]:hashFile(require.resolve('source-map-js'))};
const rows=new Map(),parents=new Map();
for(const n of profile.nodes){assert(!rows.has(n.id));const frame=n.callFrame;let source=null;
 if(frame.url?.startsWith('file:')&&frame.lineNumber>=0&&frame.columnNumber>=0){const bundle=fileURLToPath(frame.url),mapPath=bundle+'.map';
  if(resolve(bundle).startsWith(resolve(config.appRoot))&&existsSync(mapPath)){
   assert.equal(hashFile(mapPath),gate.hashes[mapPath]??gate.artifactHashes[mapPath],mapPath);let map=maps.get(mapPath);if(!map){map=new SourceMapConsumer(readJson(mapPath));maps.set(mapPath,map);bindings[mapPath]=hashFile(mapPath);}
   source=map.originalPositionFor({line:frame.lineNumber+1,column:frame.columnNumber});
  }
 }
 rows.set(n.id,{id:n.id,frame,source,selfUs:0,samples:0});for(const child of n.children??[]){assert(!parents.has(child));parents.set(child,n.id);}
}
const owners=new Map(),inclusive=new Map();let totalUs=0;
assert.equal(profile.samples.length,profile.timeDeltas.length);
for(let i=0;i<profile.samples.length;i++){
 const row=rows.get(profile.samples[i]),us=profile.timeDeltas[i];assert(row&&us>=0);row.selfUs+=us;row.samples++;totalUs+=us;
 const chain=[];for(let current=row;current;current=rows.get(parents.get(current.id)))chain.push(current);
 const special=['(idle)','(garbage collector)','(program)'].includes(row.frame.functionName);
 const owner=special?row.frame.functionName:chain.find(r=>r.source?.source?.replaceAll('\\','/').includes('/studio/'))?.source.source??(chain.find(r=>r.frame.url)?.frame.url||'(native/unknown)');
 owners.set(owner,(owners.get(owner)??0)+us);
 for(const key of new Set(chain.map(r=>r.source?.source??(r.frame.url||'(native/unknown)'))))inclusive.set(key,(inclusive.get(key)??0)+us);
}
assert.equal([...owners.values()].reduce((a,b)=>a+b,0),totalUs);
const ranking=map=>[...map].map(([source,us])=>({source,ms:us/1000,percent:100*us/totalUs})).sort((a,b)=>b.ms-a.ms);
const result={identity:'r17-workbench-capacity-main-cpu-analysis/1',status:'PASS',receipt,profilePath,bindings,samples:profile.samples.length,totalSampledMs:totalUs/1000,owners:ranking(owners),inclusiveSources:ranking(inclusive),nodes:[...rows.values()].sort((a,b)=>b.selfUs-a.selfUs),qualification:'DIAGNOSTIC_ONLY',limitations:['Sampling deltas estimate observed main-thread time including idle and GC; not exact per-function CPU durations.','Inclusive sources overlap and must not be summed. No renderer/native child CPU attribution or input-latency qualification.']};
const path=join(out,'analysis-v2.json');writeFileSync(path,JSON.stringify(result,null,2),{flag:'wx'});
console.log(JSON.stringify({path,status:result.status,samples:result.samples,owners:result.owners.slice(0,14),hotNodes:result.nodes.slice(0,12).map(n=>({function:n.frame.functionName,url:n.frame.url,source:n.source,ms:n.selfUs/1000}))}));
