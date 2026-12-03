import assert from 'node:assert/strict';
import {readFileSync,existsSync,writeFileSync} from 'node:fs';
import {dirname,resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {TraceMap,originalPositionFor} from '@jridgewell/trace-mapping';
import {hashFile,readJson} from './evidence.ts';
const matrixPath=resolve(process.argv[2]),matrix=readJson(matrixPath),row=readJson(matrix.cells[0].result);
const failedClose=matrix.status==='FAIL';
if(failedClose){assert.equal(row.status,'FAIL');assert.match(row.cleanupError,/CDP timeout Runtime.evaluate/u);assert.equal(row.projectClose.ok,true);assert.equal(row.applicationExit.code,0);assert.equal(row.forcedCleanup,false);assert.equal(row.actions.length,56);assert(row.actions.every(a=>a.status==='PASS'));assert.equal(row.retainedHistoryUnchanged,true);}
else{assert.equal(matrix.status,'COLLECTED_HISTORY_REFRESH_REQUIRES_REVIEW');assert.equal(row.status,'PASS');}
const maps=new Map(),bindings={};
const origin=frame=>{
 let path=frame.url;if(!path.startsWith('file:'))return{source:path||'native',name:frame.functionName||'(anonymous)',line:frame.lineNumber,column:frame.columnNumber};
 path=fileURLToPath(path);
 if(!maps.has(path)){const mapPath=path+'.map';if(existsSync(mapPath)){maps.set(path,new TraceMap(readFileSync(mapPath,'utf8')));bindings[path]=hashFile(path);bindings[mapPath]=hashFile(mapPath);}else maps.set(path,null);}
 const map=maps.get(path),pos=map&&frame.lineNumber>=0?originalPositionFor(map,{line:frame.lineNumber+1,column:frame.columnNumber}):null;
 return{source:pos?.source??path,name:pos?.name??frame.functionName??'(anonymous)',line:pos?.line??frame.lineNumber,column:pos?.column??frame.columnNumber};
};
const groups={},details=[];
for(const action of row.actions.filter(a=>a.cpu)){
 assert.equal(hashFile(action.cpu.path),action.cpu.sha256);const p=readJson(action.cpu.path),nodes=new Map(p.nodes.map(n=>[n.id,{...n,original:origin(n.callFrame)}])),parents=new Map();
 for(const n of p.nodes)for(const child of n.children??[])parents.set(child,n.id);
 assert.equal(p.samples.length,p.timeDeltas.length);const leaf=new Map(),inclusive=new Map();
 for(let i=0;i<p.samples.length;i++){const id=p.samples[i],ms=p.timeDeltas[i]/1000,n=nodes.get(id);assert(n);const key=JSON.stringify(n.original);leaf.set(key,(leaf.get(key)??0)+ms);let current=id;const seen=new Set();while(current!==undefined){const node=nodes.get(current),file=node.original.source;if(!seen.has(file)){inclusive.set(file,(inclusive.get(file)??0)+ms);seen.add(file);}current=parents.get(current);}}
 const top=[...leaf].sort((a,b)=>b[1]-a[1]).slice(0,25).map(([key,ms])=>({...JSON.parse(key),ms})),files=[...inclusive].sort((a,b)=>b[1]-a[1]).map(([source,ms])=>({source,ms}));
 details.push({kind:action.spec.kind,slot:action.slot,cpu:action.cpu,rendererMs:action.timing.secondAnimationFrameMs-action.timing.startedMs,sampledMs:p.timeDeltas.reduce((a,b)=>a+b,0)/1000,top,files});
 const g=groups[action.spec.kind]??={leaves:new Map(),files:new Map(),count:0};g.count++;for(const[k,v]of leaf)g.leaves.set(k,(g.leaves.get(k)??0)+v);for(const[k,v]of inclusive)g.files.set(k,(g.files.get(k)??0)+v);
}
const result={status:failedClose?'SCOPED_RENDERER_CPU_ATTRIBUTION_WITH_DRIVER_CLOSE_FAILURE':'SCOPED_RENDERER_CPU_ATTRIBUTION',driverStatus:matrix.status,driverFailure:row.cleanupError??null,matrix:{path:matrixPath,sha256:hashFile(matrixPath)},analyzer:{path:resolve(process.argv[1]),sha256:hashFile(process.argv[1])},bindings,groups:Object.fromEntries(Object.entries(groups).map(([k,g])=>[k,{count:g.count,leaves:[...g.leaves].sort((a,b)=>b[1]-a[1]).slice(0,30).map(([key,ms])=>({...JSON.parse(key),ms})),files:[...g.files].sort((a,b)=>b[1]-a[1]).slice(0,15).map(([source,ms])=>({source,ms}))}])),details,limits:'Sampled renderer CPU, including idle/native/GC. Inclusive file totals overlap. No physical input/compositor timing or cross-clock IPC attribution.',qualification:'NOT_RUN',formalAdmission:false};
const out=join(dirname(matrixPath),'cpu-analysis.json');writeFileSync(out,JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify({path:out,groups:result.groups}));

