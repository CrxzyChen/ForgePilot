import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {walk} from '../r10/architecture-inventory.ts';
import {existsSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {hashFile,readJson} from './evidence.ts';
const matrixPath=resolve(process.argv[2]),partial=process.argv.includes('--partial'),matrix=readJson(matrixPath),base=resolve('artifacts/engine-functional/r17-upload-host-cost');
const contractPath=resolve('docs/testing/R17-UPLOAD-HOST-COST-v1.json'),contract=readJson(contractPath),bindings={};
const parentPath=resolve(contract.parent),parent=readJson(parentPath);assert.equal(hashFile(parentPath),'902f5d53aa9cbd06ff17102c93f2ba80a537e6f713787a7104fe53f731316d14');bindings[parentPath]=hashFile(parentPath);
const ref=path=>({path:resolve(path),sha256:hashFile(path)});
const verify=hashes=>{for(const[p,h]of Object.entries(hashes)){assert.equal(hashFile(p),h,p);bindings[resolve(p)]=h;}};
const policyPath=resolve(contract.policy),policy=readJson(policyPath),protectedHashes=Object.fromEntries(Object.entries(parent.protected).map(([p,h])=>[resolve(p),h]));assert(protectedHashes[policyPath]);verify({[policyPath]:protectedHashes[policyPath]});const targetMs=policy.measurement.latency.retainedTargets.warmSemanticOperationP95Ms;assert.equal(targetMs,1000);
const stats=values=>{const v=values.toSorted((a,b)=>a-b);return{n:v.length,p50:v[Math.ceil(v.length*.5)-1],p95:v[Math.ceil(v.length*.95)-1],max:v.at(-1)};};
verify(matrix.hashes);assert.equal(matrix.identity,contract.identity);
let artifactIndexReview=null,recoveredSnapshot;
if(!partial){
 assert.equal(matrix.status,'PASS');assert.deepEqual(matrix.changedInputs,[]);assert.equal(matrix.cells.length,45);
 const entries=Object.entries(matrix.artifacts),self=entries.filter(([p])=>resolve(p)===matrixPath);
 assert.equal(new Set(entries.map(([p])=>resolve(p))).size,entries.length);
 assert.deepEqual(entries.map(([p])=>resolve(p)).sort((a,b)=>a.localeCompare(b)),walk(resolve(matrixPath,'..')).map(p=>resolve(p)).sort((a,b)=>a.localeCompare(b)));
 assert.equal(self.length,1);assert.equal(hashFile(matrixPath),'4a48945a229465cdd167f3ff87a0881dd9cb86f20dfe4515268a399d106dbd93');
 const prior={...matrix,status:'RUNNING'};delete prior.changedInputs;delete prior.artifacts;
 recoveredSnapshot=JSON.stringify(prior,null,2)+'\n';
 const recoveredHash=createHash('sha256').update(recoveredSnapshot).digest('hex');
 assert.equal(recoveredHash,self[0][1]);assert.equal(recoveredHash,'a967bac43fe7deb9d946b06a725d576311c15881ffb6341358e6bc465071cafb');
 verify(Object.fromEntries(entries.filter(([p])=>resolve(p)!==matrixPath)));bindings[matrixPath]=hashFile(matrixPath);
 artifactIndexReview={status:'EXACT_PRE_FINAL_SELF_SNAPSHOT_RECONSTRUCTED',indexedFiles:entries.length,verifiedOtherFiles:entries.length-1,originalSelfEntry:{path:self[0][0],sha256:self[0][1]},finalManifest:ref(matrixPath),explanation:'Windows path separator mismatch included the manifest itself before its final write. Original matrix and samples are unchanged; the stale self digest is verified against the exactly reconstructed prior snapshot and the final manifest is bound externally.'};
}
else assert(['RUNNING','PASS'].includes(matrix.status));
const preactor=readJson(join(resolve(matrixPath,'..'),'preactor.json'));assert.equal(preactor.actorsStarted,0);assert.deepEqual(preactor.contract,contract);assert.equal(preactor.totalCells,45);assert.deepEqual(preactor.hashes,matrix.hashes);assert.equal(matrix.qualification,'NOT_RUN');assert.equal(matrix.formalAdmission,false);
assert.equal(hashFile(preactor.python.executable),preactor.python.sha256);assert.equal(hashFile(preactor.node.executable),preactor.node.sha256);
assert.equal(hashFile(preactor.prepared.path),preactor.prepared.sha256);const prepared=readJson(preactor.prepared.path);verify({...prepared.sources,...prepared.copied,...prepared.hashes});
const expected=[];for(const[rep,entries]of contract.entryOrders.entries())for(const entry of entries)for(let fi=0;fi<5;fi++)expected.push({id:`${rep+1}-${entry}-${fi}`,entry,repetition:rep+1,profile:resolve(contract.profiles[fi])});
const formats=['native-player-sprite-upload-events/1','native-player-static-upload-events/1','native-player-mesh-upload-events/1','native-player-controller-upload-events/2','native-player-frame-upload-events/2'];
const groups=[];let requests=0,warm=0;
for(const[index,cell]of matrix.cells.entries()){
 const spec=expected[index];assert.equal(cell.id,spec.id);assert.equal(cell.entry,spec.entry);assert.equal(cell.repetition,spec.repetition);assert.equal(cell.status,'PASS');assert.equal(cell.exitCode,0);assert.equal(hashFile(cell.result),cell.sha256);
 const folder=resolve(cell.result,'..'),row=readJson(cell.result),job=readJson(join(folder,'job.json'));verify(job.hashes);assert.equal(job.profile,spec.profile);
 const profile=readJson(spec.profile),fixture=readJson(profile.fixture),fixturePath=resolve(profile.fixture);assert(parent.hashes[fixturePath],fixturePath);verify({[fixturePath]:parent.hashes[fixturePath]});assert.equal(row.status,'PASS');assert.equal(row.forcedCleanup,false);assert(!row.error&&!row.cleanupError&&!row.retirementError);
 assert.equal(row.identity,contract.identity);assert.equal(row.entry,spec.entry);assert.equal(row.repetition,spec.repetition);assert(row.elapsedMs<=180000);assert(row.readinessMs>=0);
 const journal=readFileSync(join(folder,'journal.jsonl'),'utf8').trim().split('\n').map(line=>JSON.parse(line));assert.deepEqual(journal,row.calls);
 const start=row.start.value;assert.equal(start.state,'RUNNING');assert.equal(start.version,'native-player-diagnostic-session/15');assert(start.sessionId&&start.playerOwner&&start.projectRevision);
 assert.deepEqual(row.start,row.calls[0]);assert.deepEqual(row.stop,row.calls.at(-1));assert.equal(row.stop.value.state,'CLOSED');assert.equal(row.stop.value.graceful,true);assert.equal(row.stop.value.forced,false);assert.equal(row.stop.value.disposalFallback,false);assert.equal(row.stop.value.exitCode,0);assert(row.stop.value.closeWitness.teardownComplete);
 let wire;
 if(spec.entry!=='human-service'){
  wire=readFileSync(join(folder,'mcp-wire.jsonl'),'utf8').trim().split('\n').map(line=>({value:JSON.parse(line),bytes:Buffer.byteLength(line+'\n')}));assert.equal(wire.length,row.calls.length);
  assert(wire.reduce((n,r)=>n+r.bytes,0)<=contract.limits.observerWireBytesPerProcess);
 }else assert(!existsSync(join(folder,'mcp-wire.jsonl')));
 for(const[i,c]of row.calls.entries()){
  assert.equal(c.sequence,i);assert.equal(c.latencyMs,c.endMs-c.startMs);assert(c.latencyMs>=0);assert.equal(c.returnBytes,Buffer.byteLength(JSON.stringify(c.value)));
  if(i)assert(c.startMs>=row.calls[i-1].endMs);
  if(c.value.sample){assert.equal(c.value.sessionId,start.sessionId);assert.equal(c.value.projectRevision,start.projectRevision);assert.equal(c.value.sample.owner,start.playerOwner);}
  if(wire){const r=wire.find(r=>r.value.id===c.transport.replyId);assert(r&&!r.value.error&&!r.value.result.isError);assert.deepEqual(r.value.result.structuredContent,c.value);assert.equal(r.bytes,c.transport.bytes);assert.equal(c.transport.ms,c.transport.receivedAt-c.transport.startedAt);}
 }
 const resources=fixture.expectedResources??Object.entries(profile.readiness.models).map(([path,payloadBytes])=>({path,payloadBytes,kind:'mesh-static-payload',sha256:hashFile(join(fixture.root,path))}));
 assert.deepEqual(row.expectedResources,resources);const dynamic=profile.readiness.dynamicPayloads??[profile.readiness.dynamicPayload??'selectedAnimationOutputs'];assert.deepEqual(row.dynamicGroups,dynamic);
 for(const r of resources)assert.equal(hashFile(join(job.root,r.path)),r.sha256);
 const ready=d=>d.complete&&d.droppedRecords===0&&!d.sourceAliasesTruncated&&d.drawItemsTruncated===0&&d.sourceTick>0&&d.sourceSession&&d.sourceGeneration>0&&dynamic.every(k=>d.dynamicPayloadBytes[k]>0)&&resources.every(e=>d.records.some(r=>r.kind===e.kind&&r.payloadBytes===e.payloadBytes&&r.sources.some(s=>s.path===e.path&&s.sha256===e.sha256)));
 assert(row.readiness.length>=2&&row.readiness.length<=100);let previous=null,firstReadyPair;
 for(const[i,seq]of row.readiness.entries()){
  const c=row.calls[seq];assert.equal(c.operation,'renderer');const d=c.value.sample.data;assert.equal(d.format,'native-player-renderer-resources/3');const valid=ready(d);
  if(valid&&previous&&d.sourceTick>previous.sourceTick&&d.frame>previous.frame&&['sourceSession','sourceGeneration','deviceGeneration'].every(k=>d[k]===previous[k])){assert.equal(firstReadyPair,undefined);firstReadyPair=i;}
  previous=valid?d:null;
 }
 assert.equal(firstReadyPair,row.readiness.length-1);assert(row.calls[row.readiness.at(-1)].startMs-row.calls[row.readiness[0]].startMs<30000);
 if(fixture.expectedController){
  const d=row.controllerReady.value.sample.data;assert.equal(row.controllerReady.value.sample.status,'CONTROLLER_GPU_OBSERVED');assert.deepEqual(d.resources,fixture.expectedController.resources);assert.equal(d.source.session,previous.sourceSession);assert.equal(d.source.scene,fixture.expectedController.sceneId);assert(d.updatedInstances.length>0&&d.updatedInstances.every(id=>fixture.expectedController.instances.includes(id)));assert.equal(d.partDeformations,d.updatedInstances.length*4);
  assert.deepEqual(d.passes.map(p=>p.stage),['morph-skin','validate-pack']);for(const p of d.passes)assert(BigInt(p.rawEnd)>=BigInt(p.rawStart)&&Math.abs(p.durationMs-Number(BigInt(p.rawEnd)-BigInt(p.rawStart))*d.timestampPeriodNs/1e6)<1e-9);
 }else assert.equal(row.controllerReady,undefined);
 assert.equal(row.slots.length,540);assert.equal(new Set(row.slots.map(s=>s.callSequence)).size,540);
 const expectedCalls=[row.start.sequence,...row.readiness,...(row.controllerReady?[row.controllerReady.sequence]:[]),...row.slots.filter(s=>s.phase==='warm').map(s=>s.callSequence),row.measureStartResource.sequence,...row.slots.filter(s=>s.phase==='measured').map(s=>s.callSequence),row.measureEndResource.sequence,row.stop.sequence];assert.deepEqual(expectedCalls,row.calls.map(c=>c.sequence));
 for(const[phase,count]of [['warm',40],['measured',500]]){
  const slots=row.slots.filter(s=>s.phase===phase);assert.equal(slots.length,count);
  for(const[i,s]of slots.entries()){
   assert.equal(s.index,i);assert.equal(s.operation,contract.operations[i%5]);assert.equal(s.dueMs,slots[0].dueMs+i*100);assert.equal(s.latenessMs,Math.max(0,s.startedMs-s.dueMs));
   const c=row.calls[s.callSequence],d=c.value.sample.data;assert.equal(c.operation,s.operation);assert(c.startMs>=s.startedMs);assert.equal(d.format,formats[i%5]);assert.equal(d.complete,d.droppedEvents===0);assert(d.events.length<=256&&Buffer.byteLength(JSON.stringify(d))<=524288&&c.returnBytes<=1048576);
  }
 }
 const summaries={};for(const op of contract.operations){const slots=row.slots.filter(s=>s.phase==='measured'&&s.operation===op),calls=slots.map(s=>row.calls[s.callSequence]);assert.equal(calls.length,100);summaries[op]={latencyMs:stats(calls.map(c=>c.latencyMs)),latenessMs:stats(slots.map(s=>s.latenessMs)),returnedBytes:stats(calls.map(c=>c.returnBytes)),events:calls.reduce((n,c)=>n+c.value.sample.data.events.length,0),droppedEvents:calls.reduce((n,c)=>n+c.value.sample.data.droppedEvents,0)};}
 assert.deepEqual(summaries,row.summary);
 const helper=readFileSync(join(folder,'cpu-observer.jsonl'),'utf8').trim().split('\n').map(line=>JSON.parse(line));assert.equal(helper.length,4);assert(helper.every(r=>r.status==='PASS'));for(const[i,r]of helper.entries()){assert.equal(r.id,i+1);assert(r.endedNs>=r.startedNs);if(i)assert(r.startedNs>=helper[i-1].endedNs);for(const p of r.data.processes??[])assert(p.queryStartedNs>=r.startedNs&&p.queryEndedNs>=p.queryStartedNs&&p.queryEndedNs<=r.endedNs);}
 assert.deepEqual(helper[0],row.cpuBinding);assert.deepEqual(helper[1],row.cpuBefore);assert.deepEqual(helper[2],row.cpuAfter);
 const bound=row.cpuBinding.data.bound,inventory=new Map(row.ownedProcessInventory.map(p=>[p.pid,p]));assert.equal(bound.filter(p=>p.process.role==='player').length,1);assert(bound.some(p=>p.process.pid===row.actorPid));
 const roles=bound.map(p=>p.process.role).sort();assert.deepEqual(roles,(spec.entry==='human-service'?['actor-and-human-service','player']:spec.entry==='source-mcp'?['measurement-actor','mcp-server','player']:['measurement-actor','mcp-launcher','mcp-server','player']).sort());
 for(const b of bound){const p=b.process;assert.equal(hashFile(p.executable),p.executableSha256);assert(Math.abs(Number(BigInt(b.creationFileTime100ns)-BigInt(p.cimBirthFileTime100ns)))<10);let at=p.pid;const visited=new Set();while(at!==row.actorPid){assert(!visited.has(at));visited.add(at);const ancestor=inventory.get(at);assert(ancestor);at=ancestor.parentPid;}if(p.role==='player'){assert(!p.commandLine.includes('--native-window-input-trace')&&!p.commandLine.includes('--profile-frames'));}}
 for(const snapshot of [row.cpuBinding,row.cpuBefore,row.cpuAfter]){const w=snapshot.data.window;assert.equal(w.dpi,96);assert.deepEqual(w.physicalClient,[1280,720]);assert.deepEqual(w.logicalClient,[1280,720]);assert.equal(w.pid,bound.find(b=>b.process.role==='player').process.pid);assert.equal(w.title,row.nativePackage.project.name);}
 assert.equal(helper[3].data.closedHandles,bound.length);
 const deltas=row.cpuBefore.data.processes.map(b=>{const a=row.cpuAfter.data.processes.find(a=>a.pid===b.pid),owner=bound.find(p=>p.process.pid===b.pid);assert(a&&owner);assert.equal(b.creationFileTime100ns,owner.creationFileTime100ns);assert.equal(a.creationFileTime100ns,b.creationFileTime100ns);assert.equal(b.exitFileTime100ns,'0');assert.equal(a.exitFileTime100ns,'0');assert(a.cpu100ns>=b.cpu100ns);return{pid:b.pid,role:b.role,creationFileTime100ns:b.creationFileTime100ns,cpuMs:(a.cpu100ns-b.cpu100ns)/10000,elapsedMs:(a.queryEndedNs-b.queryEndedNs)/1e6};});assert.deepEqual(deltas,row.cpuDeltas);
 assert.deepEqual(row.observedSourceTickRange,[row.measureStartResource.value.sample.data.sourceTick,row.measureEndResource.value.sample.data.sourceTick]);assert(row.observedSourceTickRange[1]>row.observedSourceTickRange[0]);
 const latencyTargetObservation={targetMs,policy:ref(policyPath),qualification:'NOT_RUN',operations:Object.fromEntries(contract.operations.map(op=>{const calls=row.slots.filter(s=>s.phase==='measured'&&s.operation===op).map(s=>row.calls[s.callSequence]);return[op,{exceedanceCount:calls.filter(c=>c.latencyMs>targetMs).length,p95WithinOriginalTarget:row.summary[op].latencyMs.p95<=targetMs}];}))};
 requests+=500;warm+=40;groups.push({id:cell.id,preset:cell.preset,entry:cell.entry,repetition:cell.repetition,result:ref(cell.result),summary:row.summary,latencyTargetObservation,cpuDeltas:row.cpuDeltas,sourceTickRange:row.observedSourceTickRange,readinessRequests:row.readiness.length,normalClose:row.stop.value,limits:'Repeated explicit calls; no GUI timing, pure causal subtraction, full-state parity, memory or full-frame qualification.'});
}
const panel=readFileSync('studio/electron/renderer/PlayerDiagnosticPanel.tsx','utf8');assert(!/setInterval\s*\(/u.test(panel)&&panel.includes('subsequent reads are explicit')&&panel.includes('onClick='));
const out=mkdtempSync(join(base,partial?'partial-verified-':'verified-'));const report={identity:'r17-upload-host-cost-verification/1',status:partial?'PARTIAL_VERIFIED_NOT_ACCEPTED':'SCOPED_COLLECTION_VERIFIED',matrix:ref(matrixPath),contract:ref(contractPath),verifier:ref(process.argv[1]),counts:{expectedCells:45,verifiedCells:groups.length,measuredRequests:requests,warmRequests:warm,normalCloses:groups.length},groups,hashes:bindings,panelTriggerReview:{status:'STATIC_MAPPING_NOT_RUN',source:ref('studio/electron/renderer/PlayerDiagnosticPanel.tsx'),finding:'Inspected panel dispatches upload reads through explicit button actions; no setInterval. Does not substitute for a real GUI timing/idle gate.'},qualification:'NOT_RUN',formalAdmission:false};
if(artifactIndexReview){const snapshotPath=join(out,'reconstructed-pre-final-manifest.json');writeFileSync(snapshotPath,recoveredSnapshot);artifactIndexReview.reconstructedSnapshot=ref(snapshotPath);bindings[resolve(snapshotPath)]=hashFile(snapshotPath);report.artifactIndexReview=artifactIndexReview;}
const reportPath=join(out,'verification.json');writeFileSync(reportPath,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({verification:reportPath,status:report.status,counts:report.counts}));
