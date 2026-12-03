import assert from 'node:assert/strict';
import {verifyHistorySnapshotObservation} from './verify-r17-history-snapshot-observation.mjs';
import {join,resolve,dirname,relative} from 'node:path';
import {writeFileSync} from 'node:fs';
import {hashFile,readJson} from './evidence.ts';
import {journalRows} from './verify-r17-workbench-long-session-phases.mjs';
import {verifyPhaseJournal} from './verify-r17-incremental-refresh-phases.mjs';
import {verifyStoredAuthoringReceipt} from './r17-authoring-stored-receipt.mjs';
import {r17SourceFiles} from './r17-authoring-fixture-v5.ts';
const paths=process.argv.slice(2).map(p=>resolve(p));assert.equal(paths.length,2);
const cells=[];
for(const path of paths){
 const matrix=readJson(path);assert.equal(matrix.identity,'r17-history-snapshot-journey/1');assert.equal(matrix.stage,'candidate');assert.equal(matrix.status,'COLLECTED_HISTORY_REFRESH_REQUIRES_REVIEW');assert.deepEqual(matrix.changedInputs,[]);assert.equal(matrix.cells.length,1);
 for(const p of ['docs/testing/R17-HISTORY-SNAPSHOT-SHARED-OBSERVATION-v1.json','docs/testing/R17-HISTORY-SNAPSHOT-WORK-v1.json','docs/testing/R17-INCREMENTAL-CHANGESET-REFRESH-v1.json','docs/testing/R17-INCREMENTAL-CHANGESET-WATCH-EVENT-CORRECTION-v1.json','docs/testing/R17-INCREMENTAL-CHANGESET-WATCH-SCOPE-v1.json'])assert.equal(matrix.bindings[p],hashFile(p));
 for(const[p,h]of Object.entries({...matrix.bindings,...matrix.artifacts}))assert.equal(hashFile(p),h,p);
 const cell=matrix.cells[0],row=readJson(cell.result),folder=dirname(cell.result),root=join(folder,'project');assert.equal(hashFile(cell.result),cell.sha256);assert.equal(row.status,'PASS');assert.equal(row.actions.length,56);assert.equal(row.transactions.length,8);assert.equal(row.undos.length,8);assert.equal(row.retainedHistoryUnchanged,true);assert.equal(row.projectClose.ok,true);assert.equal(row.forcedCleanup,false);assert.deepEqual(row.applicationExit,{code:0,signal:null});assert.equal(row.cleanupError,undefined);
 let state=row.initial;const stack=[];
 for(const t of row.transactions){assert.deepEqual(t.before,state);assert.equal(t.proposal.status,'awaitingApproval');assert.equal(t.proposal.approval,null);for(const ref of [t.storedProposal,t.transactionReceipt])assert.equal(hashFile(ref.path),ref.sha256);verifyStoredAuthoringReceipt(t,readJson(t.storedProposal.path),readJson(t.transactionReceipt.path));state=t.after;stack.push(t);}
 for(const u of row.undos){const t=stack.pop();assert.equal(u.slot,t.slot);assert.deepEqual(state,t.after);assert.deepEqual(u.restored,t.before);state=t.before;}
 assert.deepEqual(stack,[]);assert.deepEqual(state,row.initial);assert.deepEqual(Object.fromEntries(r17SourceFiles(root).map(p=>[relative(root,p).replaceAll('\\','/'),hashFile(p)])),row.initial);
 for(const[p,h]of Object.entries(matrix.historyFiles).filter(([p])=>p.startsWith('.aigame/local/changes/')||p.startsWith('.aigame/local/transaction-receipts/')))assert.equal(hashFile(join(root,p)),h,p);
 const audit=journalRows(join(root,'.aigame/audit.jsonl'));for(const t of row.transactions)for(const kind of ['changeset.propose','changeset.approve','changeset.apply']){const es=audit.filter(e=>e.action===kind&&e.changeId===t.proposal.id&&e.status==='ok'&&e.proposalHash===t.proposal.proposalHash);assert.equal(es.length,1);if(kind==='changeset.apply')assert.equal(es[0].approvalAuthority.kind,'human');}
 for(const k of ['actions','transactions','undos'])assert.deepEqual(journalRows(join(folder,k+'.jsonl')),row[k]);
 for(const a of row.actions){assert.equal(a.status,'PASS');assert.deepEqual(a.ipc,[]);const t=a.timing;assert.equal(t.error,'');assert.equal(t.visibility,'visible');assert(t.secondAnimationFrameMs>=t.firstAnimationFrameMs&&t.firstAnimationFrameMs>=t.settledMs&&t.settledMs>=t.startedMs);assert(t.resultGeometry.fullyVisible&&t.resultGeometry.hit);if(a.spec.button)assert(t.buttonGeometry.fullyVisible&&t.buttonGeometry.hit);if(a.cpu)assert.equal(hashFile(a.cpu.path),a.cpu.sha256);}
 for(let slot=0;slot<8;slot++)assert.deepEqual(row.actions.filter(a=>a.slot===slot).map(a=>a.spec.kind),['propose','metadata','metadata-confirm','file','file-confirm','approve','undo']);
 assert.equal(row.actions.filter(a=>a.cpu).length,16);assert.equal(row.deliveryAfter.sequence,8);const phases=verifyPhaseJournal(folder,8);
 const snapshotWork=verifyHistorySnapshotObservation(folder,8);
 const channels=journalRows(join(folder,'channels.jsonl')),starts=channels.filter(r=>r.kind==='start'),ends=channels.filter(r=>r.kind==='end');assert.equal(starts.length,ends.length);assert.equal(new Set(ends.map(r=>r.id)).size,starts.length);assert(ends.every(e=>starts.some(s=>s.id===e.id&&s.channel===e.channel&&s.startedMs===e.startedMs)));assert(ends.every(e=>!e.threw));
 assert.equal(row.incremental.externalSameSizeSameMtime,true);assert.equal(row.incremental.deletedVisible,true);assert.equal(row.incremental.restoredVisible,true);assert.equal(row.incremental.staleProject,'WORKSPACE_CHANGED');assert.equal(row.incremental.cardCount,matrix.historySize+8);
 assert(Number.isInteger(row.refreshStart)&&Number.isInteger(row.refreshEnd)&&row.refreshEnd>row.refreshStart);assert(starts.some(r=>r.id<row.refreshStart&&r.channel==='studio:changeset:list'));
 const work=starts.filter(r=>r.id>=row.refreshStart&&r.id<row.refreshEnd);assert.equal(work.filter(r=>r.channel==='studio:changeset:list').length,0);assert.equal(row.incremental.journeyFullReads,0);
 const selected=work.filter(r=>r.channel==='studio:changeset:read-selected');assert(selected.length>=8);assert.deepEqual(selected.map(r=>r.selection),row.incremental.journeySelectedReads);
 for(const s of selected){assert.equal(s.selection.projectRoot,root);assert(s.selection.ids.length>=1&&s.selection.ids.length<=64);assert.equal(new Set(s.selection.ids).size,s.selection.ids.length);assert(s.selection.ids.every(id=>row.transactions.some(t=>t.proposal.id===id)));}
 const close=readJson(join(folder,'channels-close.json'));assert.equal(close.calls,starts.length);
 cells.push({snapshotWork,historySize:matrix.historySize,matrix:{path,sha256:hashFile(path)},phases,forward:8,undo:8,actions:56,retainedHistoryFiles:Object.keys(matrix.historyFiles).filter(p=>p.startsWith('.aigame/local/changes/')||p.startsWith('.aigame/local/transaction-receipts/')).length});
}
assert.deepEqual(cells.map(c=>c.historySize).sort((a,b)=>a-b),[0,864]);
const result={status:'SCOPED_HISTORY_SINGLE_SNAPSHOT_JOURNEY_VERIFIED',cells,verifier:{path:resolve(process.argv[1]),sha256:hashFile(process.argv[1])},snapshotVerifier:{path:resolve('scripts/engine/verify-r17-history-snapshot-observation.mjs'),sha256:hashFile('scripts/engine/verify-r17-history-snapshot-observation.mjs')},coverage:{cells:2,forward:16,undo:16,actions:112,requiredSkips:0},qualification:'NOT_RUN',formalAdmission:false};
const out=join(dirname(paths[1]),'verified-pair.json');writeFileSync(out,JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify({verified:out,coverage:result.coverage}));

