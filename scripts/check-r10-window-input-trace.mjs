import assert from 'node:assert/strict';
import {readFileSync,writeFileSync}from'node:fs';
import {join,resolve}from'node:path';
import {createHash}from'node:crypto';
const root=resolve(process.argv[2]);
const hash=p=>createHash('sha256').update(readFileSync(p)).digest('hex');
const read=p=>JSON.parse(readFileSync(join(root,p)));
const sources=read('source-hashes.json');
for(const[p,h]of Object.entries(sources))assert.equal(hash(p),h,p);
assert.equal(read('exit.json').code,0);
const all=readFileSync(join(root,'stderr.txt'),'utf8').split(/\r?\n/)
  .filter(s=>s.startsWith('{')).map(s=>JSON.parse(s));
const trace=all.filter(r=>r.kind==='native-window-input-trace/1').sort((a,b)=>a.sequence-b.sequence);
assert(trace.length>0&&trace.length<=16384);
trace.forEach((r,i)=>{
  assert.equal(r.sequence,i);assert.notEqual(r.stage,'trace-truncated');
  assert(Number.isSafeInteger(r.atMicros)&&r.atMicros>=0);
  if(i)assert(r.atMicros>=trace[i-1].atMicros);
});
assert.equal(trace[0].stage,'configured');
assert.equal(trace[0].details.paused,true);
assert.equal(trace.at(-1).stage,'window-loop-ended');
const decisions=trace.filter(r=>r.stage==='input-decision');
assert.deepEqual(decisions.map(r=>[r.details.action,r.details.value,r.details.accepted]),
  [['input:move',1,true],['input:move',0,true]]);
assert.deepEqual(decisions.map(r=>r.details.receipt.sequence),[1,2]);
const keys=trace.filter(r=>r.stage==='key-received'&&r.details.physicalKey==='KeyD');
assert.deepEqual(keys.map(r=>r.details.pressed),[true,false]);
keys.forEach((r,i)=>assert(r.atMicros<=decisions[i].atMicros));
const committed=trace.filter(r=>r.stage==='inputs-committed').flatMap(r=>
  r.details.sequences.map(sequence=>({sequence,tick:r.tick,atMicros:r.atMicros})));
assert.deepEqual(committed.map(r=>r.sequence),[1,2]);
assert(committed.every(r=>r.tick===1));
const frame=trace.find(r=>r.stage==='present-submitted'&&r.details.appliedInputs===2);
assert(frame);assert(frame.atMicros>=committed[1].atMicros);
assert.equal(frame.details.visibility,'NOT_MEASURED');
const done=trace.find(r=>r.stage==='cancel-completed');
assert(done);assert.equal(done.details.cancel.status,'completed');
const debug=all.find(r=>r.kind==='native-debug-observation/1'&&r.reason==='cancel-completed');
assert(debug);assert.equal(debug.tick,2);
assert.equal(debug.inputAudit.accepted,2);assert.equal(debug.inputAudit.applied,2);
assert.equal(debug.inputAudit.cancelled,0);assert.equal(debug.inputAudit.rejected,0);
assert.equal(debug.inputAudit.truncatedEvents,0);
const actor=debug.presentation.payload.drawables.find(d=>d.objectId==='fixture:object-0');
assert.deepEqual(actor.transform2d.position,[2,0]);
const result={status:'TRACE_CORRECTNESS_PASS',qualification:'NOT_RUN',
  scope:'One paused Windows-key journey, two manual steps and cancellation. Shared-clock order, input commit and actual present submission only; not input-to-visible, slow-hold or performance qualification.',
  rows:trace.length,inputs:2,finalTick:debug.tick,actorPosition:actor.transform2d.position,
  sourceInputs:Object.keys(sources).length,sourceHashesVerified:true,
  evidenceHashes:Object.fromEntries(['stderr.txt','stdout.txt','exit.json','source-hashes.json'].map(p=>[p,hash(join(root,p))]))};
writeFileSync(join(root,'result.json'),JSON.stringify(result,null,2));
console.log(JSON.stringify({status:result.status,root,rows:trace.length}));
