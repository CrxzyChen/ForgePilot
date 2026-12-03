import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {hashFile} from '../engine/evidence.ts';
const require=createRequire(import.meta.url),{SourceMapConsumer}=require('source-map-js');
const read=p=>JSON.parse(readFileSync(p,'utf8'));
const input=resolve('artifacts/engine-product/N08/input-capture-page-prepared-qSwyRk/capture-4UmMRe/gpu-service-trace.json');
const gatePath=resolve('artifacts/engine-functional/N08/native-message-tasks/run-GOYwpe/result.json'),gate=read(gatePath);
assert.equal(gate.status,'PASS');assert.equal(hashFile(input),gate.artifactHashes[input]);
const trace=read(input),maps=new Map(),groups=new Map(),hashes={[input]:hashFile(input),[gatePath]:hashFile(gatePath),[import.meta.filename]:hashFile(import.meta.filename)};
function mapped(frame){
 const path=fileURLToPath(frame.url),p=path+'.map';
 for(const f of [path,p]){const h=gate.artifactHashes[f]??gate.hashes[f];assert(h);assert.equal(hashFile(f),h);hashes[f]=h;}
 if(!maps.has(p))maps.set(p,new SourceMapConsumer(read(p)));
 const map=maps.get(p),result=map.originalPositionFor({line:frame.lineNumber,column:frame.columnNumber-1});
 const text=result.source?map.sourceContentFor(result.source,true):null;
 return{...result,excerpt:text?.split('\n').slice(Math.max(0,result.line-2),result.line+2)};
}
for(const e of trace.traceEvents){
 if(!e.name.includes('InvalidationTracking'))continue;
 const d=e.args?.data;if(!d)continue;
 for(const frame of d.stackTrace??[]){
  if(!frame.url?.startsWith('file:'))continue;
  const original=mapped(frame),key=JSON.stringify([e.name,d.nodeName,d.reason,original.source,original.line]);
  const row=groups.get(key)??{event:e.name,node:d.nodeName,reason:d.reason,original,count:0};row.count++;groups.set(key,row);
 }
}
const rows=[...groups.values()].sort((a,b)=>b.count-a.count);
const output=resolve('artifacts/engine-product/N08/input-capture-page-prepared-qSwyRk/capture-4UmMRe/native-invalidation-call-sites.json');
writeFileSync(output,JSON.stringify({identity:'n08-native-invalidation-call-sites/1',rows,hashes},null,2),{flag:'wx'});console.log(JSON.stringify({output,rows}));
