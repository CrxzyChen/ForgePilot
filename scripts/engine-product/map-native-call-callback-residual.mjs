/** Bind callback locations to the actual captured bundle and embedded sources. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {hashFile} from '../engine/evidence.ts';
const require=createRequire(import.meta.url),{SourceMapConsumer}=require('source-map-js');
const folder=resolve(process.argv[2]),gatePath=resolve(process.argv[3]),hashes={};
const read=p=>{hashes[p]=hashFile(p);return JSON.parse(readFileSync(p,'utf8'));};
const gate=read(gatePath),a=read(join(folder,'native-call-callback-residual.json'));
assert.equal(gate.status,'PASS');assert.deepEqual(gate.failures,[]);assert.deepEqual(gate.skips,[]);
for(const[p,h]of Object.entries(a.hashes)){assert.equal(hashFile(p),h,p);hashes[p]=h;}
const maps=new Map();
function mapped(frame){
  if(!frame.url?.startsWith('file:'))return {status:'NO_FILE_LOCATION'};
  const p=fileURLToPath(frame.url),mp=p+'.map';
  for(const f of [p,mp]){const h=gate.hashes[f]??gate.artifactHashes[f];assert(h,f);assert.equal(hashFile(f),h);hashes[f]=h;}
  if(!maps.has(mp))maps.set(mp,new SourceMapConsumer(read(mp)));
  const map=maps.get(mp),position=map.originalPositionFor({line:frame.lineNumber,column:frame.columnNumber-1});
  assert(position.source);
  return {status:'MAPPED_CAPTURED_SOURCE',...position,excerpt:map.sourceContentFor(position.source).split('\n').slice(position.line-2,position.line+3)};
}
const scopes={};
for(const name of ['wholeWindow','cacheWait'])scopes[name]=a[name].map(r=>({...r,mapped:mapped(r.frame)}));
const out=join(folder,'native-call-callback-map.json');
writeFileSync(out,JSON.stringify({status:'CAPTURED_CALLBACK_SOURCES_BOUND',qualification:'NOT_RUN',scopes,limitation:a.limitation,
  hashes:{...hashes,[import.meta.filename]:hashFile(import.meta.filename)}},null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({path:out,scopes}));
