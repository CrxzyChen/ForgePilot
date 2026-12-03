import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {existsSync,readFileSync,statSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {TraceMap,originalPositionFor} from '@jridgewell/trace-mapping';
import {hashFile,readJson} from './evidence.ts';

const [preparedPath,observationsPath,gatePath]=process.argv.slice(2).map(p=>resolve(p));
assert(preparedPath&&observationsPath&&gatePath);
const prepared=readJson(preparedPath),observations=readJson(observationsPath),gate=readJson(gatePath);
const normalizedBindings=new Map(Object.entries(prepared.bindings).map(([p,h])=>[resolve(p),h]));
const parentReviewPath=join(dirname(preparedPath),'review.json');
if(!existsSync(parentReviewPath))execFileSync('python',['-X','utf8','scripts/engine/verify-r18-studio-phases.py',preparedPath,observationsPath,gatePath],{windowsHide:true,stdio:'pipe'});
const review=readJson(parentReviewPath);
for(const[p,h]of Object.entries({...prepared.bindings,...review.bindings}))assert.equal(hashFile(p),h,p);
assert.equal(review.status,'VERIFIED_DIAGNOSTIC_ONLY');
assert.equal(gate.status,'PASS');assert.deepEqual(gate.failures,[]);assert.deepEqual(gate.skips,[]);
for(const[p,h]of Object.entries(gate.artifactHashes))assert.equal(hashFile(p),h,p);
assert.equal(observations.rows.length,1);const execution=observations.rows[0];
assert.equal(execution.status,'PASS');assert.equal(execution.events.length,5);assert(execution.events.every(e=>e.status==='PASS'));
assert.deepEqual(execution.allObservedRetirement.alive,[]);assert(execution.allObservedRetirement.checked>0);
assert.deepEqual(execution.applicationExit,{code:0,signal:null});assert(execution.sourcePreserved);
for(const ref of[execution.rendererPhases,execution.rendererCpu]){assert(ref);assert.equal(hashFile(ref.path),ref.sha256);assert.equal(gate.artifactHashes[ref.path],ref.sha256);}
const rows=readJson(execution.rendererPhases.path),main=readJson(prepared.phaseOutput);
assert.equal(rows.overflow,0);assert(rows.ui.length>=100&&rows.ui.length<=4096);assert(rows.runtime.length>=100&&rows.runtime.length<=4096);
function describe(values){assert(values.length);const sorted=values.toSorted((a,b)=>a-b),n=sorted.length;assert(sorted.every(v=>Number.isFinite(v)&&v>=0));return{samples:n,p50Ms:n%2?sorted[(n-1)/2]:(sorted[n/2-1]+sorted[n/2])/2,p95Ms:sorted[Math.ceil(.95*n)-1],maximumMs:sorted.at(-1),totalMs:sorted.reduce((a,b)=>a+b,0)};}
const host=new Map(main.uiPublications.map(r=>[r.token+':'+r.sequence,r]));assert.equal(host.size,main.uiPublications.length);
const ui=rows.ui.filter(r=>!r.reset);assert(ui.length>=100);const seen=new Set();
for(const row of rows.ui){assert(row.start<=row.received&&row.received<=row.end);const key=row.token+':'+row.sequence;assert(!seen.has(key));seen.add(key);const p=host.get(key);assert(p,key);assert.equal(p.updates,row.updates);assert.equal(p.reset,row.reset);}
for(const row of rows.runtime)assert(row.start<=row.applied&&row.applied<=row.end);
const bindings=Object.fromEntries([process.argv[1],preparedPath,observationsPath,gatePath,parentReviewPath,execution.rendererPhases.path,execution.rendererCpu.path,join(dirname(preparedPath),'renderer-edits.json')].map(p=>[resolve(p),hashFile(p)]));
const cpu=readJson(execution.rendererCpu.path);assert(statSync(execution.rendererCpu.path).size<=64*1024*1024);assert(cpu.samples.length>=1000&&cpu.samples.length<=100000);assert.equal(cpu.samples.length,cpu.timeDeltas.length);assert(cpu.endTime>cpu.startTime);assert(cpu.endTime-cpu.startTime>=30000000);
const nodes=new Map(cpu.nodes.map(n=>[n.id,n])),maps=new Map(),self=new Map();
for(let i=0;i<cpu.samples.length;i++){const id=cpu.samples[i];assert(nodes.has(id));assert(Number.isFinite(cpu.timeDeltas[i])&&cpu.timeDeltas[i]>=0);self.set(id,(self.get(id)??0)+cpu.timeDeltas[i]/1000);}
function location(frame){let original=null;if(frame.url.startsWith('file:')&&frame.lineNumber>=0){const path=fileURLToPath(frame.url),map=path+'.map';if(existsSync(map)){assert.equal(normalizedBindings.get(resolve(map)),hashFile(map));if(!maps.has(map))maps.set(map,new TraceMap(JSON.parse(readFileSync(map,'utf8'))));original=originalPositionFor(maps.get(map),{line:frame.lineNumber+1,column:frame.columnNumber});}}return{function:frame.functionName,url:frame.url,line:frame.lineNumber+1,column:frame.columnNumber,original};}
const top=[...self].toSorted((a,b)=>b[1]-a[1]).slice(0,35).map(([id,ms])=>({selfSampleMs:ms,...location(nodes.get(id).callFrame)}));
const result={identity:'r18-renderer-phase-review/1',status:'VERIFIED_DIAGNOSTIC_ONLY',qualification:'NOT_RUN',formalAdmission:false,bindings,ui:{rows:rows.ui.length,nonReset:ui.length,admission:describe(ui.map(r=>r.received-r.start)),surface:describe(ui.map(r=>r.end-r.received)),synchronousTotal:describe(ui.map(r=>r.end-r.start)),matchedHostDelivery:describe(ui.map(r=>{const p=host.get(r.token+':'+r.sequence);return p.acknowledged-p.delivery;}))},runtime:{rows:rows.runtime.length,admissionAndOwnership:describe(rows.runtime.map(r=>r.applied-r.start)),publish:describe(rows.runtime.map(r=>r.end-r.applied)),total:describe(rows.runtime.map(r=>r.end-r.start))},cpu:{durationMs:(cpu.endTime-cpu.startTime)/1000,samples:cpu.samples.length,topSelf:top},retiredOwners:execution.allObservedRetirement.checked,recoveries:5,sourcePreserved:true,limits:['Uncalibrated duration probes and sampled CPU profiler; no frame/input/memory/performance qualification.','Renderer and host durations are matched by token and sequence; cross-process absolute clocks are not subtracted.','CPU self samples include idle and program time, are sampled attribution and do not prove GPU or compositor cost.','UI paint returns synchronously; completion does not establish visible presentation.']};
const output=join(dirname(preparedPath),'renderer-review.json');assert(!existsSync(output));writeFileSync(output,JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify({path:output,sha256:hashFile(output),ui:result.ui,runtime:result.runtime,topSelf:top.slice(0,12)}));
