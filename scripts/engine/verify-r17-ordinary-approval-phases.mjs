// Reuse original business/review assertions, then independently join ordinary process evidence.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {hashFile,readJson} from './evidence.ts';
import {walk} from '../r10/architecture-inventory.ts';
import {journalRows} from './verify-r17-review-tail-session.mjs';
const ref=p=>({path:resolve(p),sha256:hashFile(p)});
const bound=r=>assert.deepEqual(ref(r.path),r);
const profilePath=resolve('docs/testing/R17-ORDINARY-APPROVAL-PHASES-v1.json'),profile=readJson(profilePath);
const base=resolve('artifacts/engine-functional/r17-ordinary-approval-phases');

if(process.argv[2]==='admit'){
 const paths=process.argv.slice(3,6).map(p=>resolve(p)),controlsPath=resolve(process.argv[6]);assert.equal(paths.length,3);
 const controls=readJson(controlsPath);assert.equal(controls.status,'PASS');assert.equal(controls.cases.length,13);assert.deepEqual(controls.failures,[]);assert.deepEqual(controls.skips,[]);for(const r of controls.bindings)bound(r);
 const matrices=[];
 for(const [index,path]of paths.entries()){
  const report=readJson(path);assert.equal(report.status,'SCOPED_ORDINARY_APPROVAL_PHASE_PILOT_VERIFIED');bound(report.verifier);assert.equal(report.verifier.path,resolve(process.argv[1]));bound(report.matrix);
  assert.equal(report.coverage.approvalProcesses,24);assert.equal(report.coverage.verifiedUndos,24);assert.equal(report.coverage.requiredSkips,0);
  const matrix=readJson(report.matrix.path);assert.deepEqual(matrix.profile,ref(profilePath));assert.equal(matrix.cells[0].preset,profile.presets[index]);
  assert.equal(matrix.status,'COLLECTED_LONG_SESSION_PILOT_REQUIRES_REVIEW');assert.deepEqual(matrix.changedInputs,[]);
  for(const [p,h]of Object.entries({...matrix.bindings,...matrix.artifacts}))assert.equal(hashFile(p),h,p);
  if(matrices.length)for(const key of ['prepared','bindings','hardware','versions'])assert.deepEqual(matrix[key],matrices[0][key]);
  matrices.push(matrix);
 }
 const out=mkdtempSync(join(base,'pilot-admission-')),path=join(out,'record.json');
 const report={status:'SCOPED_ORDINARY_APPROVAL_PHASE_ALL_PILOTS_VERIFIED',profile:ref(profilePath),verifier:ref(process.argv[1]),controls:ref(controlsPath),pilots:paths.map(ref),coverage:{cells:3,forward:72,verifiedUndos:72,actions:504,approvalProcesses:72,requiredSkips:0},qualification:'NOT_RUN',formalAdmission:false};
 writeFileSync(path,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({admission:ref(path),coverage:report.coverage}));
}else{
 const path=resolve(process.argv[2]),matrix=readJson(path);assert.deepEqual(matrix.profile,ref(profilePath));assert.equal(matrix.identity,profile.identity);
 assert.equal(matrix.cells.length,1);assert(profile.presets.includes(matrix.cells[0].preset));
 const original=spawnSync(process.execPath,['--experimental-strip-types','scripts/engine/verify-r17-review-tail-phases.mjs',path],{encoding:'utf8',windowsHide:true});
 assert.equal(original.status,0,original.stdout+original.stderr);
 const oldPath=join(dirname(path),'review-verified.json'),verified=readJson(oldPath),n=verified.coverage.forward;
 assert.equal(n,matrix.mode==='PILOT'?24:864);
 const folder=dirname(matrix.cells[0].result),cell=readJson(matrix.cells[0].result);
 const rows=journalRows(join(folder,'review-phases.jsonl')).filter(r=>r.kind==='end');
 const approvals=rows.filter(r=>r.method==='approve');assert.equal(approvals.length,n);
 for(const [index,row]of approvals.entries()){
  const transaction=cell.transactions[index],observation=row.observation;
  const preparation=observation.records.filter(r=>r.method==='prepareChangeSetApproval');assert.equal(preparation.length,1);
  assert.equal(observation.records.filter(r=>r.method==='prepareAnimationApproval'||r.method==='createPreviewRegistry').length,0);
  const domain=observation.records.find(r=>r.method==='approveAsync');assert(domain);const prep=preparation[0];
  assert(prep.startedMs>=domain.startedMs&&prep.endedMs<=domain.endedMs);assert.equal(prep.status,'SUCCEEDED');
  const observed=row.approvalProcesses;assert.equal(observed.complete,true);assert.equal(observed.retiredEarly,false);assert.equal(observed.droppedRecords,0);
  assert.equal(observed.clock,'main-process-monotonic-receipt-time');assert.equal(observed.spawnTimeMeasured,false);assert.equal(observed.workerInternalTimeMeasured,false);
  assert.equal(observed.records.length,1);const process=observed.records[0];assert.equal(process.id,0);
  assert.equal(process.identityValid,true);assert.equal(process.protocolValid,true);assert.equal(process.sendStatus,'RETURNED');assert.equal(process.droppedEvents,0);
  assert(Number.isSafeInteger(process.pid)&&process.pid>0);assert.match(process.requestId,/^[a-zA-Z0-9_-]{1,128}$/u);
  assert.equal(process.changeId,transaction.proposal.id);assert.equal(process.proposalHash,transaction.proposal.proposalHash);
  const events=process.events;assert.equal(events.length,6);
  for(const kind of ['send-entry','send-return','progress','result','exit','close'])assert.equal(events.filter(e=>e.kind===kind).length,1);
  const at=kind=>events.find(e=>e.kind===kind),position=kind=>events.findIndex(e=>e.kind===kind);
  for(const [i,e]of events.entries()){assert(Number.isFinite(e.receivedInMainMs));assert(e.receivedInMainMs>=prep.startedMs&&e.receivedInMainMs<=prep.endedMs);if(i)assert(e.receivedInMainMs>=events[i-1].receivedInMainMs);}
  for(const [first,second]of [['send-entry','send-return'],['send-return','progress'],['progress','result'],['result','close'],['exit','close']])assert(position(first)<position(second));
  assert.equal(at('progress').phase,'building');const result=at('result');assert.equal(result.identityMatched,true);
  assert.equal(result.requestId,process.requestId);assert.equal(result.changeId,transaction.proposal.id);assert.equal(result.proposalHash,transaction.proposal.proposalHash);
  for(const kind of ['exit','close']){assert.equal(at(kind).code,0);assert.equal(at(kind).signal,null);}
  assert(observed.startedMs<=observation.startedMs&&observed.endedMs>=observation.endedMs);
 }
 for(const row of rows.filter(r=>r.method!=='approve'))assert.equal(row.approvalProcesses,null);
 const declared=Object.keys(matrix.artifacts).map(p=>resolve(p)).sort();
 const derived=new Set(['result.json','verified.json','review-verified.json','approval-verified.json'].map(name=>join(dirname(path),name)));
 const actual=walk(dirname(path)).map(p=>resolve(p)).filter(p=>!derived.has(p)).sort();assert.deepEqual(actual,declared);
 const report={status:matrix.mode==='PILOT'?'SCOPED_ORDINARY_APPROVAL_PHASE_PILOT_VERIFIED':'SCOPED_ORDINARY_APPROVAL_PHASE_DIAGNOSTIC_VERIFIED',
  matrix:ref(path),originalVerification:ref(oldPath),verifier:ref(process.argv[1]),coverage:{...verified.coverage,ordinaryPreparations:n,approvalProcesses:n,exactProcessIdentityJoins:n,normalApprovalProcessCloses:n},
  sourceRestored:true,normalClose:true,qualification:'NOT_RUN',formalAdmission:false,
  limits:['Existing original source/authority/transaction/review/undo/lifecycle assertions remain intact.','Process events use main receipt times; no process creation or worker module/handler timing is inferred.','Explicit instrumentation does not establish performance qualification or explain historical outliers.']};
 const output=join(dirname(path),'approval-verified.json');writeFileSync(output,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({verification:ref(output),status:report.status,coverage:report.coverage}));
}
