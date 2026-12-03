import assert from 'node:assert/strict';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {TraceMap,originalPositionFor} from '@jridgewell/trace-mapping';
import {hashFile,readJson} from './evidence.ts';
const [rawPath,gatePath,preparedPath]=process.argv.slice(2).map(p=>resolve(p));
const raw=readJson(rawPath),gate=readJson(gatePath),prepared=readJson(preparedPath),delivery=readJson(prepared.prepared),bindings={};
function bind(p,h=hashFile(p)){assert.equal(hashFile(p),h,p);bindings[resolve(p)]=h;}
for(const p of [rawPath,gatePath,preparedPath,prepared.prepared,process.argv[1]])bind(p);
for(const[p,h]of Object.entries({...prepared.bindings,...gate.hashes,...gate.artifactHashes,...delivery.sourceHashes,...delivery.artifactHashes}))bind(p,h);
assert.equal(gate.status,'PASS');assert.deepEqual(gate.failures,[]);assert.deepEqual(gate.skips,[]);assert.deepEqual(gate.changedInputs,[]);
assert.equal(raw.status,'PASS');assert.equal(raw.sourcePreserved,true);assert.deepEqual(raw.exit,{code:0,signal:null});assert.deepEqual(raw.retirement.alive,[]);
assert.equal(raw.draws.status,'COLLECTING');assert.equal(raw.draws.geometry.width,1280);assert.equal(raw.draws.geometry.height,720);assert.equal(raw.draws.geometry.devicePixelRatio,1);
assert.equal(raw.ledger.report.status,'COMPLETE');assert.equal(raw.ledger.report.closed,true);
assert(raw.profileEnd.tick>raw.profileStart.tick);assert.equal(raw.profileEnd.sessionId,raw.profileStart.sessionId);assert.equal(raw.profileEnd.generation,raw.profileStart.generation);
bind(raw.cpu.path,raw.cpu.sha256);const cpu=readJson(raw.cpu.path);assert(cpu.samples.length>0&&cpu.samples.length<=30000);assert.equal(cpu.samples.length,cpu.timeDeltas.length);
const nodes=new Map(cpu.nodes.map(n=>[n.id,n])),self=new Map(),inclusive=new Map(),parents=new Map();
for(const n of cpu.nodes)for(const child of n.children??[]){assert(!parents.has(child));parents.set(child,n.id);}
for(let i=0;i<cpu.samples.length;i++){
 const id=cpu.samples[i],dt=cpu.timeDeltas[i];assert(nodes.has(id));assert(Number.isFinite(dt)&&dt>=0);self.set(id,(self.get(id)??0)+dt);
 const seen=new Set();for(let p=id;p!==undefined;p=parents.get(p)){assert(!seen.has(p));seen.add(p);inclusive.set(p,(inclusive.get(p)??0)+dt);}
}
const maps=new Map();
function location(n){const frame=n.callFrame;let original=null;
 if(frame.url.startsWith('file:')&&frame.lineNumber>=0){const file=fileURLToPath(frame.url),map=file+'.map';assert(delivery.artifactHashes[file],file);bind(file,delivery.artifactHashes[file]);
  if(existsSync(map)){bind(map,delivery.artifactHashes[map]);if(!maps.has(map))maps.set(map,new TraceMap(readJson(map)));original=originalPositionFor(maps.get(map),{line:frame.lineNumber+1,column:frame.columnNumber});}}
 return{function:frame.functionName,url:frame.url,line:frame.lineNumber+1,column:frame.columnNumber,original};}
const ranking=weights=>[...weights].sort((a,b)=>b[1]-a[1]).slice(0,45).map(([id,us])=>({sampledIntervalMs:us/1000,...location(nodes.get(id))}));
const base=resolve('artifacts/engine-functional/r18-current-720p-profile');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'verified-'));
const report={identity:'r18-current-720p-profile-review/1',status:'VERIFIED_SAMPLED_CPU_DIAGNOSTIC',raw:{path:rawPath,sha256:hashFile(rawPath)},gate:{path:gatePath,sha256:hashFile(gatePath)},
 durationMs:(cpu.endTime-cpu.startTime)/1000,samples:cpu.samples.length,tickInterval:{from:raw.profileStart.tick,to:raw.profileEnd.tick},topSelf:ranking(self),topInclusive:ranking(inclusive),
 bindings,qualification:'NOT_RUN',formalAdmission:false,limits:['Sample interval weights are not exact function CPU or wall durations; profiler overhead is unqualified.','Single mixed diagnostic, no performance repetition/matrix or actual GPU/presentation/input claim.','Selected draw observer remains geometry-bound; partial draw collection is explicitly not the4200draw functional gate.']};
writeFileSync(join(out,'record.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({record:join(out,'record.json'),durationMs:report.durationMs,samples:report.samples,topSelf:report.topSelf.slice(0,15)},null,2));
