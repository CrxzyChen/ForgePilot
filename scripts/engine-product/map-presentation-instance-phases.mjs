/** Resolve browser callback entries against their captured immutable bundle. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {hashFile} from '../engine/evidence.ts';
const require=createRequire(import.meta.url),{SourceMapConsumer}=require('source-map-js');
const folder=resolve(process.argv[2]),gatePath=resolve(process.argv[3]),hashes={};
const read=p=>{hashes[p]=hashFile(p);return JSON.parse(readFileSync(p,'utf8'));};
const gate=read(gatePath),analysis=read(join(folder,'instance-browser-phases.json'));
assert.equal(gate.status,'PASS');assert.deepEqual(gate.failures,[]);assert.deepEqual(gate.skips,[]);assert.deepEqual(gate.changedInputs,[]);
for(const[p,h]of Object.entries(analysis.hashes))assert.equal(hashFile(p),h,p);
const maps=new Map();
const rows=Object.entries(analysis.phases).flatMap(([phase,entry])=>entry.functions.map(row=>({...row,phase}))).map(row=>{
 if(!row.url.startsWith('file:'))return{...row,mapped:null};
 const path=fileURLToPath(row.url),mapPath=path+'.map';
 for(const p of [path,mapPath]){const expected=gate.hashes[p]??gate.artifactHashes[p];assert(expected,p);assert.equal(hashFile(p),expected,p);hashes[p]=expected;}
 if(!maps.has(mapPath))maps.set(mapPath,new SourceMapConsumer(read(mapPath)));
 const map=maps.get(mapPath),position=map.originalPositionFor({line:row.line,column:row.column-1});
 assert(position.source);
 return{...row,mapped:{...position,excerpt:map.sourceContentFor(position.source).split('\n').slice(position.line-2,position.line+3)}};
});
const output=join(folder,'presentation-instance-callback-map.json');
writeFileSync(output,JSON.stringify({identity:'n08-presentation-instance-callback-map/1',qualification:'NOT_RUN',rows,
 limitation:'Entries are enclosing callback locations, not nested self CPU. Intersections from different function keys can overlap. Source maps belong to the captured instrumented build.',
 hashes:{...hashes,[import.meta.filename]:hashFile(import.meta.filename)}},null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({output,rows:rows.slice(0,6)}));
