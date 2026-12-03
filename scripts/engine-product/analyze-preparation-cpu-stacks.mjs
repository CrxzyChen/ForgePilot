/** Source-map-bound sampled attribution; never sum inclusive ownership weights. */
import assert from 'node:assert/strict';
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve,join,isAbsolute} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {hashFile} from '../engine/evidence.ts';
const require=createRequire(import.meta.url),{SourceMapConsumer}=require('source-map-js');
const read=p=>JSON.parse(readFileSync(p,'utf8'));
export function validate(profile){
  assert(Number.isFinite(profile.startTime)&&Number.isFinite(profile.endTime)&&profile.startTime<profile.endTime);
  assert(Array.isArray(profile.nodes)&&profile.nodes.length>0&&profile.nodes.length<=65536);
  const nodes=new Map(),parents=new Map();
  for(const node of profile.nodes){assert(Number.isSafeInteger(node.id)&&node.id>0&&!nodes.has(node.id));nodes.set(node.id,node);assert(node.callFrame&&typeof node.callFrame.functionName==='string');}
  for(const node of profile.nodes)for(const child of node.children??[]){assert(nodes.has(child)&&!parents.has(child));parents.set(child,node.id);}
  assert.equal(profile.nodes.filter(n=>!parents.has(n.id)).length,1);
  for(const node of profile.nodes){const seen=new Set();for(let id=node.id;id!==undefined;id=parents.get(id)){assert(!seen.has(id));seen.add(id);}}
  assert(profile.samples.length>0&&profile.samples.length<=32768&&profile.samples.length===profile.timeDeltas.length);
  for(let i=0;i<profile.samples.length;i++){assert(nodes.has(profile.samples[i]));assert(Number.isFinite(profile.timeDeltas[i])&&profile.timeDeltas[i]>=0);}
  return{nodes,parents};
}
const path=resolve(process.argv[2]),gatePath=resolve(process.argv[3]),folder=resolve(path,'..'),profile=read(path),gate=read(gatePath),raw=read(join(folder,'result.json')),seal=read(join(folder,'preparation-cpu-result.json'));
assert.equal(gate.status,'PASS');assert.deepEqual(gate.failures,[]);assert.deepEqual(gate.skips,[]);assert.deepEqual(gate.changedInputs,[]);
assert.equal(raw.inputs.length,120);assert.deepEqual(raw.retirement,{checked:13,alive:[]});assert.deepEqual(raw.exit,{code:0,signal:null});assert(!raw.forcedCleanup);
assert(raw.webglContext.preserveDrawingBuffer&&!raw.webglContext.desynchronized);assert.equal(seal.status,'SEALED');
const hashes={[gatePath]:hashFile(gatePath),[import.meta.filename]:hashFile(import.meta.filename),[require.resolve('source-map-js')]:hashFile(require.resolve('source-map-js'))};
const bind=p=>{const h=gate.hashes[p]??gate.artifactHashes[p];assert(h,'UNBOUND:'+p);assert.equal(hashFile(p),h,p);hashes[p]=h;};
for(const name of ['preparation-cpu-profile.json','preparation-cpu-result.json','result.json','browser-task-result.json'])bind(join(folder,name));
const {nodes,parents}=validate(profile),maps=new Map(),rows=new Map();
for(const node of nodes.values()){
  const frame=node.callFrame;let mapped=null;
  const bundle=frame.url?.startsWith('file:')?fileURLToPath(frame.url):frame.url&&isAbsolute(frame.url)?frame.url:null;
  if(bundle&&frame.lineNumber>=0&&frame.columnNumber>=0&&existsSync(bundle+'.map')){
    const mp=resolve(bundle+'.map');if(!maps.has(mp)){bind(mp);maps.set(mp,new SourceMapConsumer(read(mp)));}mapped=maps.get(mp).originalPositionFor({line:frame.lineNumber+1,column:frame.columnNumber});
  }
  rows.set(node.id,{id:node.id,frame,mapped,samples:0,selfUs:0});
}
const groups=new Map();let totalUs=0;
for(let i=0;i<profile.samples.length;i++){
  const row=rows.get(profile.samples[i]),delta=profile.timeDeltas[i];row.samples++;row.selfUs+=delta;totalUs+=delta;
  const chain=[];for(let r=row;r;r=rows.get(parents.get(r.id)))chain.push(r);
  const source=['(idle)','(program)','(garbage collector)'].includes(row.frame.functionName)?row.frame.functionName:chain.find(r=>r.mapped?.source)?.mapped.source??row.frame.url??'(generated/native)';
  const group=groups.get(source)||{source,samples:0,sampledUs:0};group.samples++;group.sampledUs+=delta;groups.set(source,group);
}
assert.equal([...groups.values()].reduce((s,g)=>s+g.samples,0),profile.samples.length);
assert(Math.abs([...groups.values()].reduce((s,g)=>s+g.sampledUs,0)-totalUs)<1e-6);
const negativeControls=[];
for(const[name,change]of [
  ['duplicate-node',p=>p.nodes.push(structuredClone(p.nodes[0]))],
  ['missing-sample-node',p=>p.samples[0]=-1],
  ['missing-child',p=>(p.nodes[0].children??=[]).push(-1)],
  ['self-cycle',p=>(p.nodes[0].children??=[]).push(p.nodes[0].id)],
  ['negative-delta',p=>p.timeDeltas[0]=-1],
  ['delta-count',p=>p.timeDeltas.pop()],
  ['reversed-clock',p=>p.endTime=p.startTime],
  ['sample-bound',p=>{p.samples=Array.from({length:32769},()=>p.nodes[0].id);p.timeDeltas=Array.from({length:32769},()=>1);}]
]){const p=structuredClone(profile);change(p);assert.throws(()=>validate(p));negativeControls.push({name,status:'REJECTED'});}
const ranked=[...rows.values()].filter(r=>r.samples).sort((a,b)=>b.selfUs-a.selfUs);
const result={identity:'n08-preparation-cpu-stacks-analysis/1',status:'VALIDATED_SAMPLED_OWNERSHIP_NOT_EXACT_CPU',qualification:'NOT_RUN',productionChanged:false,profile:path,gate:gatePath,samples:profile.samples.length,recordedMs:(profile.endTime-profile.startTime)/1000,sampledMs:totalUs/1000,owners:[...groups.values()].sort((a,b)=>b.sampledUs-a.sampledUs),nodes:ranked,negativeControls,
  limitations:['First20 includes observer input/PNG work and intervening frames; not solely target preparation.','Sample weights include native builtins, waits, GC and preemption and are not exact CPU self durations.','No uncalibrated profile/browser crossclock join and no subtraction across runs.','Instrumented timing is not ordinary performance qualification or proof of no flicker.'],hashes};
const out=join(folder,'preparation-cpu-analysis.json');writeFileSync(out,JSON.stringify(result,null,2),{flag:'wx'});
console.log(JSON.stringify({path:out,samples:result.samples,sampledMs:result.sampledMs,owners:result.owners.slice(0,12),hot:ranked.slice(0,20).map(r=>({function:r.frame.functionName,mapped:r.mapped,samples:r.samples,sampledMs:r.selfUs/1000})),negativeControls}));
