import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { hashFile } from '../engine/evidence.ts';

const evidence: Record<string, [string, number]> = {
  delivery: ['artifacts/engine-functional/R16/public-audio2-delivery/run-lrLBbZ/result.json', 6],
  playerWindow: ['artifacts/engine-functional/R16/ordinary-audio2-loopback/run-VXedZy/result.json', 5],
  studioWindow: ['artifacts/engine-functional/R16/ordinary-studio-audio2-window/run-pum5Pk/result.json', 2],
  studioJourney: ['artifacts/engine-functional/R16/studio-audio-journey-capture/run-O4M66n/result.json', 1],
  studioSignal: ['artifacts/engine-functional/r16-studio-audio-signal-analysis/run-jph2f4ce/result.json', 15],
  playerJourney: ['artifacts/engine-functional/R16/player-audio-cursor-journey-capture/run-ZuzhR0/result.json', 1],
  playerSignal: ['artifacts/engine-functional/r16-player-audio-signal-analysis/run-55pt372v/result.json', 15],
  playerClocks: ['artifacts/engine-functional/r16-player-audio-control-clocks/run-j9dw1v9b/result.json', 9],
  stall: ['artifacts/engine-functional/N06/audio-render-stall/run-dHzrFo/result.json', 1],
  stallSignal: ['artifacts/engine-product/N06/render-stall-signal-5ggeqtu3/result.json', 3],
  concurrency: ['artifacts/engine-functional/N06/audio-concurrency-window/run-xR9WBK/result.json', 2],
  output: ['artifacts/engine-functional/R16/audio2-output/run-3ysd3L/result.json', 11],
  device: ['artifacts/engine-functional/R16/audio2-device/run-1E6vyC/result.json', 9],
  process: ['artifacts/engine-functional/N06/ui-process-admission/run-95U2j9/result.json', 7],
};
const hashes: Record<string, string> = {}, cases: Record<string, string[]> = {};
const read = (p: string) => JSON.parse(readFileSync(p, 'utf8'));
const proof = Object.fromEntries(Object.entries(evidence).map(([name, [path, count]]) => {
  const r = read(path);
  assert.equal(r.status, 'PASS', name); assert.equal(r.cases.length, count, name);
  assert(r.cases.every((c: {status: string}) => c.status === 'PASS'));
  for (const field of ['failures', 'skips', 'changedInputs']) if (r[field]) assert.deepEqual(r[field], [], name + ':' + field);
  for (const [p, h] of Object.entries({ ...r.hashes, ...r.artifactHashes }) as [string,string][]) {
    assert.equal(hashFile(p), h, p); hashes[p] = h;
  }
  hashes[path] = hashFile(path); cases[name] = r.cases.map((c: {id: string}) => c.id);
  return [name, r];
}));
const window = proof.studioWindow.cases[0].details;
assert.equal(window.cases.length, 5); assert(window.cases.every((c: {status:string})=>c.status==='PASS'));
const rawWindow = read(window.result);
assert.equal(rawWindow.stages.length, 12);
assert.deepEqual(rawWindow.errors, []);
const listening = 'artifacts/engine-product/N06/listening-xrqs_7i0/result.json';
assert.equal(read(listening).status, 'PREPARED_NOT_LISTENED');
const preserved = [
  'artifacts/engine-functional/R16/ordinary-studio-audio2-window/run-NZbp6m/result.json',
  'artifacts/engine-functional/R16/studio-audio-journey-capture/run-VATK3S/result.json',
  'artifacts/engine-functional/r16-studio-audio-journey/run-eLSHTV/baseline-inputs/result.json',
  'artifacts/engine-functional/N06/ui-process-admission/run-WvdjKC/result.json',
  'artifacts/engine-product/N06/render-stall-signal-lko3rzkx/result.json',
  'artifacts/engine-functional/r16-studio-audio-control-clocks/run-0apsgui2/result.json',
];
const contracts = ['N06-VOICES-BUSES-DEVICES', 'N06-UI-PROCESS-ADMISSION', 'N06-AUDIO-CONCURRENCY', 'N06-AUDIO-RENDER-STALL'].map(n=>'docs/development/contracts/'+n+'.md');
for (const p of [import.meta.filename, listening, ...preserved, ...contracts]) hashes[p] = hashFile(p);
const out = mkdtempSync('artifacts/engine-product/N06/audio-progress-');
const resultPath = join(out,'result.json');
writeFileSync(resultPath, JSON.stringify({ identity:'engine-audio-progress/1', task:'N06-01', status:'PARTIAL',
  acceptedCriteria:['N06-01-A1','N06-01-A3'], pendingCriteria:['N06-01-A2'],
  evidence:Object.fromEntries(Object.entries(evidence).map(([k,[p]])=>[k,p])), caseCoverage:cases,
  ordinaryStudioCases:5, ordinaryStudioPcmStages:12, listening,
  preservedFailures:preserved, hashes, qualification:'NOT_RUN',
  limitations:[
    'Actual listening remains pending. Numerical PCM and state checks do not complete A2.',
    'One actual default endpoint; a second physical endpoint remains owner-deferred.',
    'The captured synchronous UI spawn stall is fixed by worker ownership. This is not proof that every historical startup failure had the same cause or N08 stability qualification.',
    'The historical Studio immediate-start clock assertion remains FAIL against the existing 20 ms scheduled cohort; it is not waived or represented as passing.',
    'A 400 ms deliberate renderer stall preserves an actual 250 ms endpoint window and start counts. It is not ordinary input-latency qualification.',
  ],
}, null, 2)+'\n');
const planPath='docs/development/ENGINE-PLAN.json';
const plan=read(planPath);
const task=plan.milestones.flatMap((m:{tasks:Array<{id:string}>})=>m.tasks).find((t:{id:string})=>t.id==='N06-01');
task.status='IMPLEMENTING';task.evidence=[resultPath,...contracts];
for(const criterion of task.acceptance){
  criterion.status=criterion.id==='N06-01-A2'?'NOT_RUN':'PASS';
  criterion.evidence=criterion.id==='N06-01-A2'?[resultPath,listening]:[resultPath];
}
writeFileSync(planPath,JSON.stringify(plan,null,2)+'\n');
console.log(JSON.stringify({out,status:'PARTIAL',acceptedCriteria:['N06-01-A1','N06-01-A3'],listening:'PENDING_USER'}));
