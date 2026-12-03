import assert from 'node:assert/strict';
import {join,resolve,dirname,relative} from 'node:path';
import {writeFileSync} from 'node:fs';
import {hashFile,readJson} from './evidence.ts';
import {journalRows,verifyPhaseJournal} from './verify-r17-workbench-long-session-phases.mjs';
import {verifyStoredAuthoringReceipt} from './r17-authoring-stored-receipt.mjs';
import {r17SourceFiles} from './r17-authoring-fixture-v5.ts';
const paths=process.argv.slice(2).map(p=>resolve(p));assert.equal(paths.length,1);
const archived=readJson("artifacts/engine-functional/r17-incremental-changeset-refresh/before/sources.json");
const restoredBindings=[];
const cells=[];
for(const path of paths){
 const matrix=readJson(path);assert.equal(matrix.stage,'baseline');assert.equal(matrix.identity,'r17-authoring-history-refresh/1');assert.equal(matrix.status,'COLLECTED_HISTORY_REFRESH_REQUIRES_REVIEW');assert.deepEqual(matrix.changedInputs,[]);assert.equal(matrix.cells.length,1);
 for(const[p,h]of Object.entries({...matrix.bindings,...matrix.artifacts})){if(hashFile(p)===h)continue;const r=archived[relative(process.cwd(),resolve(p)).replaceAll('\\','/')];assert(r&&r.sha256===h,p);assert.equal(hashFile(r.path),h,p);restoredBindings.push({original:p,...r});}
 const cell=matrix.cells[0],row=readJson(cell.result),folder=dirname(cell.result),root=join(folder,'project');assert.equal(hashFile(cell.result),cell.sha256);assert.equal(row.status,'PASS');assert.equal(row.actions.length,56);assert.equal(row.transactions.length,8);assert.equal(row.undos.length,8);assert.equal(row.retainedHistoryUnchanged,true);assert.equal(row.projectClose.ok,true);assert.equal(row.forcedCleanup,false);assert.deepEqual(row.applicationExit,{code:0,signal:null});assert.equal(row.cleanupError,undefined);
 let state=row.initial;const stack=[];
 for(const t of row.transactions){assert.deepEqual(t.before,state);assert.equal(t.proposal.status,'awaitingApproval');assert.equal(t.proposal.approval,null);for(const ref of [t.storedProposal,t.transactionReceipt])assert.equal(hashFile(ref.path),ref.sha256);verifyStoredAuthoringReceipt(t,readJson(t.storedProposal.path),readJson(t.transactionReceipt.path));state=t.after;stack.push(t);}
 for(const u of row.undos){const t=stack.pop();assert.equal(u.slot,t.slot);assert.deepEqual(state,t.after);assert.deepEqual(u.restored,t.before);state=t.before;}
 assert.deepEqual(stack,[]);assert.deepEqual(state,row.initial);assert.deepEqual(Object.fromEntries(r17SourceFiles(root).map(p=>[relative(root,p).replaceAll('\\','/'),hashFile(p)])),row.initial);
 for(const[p,h]of Object.entries(matrix.historyFiles).filter(([p])=>p.startsWith('.aigame/local/changes/')||p.startsWith('.aigame/local/transaction-receipts/')))assert.equal(hashFile(join(root,p)),h,p);
 const audit=journalRows(join(root,'.aigame/audit.jsonl'));for(const t of row.transactions)for(const kind of ['changeset.propose','changeset.approve','changeset.apply']){const es=audit.filter(e=>e.action===kind&&e.changeId===t.proposal.id&&e.status==='ok'&&e.proposalHash===t.proposal.proposalHash);assert.equal(es.length,1);if(kind==='changeset.apply')assert.equal(es[0].approvalAuthority.kind,'human');}
 for(const k of ['actions','transactions','undos'])assert.deepEqual(journalRows(join(folder,k+'.jsonl')),row[k]);
 for(const a of row.actions){assert.equal(a.status,'PASS');assert.deepEqual(a.ipc,[]);const t=a.timing;assert.equal(t.error,'');assert.equal(t.visibility,'visible');assert(t.secondAnimationFrameMs>=t.firstAnimationFrameMs&&t.firstAnimationFrameMs>=t.settledMs&&t.settledMs>=t.startedMs);assert(t.resultGeometry.fullyVisible&&t.resultGeometry.hit);if(a.spec.button)assert(t.buttonGeometry.fullyVisible&&t.buttonGeometry.hit);if(a.cpu)assert.equal(hashFile(a.cpu.path),a.cpu.sha256);}
 assert.equal(row.actions.filter(a=>a.cpu).length,16);assert.equal(row.deliveryAfter.sequence,8);const phases=verifyPhaseJournal(folder,8);
 const channels=journalRows(join(folder,'channels.jsonl')),starts=channels.filter(r=>r.kind==='start'),ends=channels.filter(r=>r.kind==='end');assert.equal(starts.length,ends.length);assert.equal(new Set(ends.map(r=>r.id)).size,starts.length);assert(ends.every(e=>starts.some(s=>s.id===e.id&&s.channel===e.channel&&s.startedMs===e.startedMs)));assert(ends.every(e=>!e.threw));
 const first=starts.find(r=>r.channel==='studio:changeset:propose'),lastUndo=ends.filter(r=>r.channel==='studio:workspace:execute').at(-1);assert(first&&lastUndo);const ordinaryFullReads=starts.filter(r=>r.channel==='studio:changeset:list'&&r.startedMs>=first.startedMs&&r.startedMs<=lastUndo.endedMs).length;assert(ordinaryFullReads>=8);
 const close=readJson(join(folder,'channels-close.json'));assert.equal(close.calls,starts.length);
 cells.push({ordinaryFullReads,historySize:matrix.historySize,matrix:{path,sha256:hashFile(path)},phases,forward:8,undo:8,actions:56,retainedHistoryFiles:Object.keys(matrix.historyFiles).filter(p=>p.startsWith('.aigame/local/changes/')||p.startsWith('.aigame/local/transaction-receipts/')).length});
}
assert.deepEqual(cells.map(c=>c.historySize).sort((a,b)=>a-b),[864]);
const result={status:'SCOPED_INCREMENTAL_REFRESH_FAILURE_BASELINE_VERIFIED',restoredBindings,cells,verifier:{path:resolve(process.argv[1]),sha256:hashFile(process.argv[1])},coverage:{cells:1,forward:8,undo:8,actions:56,requiredSkips:0},qualification:'NOT_RUN',formalAdmission:false};
const out=resolve('artifacts/engine-functional/r17-incremental-changeset-refresh/baseline-verified.json');writeFileSync(out,JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify({verified:out,coverage:result.coverage}));

