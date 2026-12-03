import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {hashFile,readJson} from './evidence.ts';
import {journalRows} from './verify-r17-review-full-session.mjs';
const verificationPath=resolve(process.argv[2]),verification=readJson(verificationPath);
assert(['SCOPED_REVIEW_FULL_PILOT_VERIFIED','SCOPED_REVIEW_FULL_DIAGNOSTIC_VERIFIED'].includes(verification.status));
assert.equal(hashFile(verification.matrix.path),verification.matrix.sha256);
const matrix=readJson(verification.matrix.path),cell=readJson(matrix.cells[0].result),folder=dirname(matrix.cells[0].result);
const journalPath=join(folder,'review-phases.jsonl'),journal=journalRows(journalPath),starts=new Map(journal.filter(r=>r.kind==='start').map(r=>[r.id,r])),ends=journal.filter(r=>r.kind==='end');
const captureRows=journalRows(join(folder,'ipc.jsonl')),captureStarts=new Map(captureRows.filter(r=>r.kind==='start').map(r=>[r.id,r])),captureEnds=captureRows.filter(r=>r.kind==='end');
const samples=[];
for(const a of cell.actions.filter(a=>['file','approve'].includes(a.spec.kind))){
 const t=a.timing,lower=t.rendererTimeOrigin+t.startedMs,upper=t.rendererTimeOrigin+t.settledMs;
 for(const method of a.spec.kind==='file'?['readFile']:['complete','approve']){
  const matches=ends.filter(e=>{const s=starts.get(e.id);return e.method===method&&s.timeOrigin+s.startedMs>=lower-1&&s.timeOrigin+e.observation.endedMs<=upper+1;});assert.equal(matches.length,1);
  const e=matches[0],o=e.observation;
  const full=captureEnds.filter(end=>{const start=captureStarts.get(end.id);return start.channel==='studio:changeset:review-action'&&start.args[0]===method&&end.startedMs<=e.detail.startedMs&&end.endedMs>=e.detail.endedMs;});assert.equal(full.length,1);const capture=full[0];
  samples.push({phase:a.phase,batch:a.batch,cycle:a.cycle,ordinal:a.ordinal,slot:a.slot,actionKind:a.spec.kind,method,reviewCallId:e.id,
   utc:new Date(lower).toISOString(),rendererSecondFrameMs:t.secondAnimationFrameMs-t.startedMs,
   handlerMs:o.endedMs-o.startedMs,
   methods:o.records.map(r=>({id:r.id,parentId:r.parentId,method:r.method,ms:r.endedMs-r.startedMs})),
   detail:e.detail.records,capture:{id:capture.id,handlerMs:capture.endedMs-capture.startedMs,observerMs:capture.observerEndedMs-capture.observerStartedMs,bytes:capture.bytes,addedBytes:capture.addedBytes},
   callerPhases:e.phases?.records.map(r=>({id:r.id,parentId:r.parentId,phase:r.phase,ms:r.durationMs}))??null});
 }
}
assert.equal(samples.length,verification.coverage.reviewCalls);
const distribution=values=>{const sorted=values.toSorted((a,b)=>a-b);return{count:sorted.length,min:sorted[0],p50:sorted[Math.ceil(sorted.length*.5)-1],p95:sorted[Math.ceil(sorted.length*.95)-1],max:sorted.at(-1)};};
const groups=[];
for(const phase of [...new Set(samples.map(s=>s.phase))])for(const method of ['readFile','complete','approve'])for(let slot=0;slot<8;slot++){
 const subset=samples.filter(s=>s.phase===phase&&s.method===method&&s.slot===slot);assert(subset.length);
 const stages=[...new Set(subset.flatMap(s=>s.methods.map(r=>r.method)))];
 groups.push({phase,method,slot,handlerMs:distribution(subset.map(s=>s.handlerMs)),rendererSecondFrameMs:distribution(subset.map(s=>s.rendererSecondFrameMs)),
  stages:stages.map(stage=>({method:stage,invocations:distribution(subset.flatMap(s=>s.methods.filter(r=>r.method===stage).map(r=>r.ms)))}))});
}
const detailGroups=[];
for(const phase of [...new Set(samples.map(s=>s.phase))])for(const method of ['readFile','complete','approve'])for(let slot=0;slot<8;slot++){const subset=samples.filter(s=>s.phase===phase&&s.method===method&&s.slot===slot);const names=[...new Set(subset.flatMap(s=>s.detail.map(r=>r.phase)))];detailGroups.push({phase,method,slot,captureObserverMs:distribution(subset.map(s=>s.capture.observerMs)),phases:names.map(name=>({name,clock:'main-monotonic',ms:distribution(subset.flatMap(s=>s.detail.filter(r=>r.phase===name).map(r=>r.endedMs-r.startedMs)))})),...(method==='readFile'?{workerClock:'independent-worker-monotonic',workerModuleMs:distribution(subset.map(s=>s.detail.find(r=>r.worker).worker.snapshot.moduleEndMs)),workerHandlerMs:distribution(subset.map(s=>{const w=s.detail.find(r=>r.worker).worker.snapshot;return w.handlerEndMs-w.handlerStartMs;}))}:{})});}
const report={detailGroups,status:'SCOPED_INSTRUMENTED_FULL_REVIEW_LIFECYCLE_ANALYZED',verification:{path:verificationPath,sha256:hashFile(verificationPath)},journal:{path:journalPath,sha256:hashFile(journalPath)},analyzer:{path:resolve(process.argv[1]),sha256:hashFile(process.argv[1])},coverage:verification.coverage,groups,samples,
 aboveReferenceSamples:samples.filter(s=>s.rendererSecondFrameMs>1000),
 limits:['Inclusive method and caller intervals overlap; do not sum parent and child durations.','Complete and approve share one renderer action interval; they are not independent slow actions.','Fresh instrumented full-mode timings do not establish cause or repair of historical full-capture tails; worker and main clocks have different origins.','Fingerprint, source copy, candidate snapshot and cleanup are observed wall spans; they do not independently establish CPU, I/O or scheduling cause.'],qualification:'NOT_RUN',formalAdmission:false};
const output=join(dirname(verificationPath),'review-analysis.json');writeFileSync(output,JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({analysis:output,samples:samples.length,groups:groups.length,aboveReferenceSamples:report.aboveReferenceSamples.length,slowestHandler:samples.toSorted((a,b)=>b.handlerMs-a.handlerMs).slice(0,5).map(({phase,method,slot,ordinal,handlerMs,rendererSecondFrameMs})=>({phase,method,slot,ordinal,handlerMs,rendererSecondFrameMs}))}));
