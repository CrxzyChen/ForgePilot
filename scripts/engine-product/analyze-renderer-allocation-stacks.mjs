/** Cumulative allocation estimates, including collected objects; never retained heap. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {resolve,dirname,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {hashFile} from '../engine/evidence.ts';
const require=createRequire(import.meta.url),{SourceMapConsumer}=require('source-map-js');
const folder=resolve(process.argv[2]),gatePath=resolve(process.argv[3]);
const hashes={},read=p=>JSON.parse(readFileSync(p,'utf8'));
function bind(p){hashes[p]=hashFile(p);return read(p);}
const gate=bind(gatePath),raw=bind(resolve(folder,'result.json'));
assert.equal(gate.status,'PASS');assert.equal(gate.cases.length,1);assert.equal(gate.cases[0].status,'PASS');
for(const name of ['failures','skips','changedInputs'])assert.deepEqual(gate[name],[]);
for(const [p,h]of Object.entries({...gate.hashes,...gate.artifactHashes})){assert.equal(hashFile(p),h,p);hashes[p]=h;}
assert.equal(raw.status,'PASS');assert.equal(raw.inputs.length,120);assert.deepEqual(raw.retirement,{checked:13,alive:[]});
const file=resolve(folder,'renderer-allocations.json');assert.equal(gate.artifactHashes[file],hashFile(file));
const data=bind(file),prepared=bind(resolve(folder,'../prepared.json'));
const sampling={samplingInterval:65536,includeObjectsCollectedByMajorGC:true,includeObjectsCollectedByMinorGC:true};
function validate(data){
 assert.deepEqual(data.sampling,sampling);assert.equal(data.forcedGc,false);
 assert.equal(data.sampledInputs,20);
 const times=['startBefore','startAfter','stopBefore','stopAfter'].map(k=>data[k]);
 assert(times.every(Number.isFinite));assert(times[0]<=times[1]&&times[1]<times[2]&&times[2]<=times[3]);
 const ids=new Set();let self=0;const walk=n=>{assert(Number.isSafeInteger(n.id)&&!ids.has(n.id));ids.add(n.id);assert(Number.isFinite(n.selfSize)&&n.selfSize>=0);self+=n.selfSize;assert(Array.isArray(n.children));for(const c of n.children)walk(c);};walk(data.profile.head);
 const ordinals=new Set(),missing=[];let sample=0;
 assert(data.profile.samples.length>0&&data.profile.samples.length<=100000);
 for(const s of data.profile.samples){assert(Number.isSafeInteger(s.ordinal)&&!ordinals.has(s.ordinal));ordinals.add(s.ordinal);assert(Number.isFinite(s.size)&&s.size>0&&Number.isSafeInteger(s.nodeId));sample+=s.size;if(!ids.has(s.nodeId))missing.push(s);}
 return {nodes:ids.size,samples:data.profile.samples.length,estimatedSelfBytes:self,estimatedSampleBytes:sample,samplesWithoutTreeNode:missing,unassignedSampleBytes:missing.reduce((n,s)=>n+s.size,0)};
}
const totals=validate(data),controls=[];
for(const [name,edit]of [
 ['sampling-mode',d=>{d.sampling.includeObjectsCollectedByMinorGC=false;}],
 ['duplicate-ordinal',d=>{d.profile.samples.push({...d.profile.samples[0]});}],
 ['negative-weight',d=>{d.profile.samples[0].size=-1;}],
 ['duplicate-node',d=>{d.profile.head.children.push({...d.profile.head,children:[]});}],
 ['clock-order',d=>{d.stopBefore=d.startBefore;}],
 ['nonfinite-self',d=>{d.profile.head.selfSize=NaN;}],
 ['wrong-input-cohort',d=>{d.sampledInputs=120;}],
]){const d=structuredClone(data);edit(d);assert.throws(()=>validate(d),undefined,name);controls.push(name);}
const missing=structuredClone(data);missing.profile.samples[0].nodeId=2147483647;assert(validate(missing).samplesWithoutTreeNode.length>0);controls.push('missing-node-explicit-not-fabricated');
const maps=new Map(),appRoot=resolve(prepared.app,'dist/electron');
function map(frame){
 if(!frame.url?.startsWith('file:')||frame.lineNumber<0||frame.columnNumber<0)return{frame,source:null};
 const bundle=fileURLToPath(frame.url),path=bundle+'.map';
 if(!bundle.toLowerCase().startsWith((appRoot+sep).toLowerCase())||!existsSync(path))return{frame,source:null};
 for(const p of [bundle,path]){assert.equal(gate.hashes[p]??gate.artifactHashes[p],hashFile(p),p);hashes[p]=hashFile(p);}
 let consumer=maps.get(path);if(!consumer){consumer=new SourceMapConsumer(read(path));maps.set(path,consumer);}
 const at=consumer.originalPositionFor({line:frame.lineNumber+1,column:frame.columnNumber});
 if(!at.source)return{frame,source:null};
 const source=resolve(dirname(path),at.source);assert(existsSync(source),source);
 assert.equal(readFileSync(source,'utf8'),consumer.sourceContentFor(at.source),source);hashes[source]=hashFile(source);
 return{frame,source,line:at.line,column:at.column,name:at.name};
}
const calls=[],direct=new Map(),product=new Map();
function add(m,k,n){m.set(k,(m.get(k)??0)+n);}
function visit(node,parents){
 const at=map(node.callFrame),stack=[...parents,at];
 if(node.selfSize){
  const owner=stack.findLast(row=>row.source?.startsWith(resolve('studio')+sep));
  const key=at.source?at.source+':'+at.line:(node.callFrame.url||'(native/anonymous)')+':'+node.callFrame.functionName;
  add(direct,key,node.selfSize);add(product,owner?owner.source+':'+owner.line:'(no mapped Studio ancestor)',node.selfSize);
  calls.push({id:node.id,estimatedSelfBytes:node.selfSize,at,nearestStudioAncestor:owner??null,parents:parents.slice(-12)});
 }
 for(const c of node.children)visit(c,stack);
}
visit(data.profile.head,[]);
const ranked=m=>[...m].map(([source,estimatedBytes])=>({source,estimatedBytes})).sort((a,b)=>b.estimatedBytes-a.estimatedBytes);
assert.equal([...direct.values()].reduce((a,b)=>a+b,0),totals.estimatedSelfBytes);
assert.equal([...product.values()].reduce((a,b)=>a+b,0),totals.estimatedSelfBytes);
hashes[import.meta.filename]=hashFile(import.meta.filename);
const result={identity:'n08-renderer-allocation-stacks-analysis/1',status:'CUMULATIVE_ALLOCATION_STACKS_VALIDATED',qualification:'NOT_RUN',
 sampling,sampledInputs:20,forcedGc:false,startupBracketMs:data.startAfter-data.startBefore,stableDurationMs:data.stopBefore-data.startAfter,
 ...totals,direct:ranked(direct),nearestStudioAncestor:ranked(product),calls:calls.sort((a,b)=>b.estimatedSelfBytes-a.estimatedSelfBytes),controls,
 retirement:raw.retirement,input:raw.measurement.input,productionChanged:false,
 limitations:['Sampling weights estimate cumulative allocation traffic, including collected objects; not exact bytes, live heap, a leak, or GC CPU attribution.','Direct and nearest ancestor views overlap and cannot be summed. Native locations and absent sample nodes remain explicit.','Full120input uses diagnostic allocation sampling; latency is not ordinary qualification. Existing fixed presenter and RAF-only production code unchanged.'],hashes};
const output=resolve(folder,'renderer-allocation-analysis.json');writeFileSync(output,JSON.stringify(result,null,2),{flag:'wx'});
console.log(JSON.stringify({output,...totals,samplesWithoutTreeNode:totals.samplesWithoutTreeNode.length,stableDurationMs:result.stableDurationMs,direct:result.direct.slice(0,16),nearestStudioAncestor:result.nearestStudioAncestor.slice(0,16),controls}));
