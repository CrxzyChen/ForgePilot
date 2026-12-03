/** Source-bound writer and forced-layout call mapping; preserve unknowns. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {hashFile} from '../engine/evidence.ts';
const require=createRequire(import.meta.url),{SourceMapConsumer}=require('source-map-js');
const folder=resolve(process.argv[2]),gatePath=resolve(process.argv[3]),hashes={};
const read=p=>{hashes[p]=hashFile(p);return JSON.parse(readFileSync(p,'utf8'));};
const gate=read(gatePath),input=join(folder,'layout-invalidation-scopes-analysis.json'),analysis=read(input);
assert.equal(gate.status,'PASS');assert.equal(analysis.status,'LAYOUT_INVALIDATION_AND_WAIT_ASSOCIATIONS_MEASURED');
for(const[p,h]of Object.entries(analysis.hashes))assert.equal(hashFile(p),h,p);
const maps=new Map(),mapped=new Map();
function map(frame){
 if(!frame?.url?.startsWith('file:'))return null;
 const key=JSON.stringify([frame.url,frame.lineNumber,frame.columnNumber]);
 if(mapped.has(key))return mapped.get(key);
 const bundle=fileURLToPath(frame.url),path=bundle+'.map';
 for(const p of [bundle,path]){const h=gate.hashes[p]??gate.artifactHashes[p];assert(h,p);assert.equal(hashFile(p),h,p);hashes[p]=h;}
 if(!maps.has(path))maps.set(path,new SourceMapConsumer(JSON.parse(readFileSync(path,'utf8'))));
 const consumer=maps.get(path),position=consumer.originalPositionFor({line:frame.lineNumber,column:frame.columnNumber-1});
 assert(position.source&&position.line>0,'source position missing');
 const content=consumer.sourceContentFor(position.source);
 const result={captured:frame,...position,excerpt:content.split('\n').slice(Math.max(0,position.line-2),position.line+3)};
 mapped.set(key,result);return result;
}
const status=r=>r.ancestry?.some(n=>n.attributes.class?.split(/\s+/).includes('status-bar'))??false;
const invalidations=analysis.invalidations.map(r=>({...r,mappedStack:r.stack.map(map)}));
const layouts=analysis.layouts.map(r=>({...r,mappedCaller:map(r.caller),
 onlyStatusBar:r.invalidations.length>0&&r.invalidations.every(i=>status(invalidations[i]))}));
const exclusiveStatus=layouts.filter(r=>r.onlyStatusBar),other=layouts.filter(r=>!r.onlyStatusBar);
const sum=(xs,k)=>xs.reduce((s,r)=>s+r[k],0);
assert.equal(exclusiveStatus.length+other.length,layouts.length);
const groups=new Map();
for(const r of invalidations){
 const key=JSON.stringify([r.frame,r.nodeId,r.reason]);
 const row=groups.get(key)??{frame:r.frame,nodeId:r.nodeId,reason:r.reason,events:0,statusBar:status(r),ancestry:r.ancestry,mappedStack:r.mappedStack};
 row.events++;groups.set(key,row);
}
const result={identity:'n08-layout-writer-source-map/1',status:'EXACT_BACKEND_NODE_AND_WRITER_MAPPING',productionChanged:false,qualification:'NOT_RUN',
 windowMs:analysis.windowMs,invalidations:invalidations.length,statusBarInvalidations:invalidations.filter(status).length,missingNodes:analysis.missingNodes,
 layoutAssociations:{total:layouts.length,onlyStatusBar:exclusiveStatus.length,onlyStatusBarWallMs:sum(exclusiveStatus,'wallMs'),onlyStatusBarCacheWaitOverlapMs:sum(exclusiveStatus,'cacheWaitOverlapMs'),
  other:other.length,otherWallMs:sum(other,'wallMs'),otherCacheWaitOverlapMs:sum(other,'cacheWaitOverlapMs'),forcedCallers:layouts.filter(r=>r.caller).length},
 groups:[...groups.values()],layouts,
 sourcePositions:[...mapped.values()],checks:['exact gate-bound bundle/map digests','captured one-based line/column source mapping','node+frame joins retained','onlyStatusBar requires every preceding invalidation in same frame'],
 limitations:[...analysis.limitations,'Layout association is not counterfactual work saved by skipping status text updates. PrePaint/Paint may still be required by the game canvas.',
  'This diagnostic starts before the steady-state input exercise; it cannot establish where a slow ordinary input spent its time.'],
 hashes:{...hashes,[import.meta.filename]:hashFile(import.meta.filename)}};
const out=join(folder,'layout-writer-source-map.json');writeFileSync(out,JSON.stringify(result,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({path:out,invalidations:result.invalidations,statusBar:result.statusBarInvalidations,missing:result.missingNodes,layoutAssociations:result.layoutAssociations,sourcePositions:result.sourcePositions}));
