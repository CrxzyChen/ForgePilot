import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {hashFile,readJson} from './evidence.ts';
import {journalRows} from './verify-r17-review-tail-session.mjs';
const path=resolve(process.argv[2]),matrix=readJson(path),folder=dirname(matrix.cells[0].result);
// Reuse all original source, transaction, geometry, lifecycle, proposal and undo assertions.
const original=spawnSync(process.execPath,['--experimental-strip-types','scripts/engine/verify-r17-review-tail-session.mjs',path],{encoding:'utf8',windowsHide:true});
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
const result={status:matrix.mode==='PILOT'?'SCOPED_REVIEW_TAIL_PILOT_VERIFIED':'SCOPED_REVIEW_TAIL_DIAGNOSTIC_VERIFIED',matrix:{path,sha256:hashFile(path)},originalVerification:{path:join(dirname(path),'verified.json'),sha256:hashFile(join(dirname(path),'verified.json'))},verifier:{path:resolve(process.argv[1]),sha256:hashFile(process.argv[1])},coverage:{...verified.coverage,reviewCalls:ends.size,exactActionJoins:used.size},qualification:'NOT_RUN',formalAdmission:false};
const output=join(dirname(path),'review-verified.json');writeFileSync(output,JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify({verified:output,...result}));
