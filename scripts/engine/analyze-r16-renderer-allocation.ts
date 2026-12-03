import assert from 'node:assert/strict';
import { readFileSync, existsSync, writeFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { hashFile } from './evidence.ts';
const require = createRequire(import.meta.url);
const { SourceMapConsumer } = require('source-map-js');
const receiptPath = process.argv[2]!;
const receipt = JSON.parse(readFileSync(receiptPath, 'utf8'));
assert.equal(receipt.status, 'PASS');assert.deepEqual(receipt.changedInputs, []);
const root = receipt.cases[0].details.output as string;
const historicalSource=(p:string)=>p.replaceAll('\\','/').endsWith('studio/electron/renderer/native-audio-output-v2.ts')?resolve(root,'audio-output-before-live-loop-reuse.ts'):p;
for (const [p,h] of Object.entries({...receipt.hashes,...receipt.artifactHashes})) assert.equal(hashFile(historicalSource(p)),h,p);
const inputs = new Set([process.argv[1]!,receiptPath,'package-lock.json',require.resolve('source-map-js')]);
const mappingRoot=dirname(require.resolve('source-map-js'));
for(const p of readdirSync(mappingRoot,{recursive:true,withFileTypes:true}))if(p.isFile())inputs.add(resolve(p.parentPath,p.name));
const read = (name: string) => {const p=resolve(root,name+'.json');inputs.add(p);return JSON.parse(readFileSync(p,'utf8'));};
const start=read('allocation-start');
assert.deepEqual(start.sampling,{samplingInterval:65536,stackDepth:32,includeObjectsCollectedByMajorGC:true,includeObjectsCollectedByMinorGC:true});
const cycles=read('cycles');assert.equal(cycles.length,6);
type Frame = {url:string;functionName:string;lineNumber:number;columnNumber:number;scriptId:string};
type Node = {id:number;selfSize:number;callFrame:Frame;children:Node[]};
type Sample = {size:number;nodeId:number;ordinal:number};
const maps = new Map<string, InstanceType<typeof SourceMapConsumer>>();
function location(frame: Frame) {
  const original={url:frame.url,line:frame.lineNumber+1,column:frame.columnNumber,function:frame.functionName};
  if (!frame.url || frame.lineNumber<0 || frame.columnNumber<0) return {generated:original,source:null};
  const bundle=frame.url.startsWith('file:')?fileURLToPath(frame.url):frame.url;
  if (!bundle.toLowerCase().startsWith(resolve(root,'app/dist/electron').toLowerCase())) return {generated:original,source:null};
  const path=bundle+'.map';if(!existsSync(path))return {generated:original,source:null};
  inputs.add(bundle);inputs.add(path);
  let consumer=maps.get(path);
  if(!consumer){consumer=new SourceMapConsumer(JSON.parse(readFileSync(path,'utf8')));maps.set(path,consumer);}
  const mapped=consumer.originalPositionFor({line:frame.lineNumber+1,column:frame.columnNumber});
  const source=mapped.source?resolve(dirname(path),mapped.source):null;
  if(source&&existsSync(historicalSource(source))){
    const actual=historicalSource(source);inputs.add(actual);
    assert.equal(readFileSync(actual,'utf8'),consumer.sourceContentFor(mapped.source),'Mapped source differs from bound source: '+source);
  }
  return {generated:original,source:source?{path:source,line:mapped.line,column:mapped.column,name:mapped.name}:null};
}
const summaries=[];
let priorOrdinal=0;
for(let cycle=0;cycle<6;cycle++){
  const capture=read('renderer-allocations-'+cycle);
  assert.equal(capture.cycle,cycle);assert(capture.completed>=capture.started&&capture.started>=start.samplingStarted);
  const profile=capture.reply.profile as {head:Node;samples:Sample[]};
  const nodes=new Map<number,Node>(),rows:Array<{id:number;estimatedSelfBytes:number;location:ReturnType<typeof location>;parents:Array<ReturnType<typeof location>>}>=[],bySource=new Map<string,number>();
  let selfBytes=0;
  function visit(node:Node,parents:Frame[]){
    assert(!nodes.has(node.id));nodes.set(node.id,node);assert(node.selfSize>=0);selfBytes+=node.selfSize;
    if(node.selfSize){
      const at=location(node.callFrame),source=at.source?.path??(node.callFrame.url||'(anonymous/native/evaluated)');
      bySource.set(source,(bySource.get(source)??0)+node.selfSize);
      rows.push({id:node.id,estimatedSelfBytes:node.selfSize,location:at,parents:parents.slice(-6).map(location)});
    }
    for(const child of node.children)visit(child,[...parents,node.callFrame]);
  }
  visit(profile.head,[]);
  const seen=new Set<number>();let sampleBytes=0,newSampleBytes=0;
  for(const sample of profile.samples){assert(nodes.has(sample.nodeId));assert(!seen.has(sample.ordinal));seen.add(sample.ordinal);assert(sample.size>0);sampleBytes+=sample.size;if(sample.ordinal>priorOrdinal)newSampleBytes+=sample.size;}
  assert(profile.samples.length>0);priorOrdinal=Math.max(...seen);
  rows.sort((a,b)=>b.estimatedSelfBytes-a.estimatedSelfBytes);
  summaries.push({cycle,treeNodes:nodes.size,samples:profile.samples.length,estimatedSelfBytes:selfBytes,estimatedSampleBytes:sampleBytes,newEstimatedSampleBytes:newSampleBytes,
    bySource:[...bySource].map(([source,estimatedBytes])=>({source,estimatedBytes})).sort((a,b)=>b.estimatedBytes-a.estimatedBytes),topCallsites:rows.slice(0,40)});
}
const stop=read('allocation-stop');assert(stop.profile.head&&stop.profile.samples.length>0);
const result={identity:'r16-renderer-allocation-analysis/1',status:'ANALYZED',qualification:'NOT_RUN',
  scope:'Sampling estimates cumulative allocations including collected objects, not retained bytes/RSS. Tree selfSize and sample weights are separate estimates. Anonymous/native/evaluated frames stay explicit. Source-map positions come from exact bound generated bundles.',
  historicalAudioSource:resolve(root,'audio-output-before-live-loop-reuse.ts'),
  summaries,hashes:Object.fromEntries([...inputs].map(p=>[p,hashFile(p)]))};
const output=resolve(root,'renderer-allocation-analysis.json');writeFileSync(output,JSON.stringify(result,null,2));
console.log(JSON.stringify({output,status:result.status,cycles:summaries.map(s=>({cycle:s.cycle,estimatedMiB:s.estimatedSelfBytes/1048576,newEstimatedMiB:s.newEstimatedSampleBytes/1048576})),topSources:summaries.at(-1)!.bySource.slice(0,12),topCallsites:summaries.at(-1)!.topCallsites.slice(0,5)}));
