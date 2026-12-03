/** Validate actual gate receipts in addition to the unchanged PNG analyser. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {hashFile} from '../engine/evidence.ts';
import {inputPublicationGate} from './input-publication-gate.mjs';
const rawPath=resolve(process.argv[2]),folder=dirname(rawPath),read=p=>JSON.parse(readFileSync(p,'utf8'));
const raw=read(rawPath),pixelPath=join(folder,'input-latency-analysis.json'),pixel=read(pixelPath),ledgerPath=join(folder,'ledger.json'),ledger=read(ledgerPath).report;
assert.equal(pixel.status,'COLLECTION_VALIDATED');assert.equal(pixel.negativeControls.length,5);
for(const [path,digest]of Object.entries(pixel.hashes))assert.equal(hashFile(path),digest,path);
function validate(r){
 assert.equal(r.status,'PASS');assert.equal(r.inputs.length,120);
 const rows=[];
 for(const row of r.inputs){
  const gate=row.publicationGate;assert(gate&&Array.isArray(gate.polls)&&gate.polls.length>0&&gate.polls.length<=256);
  assert(row.startedAt<=row.ackedAt&&row.ackedAt<=gate.startedAt&&gate.startedAt<=gate.readyAt);
  assert(gate.readyAt<=row.attempts[0].startedAt&&row.attempts[0].startedAt-row.startedAt<2000);
  const expected={...r.inputEntry.expected,auditId:row.ack.auditId,sequence:row.ack.inputSequence,ackTick:row.ack.tick};
  let previous=gate.startedAt;
  for(const [index,poll]of gate.polls.entries()){
   assert(Number.isFinite(poll.observedAt)&&previous<=poll.observedAt&&poll.observedAt<=gate.readyAt);previous=poll.observedAt;
   assert.deepEqual(poll.result,inputPublicationGate(poll.sampled,expected));
   assert.equal(poll.result.ready,index===gate.polls.length-1);
  }
  const final=gate.polls.at(-1).result;
  assert(final.commitTick>row.ack.tick&&final.renderTick>=final.commitTick&&final.commitTick<=ledger.afterTick);
  assert(Number(row.after.renderTick)>=final.renderTick&&row.after.tick>=final.commitTick);
  assert.equal(row.upperBoundMs,row.accepted.completedAt-row.startedAt);
  rows.push({index:row.index,sequence:expected.sequence,commitTick:final.commitTick,firstObservedRenderTick:final.renderTick,
   polls:gate.polls.length,gateWaitMs:gate.readyAt-gate.startedAt,inputToMetadataMs:gate.readyAt-row.startedAt,
   firstCaptureMs:row.attempts[0].completedAt-row.attempts[0].startedAt,attempts:row.attempts.length,upperBoundMs:row.upperBoundMs});
 }
 return rows;
}
const rows=validate(raw),negative=[];
for(const [name,mutate]of [
 ['missing-gate',r=>delete r.inputs[0].publicationGate],
 ['missing-ready-receipt',r=>r.inputs[0].publicationGate.polls.pop()],
 ['capture-before-ready',r=>r.inputs[0].attempts[0].startedAt=r.inputs[0].publicationGate.readyAt-1],
 ['stale-observed-session',r=>r.inputs[0].publicationGate.polls.at(-1).sampled.sessionId='other'],
 ['commit-not-after-ack',r=>r.inputs[0].publicationGate.polls.at(-1).sampled.commit.tick=r.inputs[0].ack.tick],
 ['future-input-sequence',r=>r.inputs[0].publicationGate.polls.at(-1).sampled.commit.sequence++],
 ['false-ready',r=>r.inputs[0].publicationGate.polls.at(-1).sampled.renderTick='0'],
 ['poll-after-ready',r=>r.inputs[0].publicationGate.polls.at(-1).observedAt=r.inputs[0].publicationGate.readyAt+1],
 ]){const changed=structuredClone(raw);mutate(changed);assert.throws(()=>validate(changed));negative.push(name);}
function stats(key){const values=rows.map(r=>r[key]).sort((a,b)=>a-b);return{samples:values.length,total:values.reduce((s,v)=>s+v,0),p50:(values[59]+values[60])/2,p95:values[113],max:values.at(-1)};}
const paths=[rawPath,pixelPath,ledgerPath,import.meta.filename,resolve('scripts/engine-product/input-publication-gate.mjs'),resolve('docs/development/contracts/N08-INPUT-PUBLICATION-GATE.json')];
const result={identity:'n08-input-publication-gate-analysis/1',status:'FULL120_METADATA_ADMISSION_AND_REAL_PIXELS_VERIFIED',qualification:'NOT_RUN',
 raw:rawPath,pixelAnalysis:pixelPath,budget:pixel.budget,rows,statistics:Object.fromEntries(['polls','gateWaitMs','inputToMetadataMs','firstCaptureMs','attempts','upperBoundMs'].map(k=>[k,stats(k)])),
 negativeControls:negative,originalPixelControls:pixel.negativeControls,hashes:{...pixel.hashes,...Object.fromEntries(paths.map(p=>[p,hashFile(p)]))},
 limitations:['Metadata admits only the first PNG attempt; original actualPNG colours remain required for all120inputs.',
  'All waiting and capture costs remain in original input-start upperbound. No subtraction or reset of clock.',
  'Measurement-method refinement only; no production renderer speedup or physicalscanout claim.']};
const out=join(folder,'input-publication-gate-analysis.json');writeFileSync(out,JSON.stringify(result,null,2),{flag:'wx'});
console.log(JSON.stringify({path:out,status:result.status,statistics:result.statistics,negativeControls:negative}));
