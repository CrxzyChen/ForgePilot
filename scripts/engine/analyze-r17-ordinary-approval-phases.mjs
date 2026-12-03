import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {hashFile,readJson} from './evidence.ts';
import {journalRows} from './verify-r17-review-tail-session.mjs';
const ref=p=>({path:resolve(p),sha256:hashFile(p)});
const bound=r=>assert.deepEqual(ref(r.path),r);
const path=resolve(process.argv[2]),verified=readJson(path);
assert(['SCOPED_ORDINARY_APPROVAL_PHASE_PILOT_VERIFIED','SCOPED_ORDINARY_APPROVAL_PHASE_DIAGNOSTIC_VERIFIED'].includes(verified.status));
bound(verified.matrix);bound(verified.verifier);
const matrix=readJson(verified.matrix.path),cellRef=matrix.cells[0];bound({path:cellRef.result,sha256:cellRef.sha256});
const cell=readJson(cellRef.result),folder=dirname(cellRef.result);
const journals=['phases.jsonl','review-phases.jsonl'].map(name=>join(folder,name));
for(const journal of journals){const matches=Object.entries(matrix.artifacts).filter(([p])=>resolve(p)===resolve(journal));assert.equal(matches.length,1);assert.equal(hashFile(journal),matches[0][1]);}
const phaseRows=journalRows(journals[0]),proposalStarts=new Map(phaseRows.filter(r=>r.kind==='start').map(r=>[r.id,r]));
const proposals=phaseRows.filter(r=>r.kind==='end'&&r.command==='change.propose');
const review=journalRows(journals[1]),reviewStarts=new Map(review.filter(r=>r.kind==='start').map(r=>[r.id,r]));
const approvals=review.filter(r=>r.kind==='end'&&r.method==='approve');
const n=verified.coverage.forward;assert.equal(proposals.length,n);assert.equal(approvals.length,n);
const byProposal=new Map(proposals.map(r=>[r.proposalId,r]));assert.equal(byProposal.size,n);
const key=a=>[a.phase,a.batch,a.cycle,a.ordinal,a.slot,a.spec.kind].join('/');
const actions=new Map(cell.actions.map(a=>[key(a),a]));assert.equal(actions.size,cell.actions.length);
const actionFor=(t,kind)=>actions.get([t.phase,t.batch,t.cycle,t.ordinal,t.slot,kind].join('/'));
const samples=[],usedApprovals=new Set();
const coordinates=t=>Object.fromEntries(['phase','batch','cycle','ordinal','slot'].map(k=>[k,t[k]]));
for(const transaction of cell.transactions){
 const proposal=byProposal.get(transaction.proposal.id),proposed=actionFor(transaction,'propose');assert(proposal&&proposed);
 const p=proposed.timing,start=proposalStarts.get(proposal.id);assert(start&&start.command==='change.propose');
 assert(Number.isFinite(start.timeOrigin));assert(start.timeOrigin+start.startedMs>=p.rendererTimeOrigin+p.startedMs-1);
 assert(start.timeOrigin+proposal.endedMs<=p.rendererTimeOrigin+p.settledMs+1);
 samples.push({...coordinates(transaction),kind:'propose',proposalId:transaction.proposal.id,
  metrics:{rendererSecondFrameMs:p.secondAnimationFrameMs-p.startedMs,handlerMs:proposal.endedMs-proposal.startedMs},
  callerPhases:proposal.phases,tasks:proposal.tasks});
 const action=actionFor(transaction,'approve'),t=action.timing,lower=t.rendererTimeOrigin+t.startedMs,upper=t.rendererTimeOrigin+t.settledMs;
 const matches=approvals.filter(e=>{const s=reviewStarts.get(e.id);return s.timeOrigin+s.startedMs>=lower-1&&s.timeOrigin+e.observation.endedMs<=upper+1;});
 assert.equal(matches.length,1);const end=matches[0];assert(!usedApprovals.has(end.id));usedApprovals.add(end.id);
 const o=end.observation,prep=o.records.find(r=>r.method==='prepareChangeSetApproval'),domain=o.records.find(r=>r.method==='approveAsync');
 assert(prep&&domain);assert.equal(end.approvalProcesses.records.length,1);const process=end.approvalProcesses.records[0];
 assert.equal(process.changeId,transaction.proposal.id);assert.equal(process.proposalHash,transaction.proposal.proposalHash);
 const time=kind=>{const events=process.events.filter(e=>e.kind===kind);assert.equal(events.length,1);return events[0].receivedInMainMs;};
 const partition={beforeSendMs:time('send-entry')-prep.startedMs,sendToBuildingReceiptMs:time('progress')-time('send-entry'),
  buildingToResultReceiptMs:time('result')-time('progress'),resultToCloseReceiptMs:time('close')-time('result'),
  closeToPreparedReturnMs:prep.endedMs-time('close')};
 const preparationMs=prep.endedMs-prep.startedMs;assert(Object.values(partition).every(v=>Number.isFinite(v)&&v>=0));
 assert(Math.abs(Object.values(partition).reduce((a,b)=>a+b,0)-preparationMs)<1e-6);
 const beforePreparationMs=prep.startedMs-domain.startedMs,afterPreparationMs=domain.endedMs-prep.endedMs;
 assert(beforePreparationMs>=0&&afterPreparationMs>=0);
 samples.push({...coordinates(transaction),kind:'approve',proposalId:transaction.proposal.id,reviewCallId:end.id,
  metrics:{rendererSecondFrameMs:t.secondAnimationFrameMs-t.startedMs,handlerMs:o.endedMs-o.startedMs,
   domainMs:domain.endedMs-domain.startedMs,preparationMs,beforePreparationMs,afterPreparationMs,...partition},
  process,methods:o.records});
}
assert.equal(samples.length,n*2);assert.equal(usedApprovals.size,n);
const distribution=values=>{const v=values.toSorted((a,b)=>a-b);assert(v.every(x=>Number.isFinite(x)&&x>=0));return{n:v.length,p50:v[Math.ceil(v.length*.5)-1],p95:v[Math.ceil(v.length*.95)-1],max:v.at(-1),aboveReference:v.filter(x=>x>1000).length};};
const groups=[];
for(const phase of matrix.mode==='PILOT'?['pilot']:['warm','measured'])for(const kind of ['propose','approve'])for(let slot=0;slot<8;slot++){
 const selected=samples.filter(s=>s.phase===phase&&s.kind===kind&&s.slot===slot);assert.equal(selected.length,phase==='pilot'?3:phase==='warm'?8:100);
 groups.push({phase,kind,slot,metrics:Object.fromEntries(Object.keys(selected[0].metrics).map(k=>[k,distribution(selected.map(s=>s.metrics[k]))]))});
}
const out=mkdtempSync(join(resolve('artifacts/engine-functional/r17-ordinary-approval-phases'),'analysis-')),target=join(out,'record.json');
const report={status:'SCOPED_ORDINARY_APPROVAL_PHASE_INTERVALS_RECONCILED',verification:ref(path),analyzer:ref(process.argv[1]),
 journals:journals.map(ref),preset:cell.preset,coverage:verified.coverage,samples,groups,
 aboveReferenceSamples:samples.filter(s=>s.metrics.rendererSecondFrameMs>1000),qualification:'NOT_RUN',formalAdmission:false,
 limits:['Approval preparation is partitioned into adjacent main-clock intervals; nested method/caller intervals must not be added.',
  'Send starts after spawn; building/result events are main-process receipt times, not worker execution boundaries or CPU/disk cost.',
  'Proposal caller/service/worker snapshots keep their separate origins. No cross-process timestamp subtraction.',
  'Instrumented fresh sessions cannot prove the cause or repair of historical tails. Pilot distributions do not qualify latency.']};
writeFileSync(target,JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({analysis:ref(target),preset:cell.preset,samples:samples.length,groups:groups.length,aboveReferenceSamples:report.aboveReferenceSamples.length}));
