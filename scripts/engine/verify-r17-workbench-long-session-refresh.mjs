import assert from 'node:assert/strict';
import {verifyHistorySnapshotObservation} from './verify-r17-history-snapshot-observation.mjs';
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {join,resolve,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {parseTaskCostSnapshot,TASK_WORKER_COST_VERSION} from '../../studio/tasks/task-cost.ts';
import {r17SourceFiles} from './r17-authoring-fixture-v5.ts';
import {relative} from 'node:path';
import {hashFile,readJson} from './evidence.ts';
import {verifyStoredAuthoringReceipt} from './r17-authoring-stored-receipt.mjs';
export const journalRows=p=>readFileSync(p,'utf8').trim().split('\n').filter(Boolean).map(JSON.parse);
export function verifyPhaseEnd(row){
 assert.equal(row.kind,'end');assert.equal(row.ok,true,JSON.stringify(row.error));assert.equal(row.threw,false);assert.equal(row.error,null);
 assert(Number.isFinite(row.startedMs)&&row.endedMs>=row.startedMs);
 if(!row.command){assert.equal(row.channel,'studio:changeset:list');assert.equal(row.phases,null);assert.equal(row.tasks,null);return;}
 const p=row.phases;assert.equal(p.format,'workspace-command-cost/3');assert.equal(p.command,row.command);assert.equal(p.state,'SUCCEEDED');assert.equal(p.complete,true);assert.equal(p.droppedRecords,0);
 assert(p.records.length>1&&p.records.length<=128);assert(Buffer.byteLength(JSON.stringify(p))<=65536);
 for(const[i,r]of p.records.entries()){assert.equal(r.id,i);assert.equal(r.status,'SUCCEEDED');assert(r.endMs>=r.startMs&&r.startMs>=0);assert(Math.abs(r.durationMs-(r.endMs-r.startMs))<1e-6);assert(i===0?r.parentId===null:Number.isInteger(r.parentId)&&r.parentId>=0&&r.parentId<i);}
 const names=p.records.map(r=>r.phase);assert(names.includes('lock-acquire-wait'));assert(names.includes('lock-release-wait'));
 if(row.command==='change.propose'){
  for(const name of ['authoring-preview-request','authoring-source-validation','authoring-persist','compute-result','compute-close'])assert(names.includes(name),name);
  const t=row.tasks;assert.equal(t.format,'workspace-task-cost/1');assert.equal(t.state,'SUCCEEDED');assert.equal(t.complete,true);assert.equal(t.droppedRecords,0);assert.equal(t.records.length,1);
  const r=t.records[0];assert.equal(r.state,'AVAILABLE');assert.equal(r.reason,null);const v=r.snapshot;parseTaskCostSnapshot(v,v.taskId,true,TASK_WORKER_COST_VERSION,r.requestId);
  assert.equal(v.service.outcome,'SUCCEEDED');assert.equal(v.service.terminal,'RELEASED');assert.equal(v.worker.state,'AVAILABLE');assert.equal(v.worker.snapshot.handlerStatus,'SUCCEEDED');assert.equal(v.worker.snapshot.requestId,r.requestId);assert.match(row.proposalId,/^changeset:/u);
 }else{assert.equal(row.command,'history.undo');assert.equal(row.tasks,null);}
}
export function verifyPhaseJournal(folder,n){
 const path=join(folder,'phases.jsonl'),rows=journalRows(path),starts=new Map(),ends=new Map();
 for(const row of rows){if(row.kind==='start'){assert.equal(row.id,starts.size);assert(!starts.has(row.id));starts.set(row.id,row);}else{assert(!ends.has(row.id));assert(starts.has(row.id));const s=starts.get(row.id);for(const k of ['channel','command','startedMs'])assert.deepEqual(row[k],s[k]);verifyPhaseEnd(row);ends.set(row.id,row);}}
 assert.equal(starts.size,ends.size);const endRows=[...ends.values()],proposals=endRows.filter(r=>r.command==='change.propose'),undos=endRows.filter(r=>r.command==='history.undo'),lists=endRows.filter(r=>!r.command);
 assert.equal(proposals.length,n);assert.equal(undos.length,n);assert(lists.length>=1);assert.equal(new Set(proposals.map(r=>r.proposalId)).size,n);assert.equal(new Set(proposals.map(r=>r.tasks.records[0].requestId)).size,n);
 const close=readJson(join(folder,'phase-close.json'));assert.equal(close.status,'CLOSED');assert.equal(close.calls,ends.size);assert.equal(close.phaseBytes,Buffer.byteLength(readFileSync(path)));
 return {proposals:proposals.length,undos:undos.length,lists:lists.length,completeCalls:ends.size,phaseBytes:close.phaseBytes};
}
function verify(matrixPath){
 const matrix=readJson(matrixPath),pilot=matrix.mode==='PILOT',n=pilot?24:864;
 assert.equal(matrix.status,pilot?'COLLECTED_LONG_SESSION_PILOT_REQUIRES_REVIEW':'COLLECTED_LONG_SESSION_DIAGNOSTIC_REQUIRES_REVIEW');assert.deepEqual(matrix.changedInputs,[]);assert.equal(matrix.cells.length,1);
 for(const[p,h]of Object.entries({...matrix.bindings,...matrix.artifacts}))assert.equal(hashFile(p),h,p);
 const cell=matrix.cells[0];assert.equal(hashFile(cell.result),cell.sha256);const row=readJson(cell.result),folder=dirname(cell.result);assert.equal(row.status,'PASS');assert.equal(row.applicationExit.code,0);assert.equal(row.forcedCleanup,false);assert.equal(row.projectClose.ok,true);assert.equal(row.actions.length,n*7);assert.equal(row.transactions.length,n);assert.equal(row.undos.length,n);
 assert.equal(row.observerClose.calls,0);assert.equal(row.observerClose.persistedBytes,0);assert.equal(row.deliveryAfter.sequence,n);assert(!existsSync(join(folder,'observer-error.json')));
 for(const key of ['actions','transactions','undos'])assert.deepEqual(journalRows(join(folder,key+'.jsonl')),row[key]);
 const key=r=>[r.phase,r.batch,r.cycle,r.ordinal,r.slot].join('/'),transactions=new Map(row.transactions.map(t=>[key(t),t])),undos=new Map(row.undos.map(t=>[key(t),t]));assert.equal(transactions.size,n);assert.equal(undos.size,n);
 const stack=[],stages=new Map();let current=row.initial,forward=0,undone=0;
 for(const a of row.actions){assert.equal(a.status,'PASS');assert.deepEqual(a.ipc,[]);const t=a.timing;assert.equal(t.error,'');assert.equal(t.visibility,'visible');assert(t.settledMs>=t.startedMs&&t.firstAnimationFrameMs>=t.settledMs&&t.secondAnimationFrameMs>=t.firstAnimationFrameMs);assert(t.resultGeometry.fullyVisible&&t.resultGeometry.hit);if(a.spec.button)assert(t.buttonGeometry.fullyVisible&&t.buttonGeometry.hit);
  const id=key(a),transaction=transactions.get(id);assert(transaction);
  if(a.spec.kind==='undo'){assert.equal(stages.get(id),6);assert.equal(stack.pop(),id);assert.deepEqual(current,transaction.after);current=transaction.before;assert.deepEqual(undos.get(id).restored,current);assert.equal(t.receipt.changed,true);assert.equal(t.consoleAfter.split('\n').at(-1),'[change] '+t.receipt.message);stages.set(id,7);undone++;continue;}
  const kinds=['propose','metadata','metadata-confirm','file','file-confirm','approve'],step=stages.get(id)??0;assert.equal(a.spec.kind,kinds[step]);assert.deepEqual(current,transaction.before);stages.set(id,step+1);
  if(step===0){assert.deepEqual(t.reply.value,transaction.proposal);assert.equal(transaction.proposal.status,'awaitingApproval');assert.equal(transaction.proposal.approval,null);assert.deepEqual(a.spec.input.operations,[transaction.op]);}
  if(step===5){for(const ref of [transaction.storedProposal,transaction.transactionReceipt])assert.equal(hashFile(ref.path),ref.sha256);verifyStoredAuthoringReceipt(transaction,readJson(transaction.storedProposal.path),readJson(transaction.transactionReceipt.path));current=transaction.after;stack.push(id);forward++;}
 }
 assert.equal(forward,n);assert.equal(undone,n);assert.deepEqual(stack,[]);assert.deepEqual(current,row.initial);assert([...stages.values()].every(s=>s===7));
 const root=join(folder,'project'),actual=Object.fromEntries(r17SourceFiles(root).map(p=>[relative(root,p).replaceAll('\\','/'),hashFile(p)]));assert.deepEqual(actual,row.initial);
 const audit=journalRows(join(root,'.aigame/audit.jsonl'));for(const t of row.transactions){for(const action of ['changeset.propose','changeset.approve','changeset.apply']){const records=audit.filter(e=>e.changeId===t.proposal.id&&e.action===action&&e.status==='ok'&&e.proposalHash===t.proposal.proposalHash);assert.equal(records.length,1);if(action==='changeset.apply')assert.equal(records[0].approvalAuthority.kind,'human');}}
 const phases=verifyPhaseJournal(folder,n),proposalEnds=journalRows(join(folder,'phases.jsonl')).filter(r=>r.kind==='end'&&r.command==='change.propose');assert.deepEqual(proposalEnds.map(r=>r.proposalId),row.transactions.map(t=>t.proposal.id));
 const snapshotWork=verifyHistorySnapshotObservation(folder,n),channels=journalRows(join(folder,'channels.jsonl')),starts=channels.filter(r=>r.kind==='start');assert(Number.isInteger(row.refreshStart)&&Number.isInteger(row.refreshEnd)&&row.refreshEnd>row.refreshStart);const ordinary=starts.filter(r=>r.id>=row.refreshStart&&r.id<row.refreshEnd),selected=ordinary.filter(r=>r.channel==='studio:changeset:read-selected');assert.equal(ordinary.filter(r=>r.channel==='studio:changeset:list').length,0);assert(selected.length>=n);for(const r of selected){assert.equal(r.selection.projectRoot,root);assert(r.selection.ids.length>=1&&r.selection.ids.length<=64);assert.equal(new Set(r.selection.ids).size,r.selection.ids.length);assert(r.selection.ids.every(id=>row.transactions.some(t=>t.proposal.id===id)));}assert.equal(row.incremental.fullReads,0);assert.equal(row.incremental.selectedReads,selected.length);
 const deliveries=journalRows(join(folder,'renderer-delivery.jsonl'));assert(deliveries.length>=n);
 return{status:pilot?'SCOPED_LONG_SESSION_PILOT_VERIFIED':'SCOPED_LONG_SESSION_DIAGNOSTIC_VERIFIED',matrix:{path:resolve(matrixPath),sha256:hashFile(matrixPath)},verifier:{path:resolve(process.argv[1]),sha256:hashFile(process.argv[1])},snapshotVerifier:{path:resolve('scripts/engine/verify-r17-history-snapshot-observation.mjs'),sha256:hashFile('scripts/engine/verify-r17-history-snapshot-observation.mjs')},coverage:{cells:1,forward,verifiedUndos:undone,actions:row.actions.length,requiredSkips:0},snapshotWork,incremental:row.incremental,phases,sourceRestored:true,normalClose:true,qualification:'NOT_RUN',formalAdmission:false};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){const path=resolve(process.argv[2]),result=verify(path),out=join(dirname(path),'verified.json');writeFileSync(out,JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify({verified:out,...result}));}

