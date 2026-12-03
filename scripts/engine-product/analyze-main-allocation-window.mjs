/** Cumulative allocation estimates; not retained heap or exact GC causality. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {resolve,join,dirname,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {hashFile} from '../engine/evidence.ts';
const require=createRequire(import.meta.url),{SourceMapConsumer}=require('source-map-js');
const folder=resolve(process.argv[2]),gatePath=resolve(process.argv[3]),hashes={};
const read=p=>JSON.parse(readFileSync(p,'utf8'));
function bind(p,h){const digest=hashFile(p);if(h)assert.equal(digest,h,p);hashes[p]=digest;return read(p);}
const gate=bind(gatePath),raw=bind(join(folder,'result.json'));
assert.equal(gate.status,'PASS');assert.equal(gate.cases.length,1);
for(const k of ['failures','skips','changedInputs'])assert.deepEqual(gate[k],[]);
assert.equal(raw.status,'PASS');assert.equal(raw.progress.frames,4200);
assert.equal(raw.negativeControls.length,12);assert.deepEqual(raw.retirement,{checked:13,alive:[]});
const path=join(folder,'main-allocations.json'),data=bind(path,gate.artifactHashes[path]);
const prepared=bind(join(dirname(folder),'prepared.json'));
const sampling={samplingInterval:65536,includeObjectsCollectedByMajorGC:true,includeObjectsCollectedByMinorGC:true};
function validate(d){
 assert.deepEqual(d.sampling,sampling);assert.equal(d.forcedGc,false);
 assert(d.start.frames>=600&&d.end.frames-d.start.frames>=128&&d.end.frames<=4200);
 const times=[d.start.before,d.start.after,d.end.before,d.end.after];
 assert(times.every(Number.isFinite)&&times[0]<=times[1]&&times[1]<times[2]&&times[2]<=times[3]);
 const ids=new Set();let self=0;
 const walk=n=>{assert(Number.isSafeInteger(n.id)&&!ids.has(n.id));ids.add(n.id);
  assert(Number.isFinite(n.selfSize)&&n.selfSize>=0);self+=n.selfSize;for(const c of n.children)walk(c);};walk(d.profile.head);
 assert(d.profile.samples.length>0&&d.profile.samples.length<=100000);
 let sample=0;const ordinals=new Set(),missing=[];
 for(const s of d.profile.samples){assert(Number.isSafeInteger(s.ordinal)&&!ordinals.has(s.ordinal));ordinals.add(s.ordinal);
  assert(Number.isFinite(s.size)&&s.size>0&&Number.isSafeInteger(s.nodeId));sample+=s.size;if(!ids.has(s.nodeId))missing.push(s);}
 return{nodes:ids.size,samples:d.profile.samples.length,estimatedSelfBytes:self,estimatedSampleBytes:sample,
  missingSamples:missing,unassignedSampleBytes:missing.reduce((n,s)=>n+s.size,0)};
}
const totals=validate(data),controls=[];
for(const[name,edit]of [
 ['sampling-mode',d=>{d.sampling.includeObjectsCollectedByMinorGC=false;}],
 ['duplicate-ordinal',d=>{d.profile.samples.push({...d.profile.samples[0]});}],
 ['negative-weight',d=>{d.profile.samples[0].size=-1;}],
 ['duplicate-node',d=>{d.profile.head.children.push({...d.profile.head,children:[]});}],
 ['clock-order',d=>{d.end.before=d.start.before;}],
 ['nonfinite-self',d=>{d.profile.head.selfSize=NaN;}],
 ['short-cohort',d=>{d.end.frames=d.start.frames+127;}],
]){const bad=structuredClone(data);edit(bad);assert.throws(()=>validate(bad),undefined,name);controls.push(name);}
const absent=structuredClone(data);absent.profile.samples[0].nodeId=2147483647;
assert(validate(absent).missingSamples.length>0);controls.push('missing-node-explicit');
const maps=new Map(),calls=[],bySource=new Map(),appRoot=resolve(prepared.app,'dist/electron');
function mapped(frame){
 if(!frame.url.startsWith('file:')||frame.lineNumber<0||frame.columnNumber<0)return{frame};
 const bundle=fileURLToPath(frame.url),path=bundle+'.map';
 if(!bundle.toLowerCase().startsWith((appRoot+sep).toLowerCase())||!existsSync(path))return{frame};
 for(const p of [bundle,path]){const h=gate.hashes[p]??gate.artifactHashes[p];assert(h,p);assert.equal(hashFile(p),h,p);hashes[p]=h;}
 let consumer=maps.get(path);if(!consumer){consumer=new SourceMapConsumer(read(path));maps.set(path,consumer);}
 const at=consumer.originalPositionFor({line:frame.lineNumber+1,column:frame.columnNumber});
 if(!at.source)return{frame};
 const source=resolve(dirname(path),at.source),content=consumer.sourceContentFor(at.source);
 const currentSourceMatchesMap=existsSync(source)&&readFileSync(source,'utf8')===content;
 if(existsSync(source)){const h=prepared.sourceHashes[source];if(h){assert.equal(hashFile(source),h,source);hashes[source]=h;}}
 return{frame,source,line:at.line,column:at.column,name:at.name,currentSourceMatchesMap,
  capturedSourceLine:content.split(/\r?\n/)[at.line-1]};
}
function visit(node,parents){
 const at=mapped(node.callFrame),stack=[...parents,at];
 if(node.selfSize){
  const owner=stack.findLast(r=>r.source?.startsWith(resolve('studio')+sep));
  const key=owner?owner.source+':'+owner.line:'(unmapped)';
  bySource.set(key,(bySource.get(key)??0)+node.selfSize);
  calls.push({id:node.id,estimatedSelfBytes:node.selfSize,at,nearestStudioAncestor:owner,parents:parents.slice(-10)});
 }
 for(const child of node.children)visit(child,stack);
}
visit(data.profile.head,[]);
assert.equal([...bySource.values()].reduce((a,b)=>a+b,0),totals.estimatedSelfBytes);
const owners=[...bySource].map(([source,estimatedBytes])=>({source,estimatedBytes})).sort((a,b)=>b.estimatedBytes-a.estimatedBytes);
hashes[import.meta.filename]=hashFile(import.meta.filename);hashes[require.resolve('source-map-js')]=hashFile(require.resolve('source-map-js'));
const result={identity:'n08-main-allocation-analysis/1',status:'CUMULATIVE_STACKS_NOT_QUALIFIED',qualification:'NOT_RUN',
 sampling,...totals,controls,callbacks:data.end.frames-data.start.frames,
 start:data.start,end:data.end,stableDurationMs:data.end.before-data.start.after,
 startupBracketMs:data.start.after-data.start.before,owners,calls:calls.sort((a,b)=>b.estimatedSelfBytes-a.estimatedSelfBytes),
 productionChanged:false,hashes,
 limitations:['Sampled cumulative traffic includes collected objects; not retained heap or exact allocation bytes.',
 'No forcedGC; neither allocation sites nor CPU samples prove which allocation caused a specific GC pause.',
 'Mapped source is the captured bundle source. Instrumented source differences are explicitly marked.',
 'This cohort has no browser/CPU trace and must not be paired per-frame with a different window.']};
const output=join(folder,'main-allocation-analysis.json');writeFileSync(output,JSON.stringify(result,null,2),{flag:'wx'});
console.log(JSON.stringify({output,...totals,missingSamples:totals.missingSamples.length,callbacks:result.callbacks,
 stableDurationMs:result.stableDurationMs,owners:owners.slice(0,15),controls}));
