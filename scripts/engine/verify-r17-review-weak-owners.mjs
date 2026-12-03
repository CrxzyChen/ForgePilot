import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {dirname,join,relative,resolve} from 'node:path';
import {hashFile,readJson} from './evidence.ts';
import {journalRows,verifyPhaseEnd} from './verify-r17-workbench-long-session-phases.mjs';
import {r17SourceFiles} from './r17-authoring-fixture-v5.ts';
const paths=process.argv.slice(2).map(p=>resolve(p));assert.equal(paths.length,1);
const cells=[];
const quantile=(values,p)=>[...values].sort((a,b)=>a-b)[Math.ceil(values.length*p)-1];
const stats=values=>({count:values.length,medianMs:quantile(values,.5),p95Ms:quantile(values,.95),maxMs:Math.max(...values)});
for(const path of paths){
 const r=readJson(path),out=dirname(path),root=join(out,'project');assert.equal(r.status,'COLLECTED_REVIEW_WEAK_OWNERS');assert.deepEqual(r.changedInputs,[]);assert.equal(r.cycles.length,256);assert.equal(r.forcedCleanup,false);assert.deepEqual(r.applicationExit,{code:0,signal:null});assert.equal(r.projectClose.ok,true);assert.equal(r.cleanupError,undefined);
 for(const[p,h]of Object.entries({...r.bindings,...r.artifacts}))assert.equal(hashFile(p),h,p);
 assert(!Object.keys(r.artifacts).some(p=>resolve(p)===path));
 assert.equal(hashFile(r.selectedSource.path),r.selectedSource.sha256);assert.equal(r.sourceDrift.length,r.mode==='baseline'?1:0);for(const d of r.sourceDrift){assert.equal(hashFile(d.snapshot.path),d.compiledSha256);assert.equal(hashFile(d.path),d.currentSha256);}
 assert.deepEqual(journalRows(join(out,'cycles.jsonl')),r.cycles);assert.deepEqual(journalRows(join(out,'starts.jsonl')),Array.from({length:256},(_,cycle)=>({cycle})));
 assert.equal(r.proposal.status,'awaitingApproval');assert.equal(r.proposal.approval,null);assert.equal(r.proposal.files.length,1);assert.equal(hashFile(r.storedProposal.path),r.storedProposal.sha256);const stored=readJson(r.storedProposal.path);assert.equal(stored.status,'awaitingApproval');assert.equal(stored.approval,null);assert.equal(stored.id,r.proposal.id);assert.deepEqual(stored.files,r.proposal.files);
 assert.deepEqual(Object.fromEntries(r17SourceFiles(root).map(p=>[relative(root,p).replaceAll('\\','/'),hashFile(p)])),r.initial);
 const kinds=['metadata','metadata-confirm','file','file-confirm'];
 for(const[i,c]of r.cycles.entries()){assert.equal(c.cycle,i);assert.equal(c.status,'PASS');assert.deepEqual(c.actions.map(a=>a.kind),kinds);assert.equal(c.cancel.clicked,true);assert(c.afterClose.time>=c.cancel.start);assert.equal(c.afterClose.cards,865);assert.equal(c.afterClose.dialogs,0);assert.equal(c.afterClose.editors,r.snapshots[0].editorRoots);for(const a of c.actions){const t=a.timing;assert.equal(t.error,'');assert.equal(t.visibility,'visible');assert(t.buttonGeometry.fullyVisible&&t.buttonGeometry.hit);assert(t.resultGeometry.fullyVisible&&t.resultGeometry.hit);assert(t.secondAnimationFrameMs>=t.firstAnimationFrameMs&&t.firstAnimationFrameMs>=t.settledMs&&t.settledMs>=t.startedMs);}}
 assert.deepEqual(r.snapshots.map(s=>s.cycle),[-1,...Array.from({length:8},(_,i)=>(i+1)*32-1)]);assert(r.snapshots.every(s=>s.cards===865&&s.dialogs===0&&s.editorRoots===r.snapshots[0].editorRoots));
 const prior=readFileSync(join(r.historyRoot,'.aigame/audit.jsonl')),currentAudit=readFileSync(join(root,'.aigame/audit.jsonl'));assert.equal(prior.length,r.priorAuditBytes);assert(currentAudit.subarray(0,prior.length).equals(prior));
 const audit=currentAudit.subarray(prior.length).toString('utf8').trim().split('\n').filter(Boolean).map(line=>JSON.parse(line));
 assert.equal(audit.filter(e=>e.action==='changeset.propose'&&e.status==='ok'&&e.changeId===r.proposal.id).length,1);assert(!audit.some(e=>['changeset.approve','changeset.apply'].includes(e.action)));
 assert.equal(r.retainedHistoryUnchanged,true);assert.equal(Object.keys(r.retained).filter(p=>p.startsWith('.aigame/local/changes/')).length,864);
 for(const[p,h]of Object.entries(r.retained)){assert.equal(hashFile(join(root,p)),h,p);assert.equal(hashFile(join(r.historyRoot,p)),h,p);}
 assert.equal(r.remoteHandles.returnedObjectIds.length,0);assert(r.remoteHandles.evaluations>256*8);
 const collected={dialog:0,'metadata-editor':0,'file-editor':0};
 for(const s of r.snapshots){
  assert(s.heap.usedSize>0);assert(s.heap.totalSize>=s.heap.usedSize);assert(s.domCounters.documents>0&&s.domCounters.nodes>0&&s.domCounters.jsEventListeners>=0);
  assert.equal(s.owners.cycle,s.cycle);assert.equal(s.owners.totalWeakRefs,(s.cycle+1)*5);
  for(const[k,g]of Object.entries(s.owners.groups)){assert.equal(g.created,(s.cycle+1)*(k==='dialog'?1:2));assert.equal(g.alive+g.collected,g.created);assert.equal(g.connected,0);assert(g.collected>=collected[k]);collected[k]=g.collected;assert(g.olderThan32Alive<=g.alive);assert(g.oldestAliveCycle===null||Number.isInteger(g.oldestAliveCycle)&&g.oldestAliveCycle>=0&&g.oldestAliveCycle<=s.cycle);}
 }
 for(const c of r.cycles){assert.deepEqual(c.metadataOwners,{cycle:c.cycle,phase:'metadata',dialogConnected:true,editorRoots:2,totalWeakRefs:c.cycle*5+3});assert.deepEqual(c.fileOwners,{cycle:c.cycle,phase:'file',dialogConnected:true,editorRoots:2,totalWeakRefs:c.cycle*5+5});}
 const schema=readJson(join(out,'cdp-protocol.json'));for(const[domain,name]of [['Runtime','getHeapUsage'],['Memory','getDOMCounters']])assert(schema.domains.find(d=>d.domain===domain)?.commands.some(c=>c.name===name));

 const channelRows=journalRows(join(out,'channels.jsonl')),starts=channelRows.filter(s=>s.kind==='start'),ends=channelRows.filter(e=>e.kind==='end');assert.equal(starts.length,ends.length);assert.equal(new Set(ends.map(e=>e.id)).size,starts.length);for(const e of ends){const s=starts.find(s=>s.id===e.id);assert(s);assert.equal(e.channel,s.channel);assert.equal(e.startedMs,s.startedMs);assert(e.endedMs>=e.startedMs);assert.equal(e.threw,false);}
 const requests=ends.filter(e=>e.channel==='studio:changeset:request-approval');assert.equal(requests.length,256);assert(requests.every(e=>e.ok===false&&e.errorCode==='CHANGESET_REVIEW_CANCELLED'));
 const actions=ends.filter(e=>e.channel==='studio:changeset:review-action');assert(actions.every(e=>e.ok===true&&e.errorCode===null));assert(!actions.some(e=>['approve','complete'].includes(e.action)));for(const k of ['readFile','confirmFile','cancel'])assert.equal(actions.filter(e=>e.action===k).length,256);
 let pages;
 let assignedActions=0;
 for(const[i,req]of requests.entries()){
  const nextStart=requests[i+1]?.startedMs??Infinity;
  const children=actions.filter(e=>e.startedMs>=req.startedMs&&e.startedMs<nextStart).sort((a,b)=>a.id-b.id),count=children.filter(e=>e.action==='page').length;
  assert(count>0);pages??=count;assert.equal(count,pages);
  assert.deepEqual(children.map(e=>e.action),[...Array.from({length:count},()=>['page','acknowledgePage']).flat(),'readFile','confirmFile','cancel']);
  // Cancellation rejects requestApproval before its own async IPC reply settles.
  // Require cancellation to start inside that request and finish before reuse.
  for(const e of children){assert(e.startedMs<=req.endedMs);assert(e.endedMs<nextStart);if(e.action!=='cancel')assert(e.endedMs<=req.endedMs);}
  assignedActions+=children.length;
 }
 assert.equal(assignedActions,actions.length);
 const channelClose=readJson(join(out,'channels-close.json'));assert.equal(channelClose.calls,starts.length);assert.equal(channelClose.bytes,Buffer.byteLength(readFileSync(join(out,'channels.jsonl'))));
 const phases=journalRows(join(out,'phases.jsonl'));const proposalEnds=phases.filter(e=>e.kind==='end'&&e.command==='change.propose');assert.equal(proposalEnds.length,1);verifyPhaseEnd(proposalEnds[0]);assert.equal(proposalEnds[0].proposalId,r.proposal.id);
 const phaseStarts=phases.filter(e=>e.kind==='start'),phaseEnds=phases.filter(e=>e.kind==='end');assert.equal(phaseStarts.length,phaseEnds.length);assert.equal(new Set(phaseEnds.map(e=>e.id)).size,phaseStarts.length);
 for(const e of phaseEnds){const s=phaseStarts.find(s=>s.id===e.id);assert(s);assert.equal(e.channel,s.channel);assert.equal(e.command,s.command);assert.equal(e.startedMs,s.startedMs);assert.equal(e.ok,true);assert.equal(e.threw,false);assert(e.endedMs>=e.startedMs);}
 const phaseClose=readJson(join(out,'phase-close.json'));assert.equal(phaseClose.status,'CLOSED');assert.equal(phaseClose.calls,phaseStarts.length);assert.equal(phaseClose.phaseBytes,Buffer.byteLength(readFileSync(join(out,'phases.jsonl'))));
 const observerClose=readJson(join(out,'observer-close.json'));assert.equal(observerClose.status,'CLOSED');assert.equal(observerClose.captureMode,'common');assert.equal(observerClose.persistedBytes,0);assert.equal(observerClose.deliveryBytes,Buffer.byteLength(readFileSync(join(out,'renderer-delivery.jsonl'))));
 const groups={};for(const kind of kinds){const vals=r.cycles.map(c=>{const t=c.actions.find(a=>a.kind===kind).timing;return t.secondAnimationFrameMs-t.startedMs;});groups[kind]={first32:stats(vals.slice(0,32)),last32:stats(vals.slice(-32)),all:stats(vals)};}
 const ipc={};for(const kind of ['page','acknowledgePage','readFile','confirmFile','cancel']){const vals=actions.filter(e=>e.action===kind).map(e=>e.endedMs-e.startedMs);ipc[kind]={first32:stats(vals.slice(0,32)),last32:stats(vals.slice(-32)),all:stats(vals)};}
 cells.push({mode:r.mode,result:{path,sha256:hashFile(path)},groups,ipc,snapshots:r.snapshots,coverage:{cycles:256,rendererActions:1024,readFiles:256,confirmedFiles:256,cancellations:256,proposalPagesPerCycle:pages,proposals:1,approvals:0,applies:0,matchedMainCalls:ends.length},remoteHandles:r.remoteHandles,retainedHistoryUnchanged:true,priorHistory:864,sourceUnchanged:true,proposalUnchanged:true,normalExit:true});
}
assert.deepEqual(cells.map(c=>c.mode),['candidate']);
const result={status:'SCOPED_REVIEW_WEAK_OWNERS_VERIFIED',cells,verifier:{path:resolve(process.argv[1]),sha256:hashFile(process.argv[1])},limits:'Single current-bundle weak-reference diagnostic. WeakRefs can affect GC scheduling; collection of these DOM roots is not proof of all object retirement. No timing comparison. Not performance, memory, overhead or compositor qualification; main and renderer clock domains are separate. Heap counters are GC-dependent; this control excludes apply/undo and explicit history replacement.',qualification:'NOT_RUN',formalAdmission:false};
const out=join(dirname(paths.at(-1)),paths.length===2?'verified-pair.json':'verified.json');writeFileSync(out,JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify({verified:out,cells:cells.map(c=>({mode:c.mode,groups:c.groups,coverage:c.coverage}))}));

