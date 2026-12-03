import assert from 'node:assert/strict';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {parsePreviewWorkerCost} from '../../studio/contracts/preview-worker-cost.ts';
import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {hashFile,readJson} from './evidence.ts';
import {journalRows} from './verify-r17-review-full-session.mjs';
const path=resolve(process.argv[2]),matrix=readJson(path),folder=dirname(matrix.cells[0].result);
// Reuse all original source, transaction, geometry, lifecycle, proposal and undo assertions.
const original=spawnSync(process.execPath,['--experimental-strip-types','scripts/engine/verify-r17-review-full-session.mjs',path],{encoding:'utf8',windowsHide:true});
assert.equal(original.status,0,original.stdout+original.stderr);
const verified=readJson(join(dirname(path),'verified.json')),n=verified.coverage.forward;
const rows=journalRows(join(folder,'review-phases.jsonl')),starts=new Map(),ends=new Map();
for(const row of rows){
 if(row.kind==='start'){assert.equal(row.id,starts.size);starts.set(row.id,row);continue;}
 assert.equal(row.kind,'end');assert(starts.has(row.id)&&!ends.has(row.id));const start=starts.get(row.id);assert.equal(row.method,start.method);assert.equal(row.ok,true);assert.equal(row.threw,false);
 const o=row.observation;assert.equal(o.complete,true);assert.equal(o.droppedRecords,0);assert(o.startedMs>=start.startedMs&&o.endedMs>=o.startedMs);assert(o.records.length>0&&o.records.length<=128);
 for(const [i,r]of o.records.entries()){assert.equal(r.id,i);assert.equal(r.status,'SUCCEEDED');assert(r.startedMs>=o.startedMs&&r.endedMs<=o.endedMs&&r.endedMs>=r.startedMs);if(r.parentId!==null){assert(r.parentId<i);const p=o.records[r.parentId];assert(p.startedMs<=r.startedMs&&p.endedMs>=r.endedMs);}}
 const count=method=>o.records.filter(r=>r.method===method).length;
 assert.equal(count(row.method),1);
 assert.equal(count('verifyReviewSnapshot'),row.method==='readFile'?2:1);
 if(row.method==='readFile'){
  assert.equal(count('readChangeSetFileReview'),1);const p=row.phases;assert.equal(p.complete,true);assert.equal(p.state,'SUCCEEDED');assert.equal(p.droppedRecords,0);assert.equal(p.command,'change.review.file');
  for(const name of ['review-input-module-load','review-worker-module-load','review-worker-request'])assert.equal(p.records.filter(r=>r.phase===name).length,1);
  for(const r of p.records){assert.equal(r.status,'SUCCEEDED');assert(r.endMs>=r.startMs);assert(r.endMs<=p.records[0].endMs);}
 }else{assert.equal(row.phases,null);if(row.method==='approve')assert.equal(count('approveAsync'),1);}
 ends.set(row.id,row);
}
assert.equal(starts.size,ends.size);assert.equal(ends.size,n*3);
const cell=readJson(matrix.cells[0].result),actions=cell.actions.filter(a=>['file','approve'].includes(a.spec.kind)),used=new Set();
for(const action of actions){
 const methods=action.spec.kind==='file'?['readFile']:['complete','approve'];
 const t=action.timing,lower=t.rendererTimeOrigin+t.startedMs,upper=t.rendererTimeOrigin+t.settledMs;
 assert(Number.isFinite(lower)&&Number.isFinite(upper));
 for(const method of methods){const matches=[...ends.values()].filter(e=>{const s=starts.get(e.id);return s.method===method&&s.timeOrigin+s.startedMs>=lower-1&&s.timeOrigin+e.observation.endedMs<=upper+1;});assert.equal(matches.length,1,method+' action join');assert(!used.has(matches[0].id));used.add(matches[0].id);}
}
assert.equal(used.size,n*3);
for(const method of ['readFile','complete','approve'])assert.equal([...ends.values()].filter(r=>r.method===method).length,n);
const close=readJson(join(folder,'review-phase-close.json'));assert.equal(close.status,'CLOSED');assert.equal(close.calls,n*3);assert.equal(close.reviewBytes,Buffer.byteLength(readFileSync(join(folder,'review-phases.jsonl'))));
const fullCoverage=verifyFullDetails(folder,cell,rows,n);
const result={status:matrix.mode==='PILOT'?'SCOPED_REVIEW_FULL_PILOT_VERIFIED':'SCOPED_REVIEW_FULL_DIAGNOSTIC_VERIFIED',matrix:{path,sha256:hashFile(path)},originalVerification:{path:join(dirname(path),'verified.json'),sha256:hashFile(join(dirname(path),'verified.json'))},verifier:{path:resolve(process.argv[1]),sha256:hashFile(process.argv[1])},coverage:{...verified.coverage,reviewCalls:ends.size,exactActionJoins:used.size,...fullCoverage},qualification:'NOT_RUN',formalAdmission:false};
const output=join(dirname(path),'review-verified.json');writeFileSync(output,JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify({verified:output,...result}));

