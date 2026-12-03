/** Join captured backend node identities and source maps; no name-only matching. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {hashFile} from '../engine/evidence.ts';
const require=createRequire(import.meta.url),{SourceMapConsumer}=require('source-map-js');
const folder=resolve(process.argv[2]),gatePath=resolve(process.argv[3]);
const hashes={},read=p=>{hashes[p]=hashFile(p);return JSON.parse(readFileSync(p,'utf8'));};
const gate=read(gatePath);assert.equal(gate.status,'PASS');assert.equal(gate.failures.length,0);assert.equal(gate.skips.length,0);
const tracePath=join(folder,'gpu-service-trace.json'),domPath=join(folder,'browser-dom-snapshot.json');
for(const p of [tracePath,domPath])assert.equal(hashFile(p),gate.artifactHashes[p]);
const trace=read(tracePath),dom=read(domPath),analysis=read(join(folder,'native-message-tasks-analysis.json'));
for(const[p,h]of Object.entries(analysis.hashes))assert.equal(hashFile(p),h,p);
const raw=read(join(folder,'result.json'));assert.deepEqual(raw.retirement,{checked:13,alive:[]});
const [start,end]=analysis.completeWindow;
const first=trace.traceEvents.filter(e=>e.name==='n08-service-start');assert.equal(first.length,1);
const string=i=>i===-1?'':dom.strings[i];
const nodes=new Map();
for(const document of dom.documents){
  const n=document.nodes,frame=string(document.frameId);
  for(let i=0;i<n.backendNodeId.length;i++){
    const key=frame+':'+n.backendNodeId[i];assert(!nodes.has(key));nodes.set(key,{document,index:i});
  }
}
function ancestry(row){
  const n=row.document.nodes,result=[];let i=row.index;
  for(let depth=0;i>=0&&depth<6;depth++,i=n.parentIndex[i]){
    const attrs=n.attributes[i];assert.equal(attrs.length%2,0);const attributes={};
    for(let j=0;j<attrs.length;j+=2)attributes[string(attrs[j])]=string(attrs[j+1]);
    result.push({name:string(n.nodeName[i]),value:string(n.nodeValue[i]),attributes});
  }
  return result;
}
const maps=new Map();
function mapped(frame){
  const p=fileURLToPath(frame.url),mp=p+'.map';
  for(const f of [p,mp]){const h=gate.hashes[f]??gate.artifactHashes[f];assert(h,f);assert.equal(hashFile(f),h);hashes[f]=h;}
  if(!maps.has(mp))maps.set(mp,new SourceMapConsumer(JSON.parse(readFileSync(mp,'utf8'))));
  const map=maps.get(mp),position=map.originalPositionFor({line:frame.lineNumber,column:frame.columnNumber-1});
  assert(position.source);return {...position,excerpt:map.sourceContentFor(position.source).split('\n').slice(position.line-2,position.line+3)};
}
const events=trace.traceEvents.filter(e=>e.name==='LayoutInvalidationTracking'&&e.pid===first[0].pid&&e.tid===first[0].tid&&e.ts>=start&&e.ts<=end);
const rows=events.map(e=>{
  const d=e.args.data,row=nodes.get(d.frame+':'+d.nodeId);
  return {at:e.ts,nodeId:d.nodeId,frame:d.frame,reason:d.reason,ancestry:row?ancestry(row):null,
    stack:(d.stackTrace??[]).map(f=>({captured:f,mapped:mapped(f)}))};
});
assert(rows.length>0);const known=rows.filter(r=>r.ancestry);
const status=known.filter(r=>r.ancestry.some(n=>n.attributes.class==='status-bar'));
const missing=rows.filter(r=>!r.ancestry);
assert.equal(string(-1),'');assert(!nodes.has('wrong-frame:'+rows[0].nodeId));
const result={identity:'n08-browser-layout-owners/1',qualification:'NOT_RUN',status:'EXACT_BACKEND_NODE_AND_STACK_MAPPING',
  windowMs:(end-start)/1000,invalidations:rows.length,statusBarTickInvalidations:status.length,missingNodes:missing.length,
  rows,measurement:{getterExcludingGC:analysis.getterExcludingGC,mainThreadGCUnionMs:analysis.mainThreadGCUnionMs,
    browserPhaseUnionMs:analysis.browserPhaseUnionMs,browserMsPerLayerize:analysis.browserMsPerLayerize,layout:analysis.browserPhases.Layout},
  checks:['raw trace and DOM snapshot match gate hashes','source-map bundles match captured gate','missing string sentinel preserved','foreign frame cannot join same node ID'],
  limitations:['DOM snapshot is taken after trace ends; text content is a later observation, not reconstructed historical text.',
    'Missing/removed nodes remain explicit. A mutation stack identifies the writer, not all downstream layout/paint CPU.',
    'No CPU profiler used; trace/getter instrumentation overhead remains. Not ordinary input or physical display qualification.'],
  hashes:{...hashes,[import.meta.filename]:hashFile(import.meta.filename)}};
const out=join(folder,'browser-layout-owners-analysis.json');writeFileSync(out,JSON.stringify(result,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({path:out,invalidations:rows.length,statusBar:status.length,missing:missing.length,example:status[0],measurement:result.measurement}));
