import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {dirname,join,relative,resolve} from 'node:path';
import {hashFile,readJson} from './evidence.ts';
import {journalRows,verifyPhaseEnd} from './verify-r17-workbench-long-session-phases.mjs';
import {r17SourceFiles} from './r17-authoring-fixture-v5.ts';
const paths=process.argv.slice(2).map(p=>resolve(p));assert.equal(paths.length,2);
const correctionPath=resolve('docs/testing/R17-FIXED-HISTORY-REVIEW-EVIDENCE-CORRECTION.json'),correction=readJson(correctionPath);
assert.equal(hashFile(correction.collector.path),correction.collector.afterSha256);
assert.deepEqual(paths,correction.historicalResults.map(p=>resolve(p)));
const cells=[];
const quantile=(values,p)=>[...values].sort((a,b)=>a-b)[Math.ceil(values.length*p)-1];
const stats=values=>({count:values.length,medianMs:quantile(values,.5),p95Ms:quantile(values,.95),maxMs:Math.max(...values)});
for(const path of paths){
 const r=readJson(path),out=dirname(path),root=join(out,'project');assert.equal(r.status,'COLLECTED_FIXED_HISTORY_REVIEW');assert.deepEqual(r.changedInputs,[]);assert.equal(r.cycles.length,256);assert.equal(r.forcedCleanup,false);assert.deepEqual(r.applicationExit,{code:0,signal:null});assert.equal(r.projectClose.ok,true);assert.equal(r.cleanupError,undefined);
 for(const[p,h]of Object.entries(r.bindings)){
  if(resolve(p)===resolve(correction.collector.path)){
   assert.equal(h,correction.collector.beforeSha256);
   const frozen=join(out,'sources',correction.collector.path);assert.equal(hashFile(frozen),h);
   assert.equal(readFileSync(p,'utf8'),readFileSync(frozen,'utf8').replace("p!==join(out,'result.json')","resolve(p)!==resolve(out,'result.json')"));
  }else assert.equal(hashFile(p),h,p);
 }
 // The original Windows collector included its initial RUNNING report in its
 // manifest (walk uses '/', join uses '\\'). Verify that exact initial payload,
 // then verify every other artifact normally; never rewrite historical results.
 let initialSelfEntries=0;
 for(const[p,h]of Object.entries(r.artifacts)){
  if(resolve(p)===path){
   const keys=['identity','mode','status','mainPid','profile','prepared','sourceDrift','selectedSource','hardware','bindings','initial','cycles','snapshots','qualification','formalAdmission'];
   const initial=Object.fromEntries(keys.map(k=>[k,k==='status'?'RUNNING':['cycles','snapshots'].includes(k)?[]:r[k]]));
   assert.equal(createHash('sha256').update(JSON.stringify(initial,null,2)+'\n').digest('hex'),h);initialSelfEntries++;
  }else assert.equal(hashFile(p),h,p);
 }
 assert.equal(initialSelfEntries,1);
 assert.equal(hashFile(r.selectedSource.path),r.selectedSource.sha256);assert.equal(r.sourceDrift.length,r.mode==='baseline'?1:0);for(const d of r.sourceDrift){assert.equal(hashFile(d.snapshot.path),d.compiledSha256);assert.equal(hashFile(d.path),d.currentSha256);}
 assert.deepEqual(journalRows(join(out,'cycles.jsonl')),r.cycles);assert.deepEqual(journalRows(join(out,'starts.jsonl')),Array.from({length:256},(_,cycle)=>({cycle})));
 assert.equal(r.proposal.status,'awaitingApproval');assert.equal(r.proposal.approval,null);assert.equal(r.proposal.files.length,1);assert.equal(hashFile(r.storedProposal.path),r.storedProposal.sha256);const stored=readJson(r.storedProposal.path);assert.equal(stored.status,'awaitingApproval');assert.equal(stored.approval,null);assert.equal(stored.id,r.proposal.id);assert.deepEqual(stored.files,r.proposal.files);
 assert.deepEqual(Object.fromEntries(r17SourceFiles(root).map(p=>[relative(root,p).replaceAll('\\','/'),hashFile(p)])),r.initial);
 const kinds=['metadata','metadata-confirm','file','file-confirm'];
 for(const[i,c]of r.cycles.entries()){assert.equal(c.cycle,i);assert.equal(c.status,'PASS');assert.deepEqual(c.actions.map(a=>a.kind),kinds);assert.equal(c.cancel.clicked,true);assert(c.afterClose.time>=c.cancel.start);assert.equal(c.afterClose.cards,1);assert.equal(c.afterClose.dialogs,0);assert.equal(c.afterClose.editors,r.snapshots[0].editorRoots);for(const a of c.actions){const t=a.timing;assert.equal(t.error,'');assert.equal(t.visibility,'visible');assert(t.buttonGeometry.fullyVisible&&t.buttonGeometry.hit);assert(t.resultGeometry.fullyVisible&&t.resultGeometry.hit);assert(t.secondAnimationFrameMs>=t.firstAnimationFrameMs&&t.firstAnimationFrameMs>=t.settledMs&&t.settledMs>=t.startedMs);}}
 assert.deepEqual(r.snapshots.map(s=>s.cycle),[-1,31,63,95,127,159,191,223,255]);assert(r.snapshots.every(s=>s.cards===1&&s.dialogs===0&&s.editorRoots===r.snapshots[0].editorRoots));
 const audit=journalRows(join(root,'.aigame/audit.jsonl'));assert.equal(audit.filter(e=>e.action==='changeset.propose'&&e.status==='ok'&&e.changeId===r.proposal.id).length,1);assert(!audit.some(e=>['changeset.approve','changeset.apply'].includes(e.action)));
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
 cells.push({mode:r.mode,result:{path,sha256:hashFile(path)},groups,ipc,snapshots:r.snapshots,coverage:{cycles:256,rendererActions:1024,readFiles:256,confirmedFiles:256,cancellations:256,proposalPagesPerCycle:pages,proposals:1,approvals:0,applies:0,matchedMainCalls:ends.length},sourceUnchanged:true,proposalUnchanged:true,normalExit:true});
}
assert.deepEqual(cells.map(c=>c.mode),['baseline','candidate']);
const result={status:'SCOPED_FIXED_HISTORY_REVIEW_LIFECYCLE_VERIFIED',cells,verifier:{path:resolve(process.argv[1]),sha256:hashFile(process.argv[1])},evidenceCorrection:{path:correctionPath,sha256:hashFile(correctionPath)},limits:'Descriptive within-cell first/last32 and pre/post fixed-order single pair. Not performance, memory, overhead or compositor qualification; main and renderer clock domains are separate.',qualification:'NOT_RUN',formalAdmission:false};
const out=join(dirname(paths[1]),'verified-pair.json');writeFileSync(out,JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify({verified:out,cells:cells.map(c=>({mode:c.mode,groups:c.groups,coverage:c.coverage}))}));

