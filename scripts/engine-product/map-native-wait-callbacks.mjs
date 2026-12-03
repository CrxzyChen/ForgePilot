/** Map measured callback enclosures without calling them native self CPU. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {hashFile} from '../engine/evidence.ts';
const require=createRequire(import.meta.url),{SourceMapConsumer}=require('source-map-js');
const folder=resolve(process.argv[2]),gatePath=resolve(process.argv[3]),hashes={};
const read=p=>{hashes[p]=hashFile(p);return JSON.parse(readFileSync(p,'utf8'));};
const gate=read(gatePath),a=read(join(folder,'native-wait-partition-analysis.json'));
assert.equal(gate.status,'PASS');assert.deepEqual(gate.failures,[]);assert.deepEqual(gate.skips,[]);
for(const[p,h]of Object.entries(a.hashes))assert.equal(hashFile(p),h,p);
const maps=new Map(),groups=new Map();
function mapped(frame){
  if(!frame.url?.startsWith('file:'))return null;
  const p=fileURLToPath(frame.url),mp=p+'.map';
  for(const f of [p,mp]){const h=gate.hashes[f]??gate.artifactHashes[f];assert(h,f);assert.equal(hashFile(f),h);hashes[f]=h;}
  if(!maps.has(mp))maps.set(mp,new SourceMapConsumer(read(mp)));
  const map=maps.get(mp),position=map.originalPositionFor({line:frame.lineNumber,column:frame.columnNumber-1});
  assert(position.source);return {...position,excerpt:map.sourceContentFor(position.source).split('\n').slice(position.line-2,position.line+3)};
}
for(const row of a.cacheWaitUnion.details){
  if(row.category!=='js-callback-scope-not-native-self')continue;
  const event=JSON.parse(row.event),f=event.args.data??{};
  const frame={url:f.url,functionName:f.functionName,lineNumber:f.lineNumber,columnNumber:f.columnNumber},key=JSON.stringify(frame);
  const group=groups.get(key)??{frame,mapped:mapped(frame),exclusiveCacheMs:0};
  group.exclusiveCacheMs+=row.ms;groups.set(key,group);
}
const rows=[...groups.values()].sort((a,b)=>b.exclusiveCacheMs-a.exclusiveCacheMs);
assert(Math.abs(rows.reduce((s,r)=>s+r.exclusiveCacheMs,0)-a.cacheWaitUnion.exclusiveMs['js-callback-scope-not-native-self'])<1e-6);
const out=join(folder,'native-wait-callback-map.json');
writeFileSync(out,JSON.stringify({identity:'n08-native-wait-callback-map/1',qualification:'NOT_RUN',rows,
  limitation:'Mapped callback entry is an enclosing caller, not proof of which nested JS or native function consumed the interval.',
  checks:['captured bundles and source maps match gate','grouped exclusive callback durations conserve original partition'],
  hashes:{...hashes,[import.meta.filename]:hashFile(import.meta.filename)}},null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({path:out,rows}));