function verifyFullDetails(folder,cell,reviewRows,n){
 const workerIds=new Set();let workerRecords=0,detailSpans=0;
 for(const e of reviewRows.filter(r=>r.kind==='end')){
  const d=e.detail;assert.equal(d.format,'private-review-detail/1');assert.equal(d.complete,true);assert.equal(d.state,'SUCCEEDED');assert.equal(d.droppedRecords,0);assert(d.records.length<=128);assert(Buffer.byteLength(JSON.stringify(d))<=65536);
  assert(d.startedMs<=e.observation.startedMs&&d.endedMs>=e.observation.endedMs);
  for(const [i,r]of d.records.entries()){
   assert.equal(r.id,i);assert.equal(r.status,'SUCCEEDED');assert(r.startedMs>=d.startedMs&&r.endedMs<=d.endedMs&&r.endedMs>=r.startedMs);
   if(r.parentId!==null){assert(r.parentId<i);const p=d.records[r.parentId];assert(r.startedMs>=p.startedMs&&r.endedMs<=p.endedMs);}
  }
  detailSpans+=d.records.length;
  const records=name=>d.records.filter(r=>r.phase===name);
  if(e.method==='readFile'){
   assert.equal(d.records.length,2);assert.equal(records('review-worker-lifecycle').length,1);assert.equal(records('review-worker-scratch-cleanup').length,1);
   const worker=records('review-worker-lifecycle')[0],cleanup=records('review-worker-scratch-cleanup')[0];assert.equal(cleanup.parentId,worker.id);
   assert.equal(worker.worker.status,'AVAILABLE');parsePreviewWorkerCost(worker.worker.snapshot,worker.requestId,true);assert.equal(worker.resultStatus,'SUCCEEDED');assert.equal(worker.closedStatus,'SUCCEEDED');assert(worker.resultSettledMs>=worker.startedMs&&worker.resultSettledMs<=worker.endedMs);
   assert(!workerIds.has(worker.requestId));workerIds.add(worker.requestId);workerRecords++;
  }else if(e.method==='approve'){
   assert.equal(d.records.length,6);
   for(const phase of ['approval-source-fingerprint','approval-source-copy','approval-candidate-snapshot','approval-before-read','approval-after-read','approval-preview-cleanup'])assert.equal(records(phase).length,1,phase);
  }else assert.equal(d.records.length,0);
 }
 assert.equal(workerRecords,n);
 const journal=journalRows(join(folder,'ipc.jsonl')),starts=new Map(),ends=new Map(),values=new Map();
 const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
 for(const r of journal){
  if(r.kind==='start'){assert.equal(r.id,starts.size);starts.set(r.id,r);continue;}
  assert.equal(r.kind,'end');assert(starts.has(r.id)&&!ends.has(r.id));assert.equal(r.threw,false);
  assert(r.endedMs>=r.startedMs&&r.observerStartedMs>=r.endedMs&&r.observerEndedMs>=r.observerStartedMs);
  const bytes=gunzipSync(readFileSync(r.blob));assert.equal(bytes.length,r.bytes);assert.equal(sha(bytes),r.sha256);
  const reply=JSON.parse(bytes);assert.equal(reply.ok,true);values.set(r.id,reply.value);ends.set(r.id,r);
 }
 assert.equal(starts.size,ends.size);assert.equal(cell.observerClose.calls,starts.size);assert.equal(cell.observerClose.persistedBytes,journal.filter(r=>r.kind==='end').reduce((s,r)=>s+r.addedBytes,0));
 const rawEntries=new Map(journal.map(r=>[r.kind+'/'+r.id,JSON.stringify(r)]));
 const delivered=new Map(journalRows(join(folder,'renderer-delivery.jsonl')).filter(r=>r.kind==='end').map(r=>[r.sequence,r]));assert.equal(delivered.size,n);
 const receipt=(a,channel,method)=>{const matches=a.ipc.filter(r=>r.kind==='start'&&r.channel===channel&&(method===undefined||r.args[0]===method));assert.equal(matches.length,1);assert(a.ipc.some(r=>r.kind==='end'&&r.id===matches[0].id));return values.get(matches[0].id);};
 const key=a=>[a.phase,a.batch,a.cycle,a.ordinal,a.slot].join('/'),transactions=new Map(cell.transactions.map(t=>[key(t),t]));
 for(const a of cell.actions){
  for(const r of a.ipc)assert.equal(JSON.stringify(r),rawEntries.get(r.kind+'/'+r.id));
  const transaction=transactions.get(key(a));
  if(a.spec.kind==='propose')assert.deepEqual(receipt(a,'studio:changeset:propose'),transaction.proposal);
  if(a.spec.kind==='file'){
   const file=receipt(a,'studio:changeset:review-action','readFile');assert.equal(file.kind,'text');assert.equal(file.path,a.path);
   const expected=transaction.proposal.files.find(f=>f.path===file.path);assert(expected);
   for(const side of ['before','after']){assert.equal(file.value[side].text,expected[side+'Text']);assert.equal(file.value[side].fileHash,expected[side+'Hash']);assert.equal(file.value[side].nextOffset,null);}
  }
  if(a.spec.kind==='approve'){receipt(a,'studio:changeset:review-action','complete');receipt(a,'studio:changeset:review-action','approve');receipt(a,'studio:changeset:apply');}
  if(a.spec.kind==='undo'){
   const wire=receipt(a,'studio:workspace:execute','history.undo'),summary=a.timing.receipt,delivery=delivered.get(summary.sequence);assert(delivery);
   assert.deepEqual(JSON.parse(delivery.replyJson),{ok:true,value:wire});
   for(const field of ['sequence','channel','args','startedMs','receivedMs','timeOrigin','ok','changed','message','command'])assert.deepEqual(delivery[field],summary[field],field);
   for(const field of ['changed','message','command'])assert.deepEqual(wire[field],summary[field],field);
   assert.equal(summary.ok,true);assert.equal(resolve(wire.snapshot.root),resolve(folder,'project'));
  }
 }
 return{workerRecords,detailSpans,completeReplies:ends.size};
}
