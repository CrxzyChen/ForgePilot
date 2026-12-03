import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {hashFile,readJson} from './evidence.ts';
import {referenceMachine} from './reference-machine.ts';

const ref=p=>({path:resolve(p),sha256:hashFile(p)});
const bound=r=>assert.deepEqual(ref(r.path),r);

export function admitCapturePairRemainder({prefixPath,originalProfile,pilotPath,revisionPath,actorPath}){
  assert(prefixPath,'An independently verified completed prefix is required');
  const policyPath=resolve('docs/testing/R17-CAPTURE-PAIR-REMAINDER-EXECUTION-v1.json');
  const policy=readJson(policyPath),reusePath=resolve(policy.reuseContract),reuse=readJson(reusePath);
  const prefix=readJson(prefixPath),originalPath=resolve(reuse.originalMatrix),original=readJson(originalPath);
  assert.equal(prefix.identity,'r17-capture-pair-completed-prefix/1');
  assert.equal(prefix.status,'SCOPED_COMPLETED_PREFIX_VERIFIED_FULL_COLLECTION_INCOMPLETE');
  assert.equal(prefix.remainingSessions,6);assert(prefix.originalEvidenceUnchanged);
  assert.equal(prefix.qualification,'NOT_RUN');assert.equal(prefix.formalAdmission,false);
  for(const r of prefix.inputs)bound(r);
  for(const p of [reusePath,originalPath,resolve(reuse.interruptionAudit),resolve(policy.prefixVerifier),resolve(reuse.originalVerifier.path)]){
    assert(prefix.inputs.some(r=>resolve(r.path)===p));
  }
  assert.equal(prefix.bindingCount,7715);assert.equal(prefix.coverage.cells,12);
  assert.equal(prefix.coverage.forward,10368);assert.equal(prefix.coverage.verifiedUndos,10368);
  assert.equal(prefix.coverage.actions,72576);assert.equal(prefix.coverage.measuredGroups,672);
  assert.equal(prefix.coverage.requiredSkips,0);assert.equal(prefix.sourcePairs.length,6);
  assert.equal(prefix.cells.length,12);assert.equal(prefix.distributions.length,1344);
  assert.equal(prefix.pairedDescriptiveMetrics.length,2112);
  assert.deepEqual(prefix.cells.map(c=>c.result),original.cells.map(c=>({path:c.result,sha256:c.sha256})));
  for(const c of prefix.cells)bound(c.result);
  for(const[p,h]of Object.entries(original.bindings))assert.equal(hashFile(p),h,p);
  assert.deepEqual(original.profile,ref(originalProfile));
  assert.deepEqual(original.prerequisite.pilot,ref(pilotPath));
  assert.deepEqual(original.prerequisite.productRevision,ref(revisionPath));
  const interruption=readJson(reuse.interruptionAudit);bound(interruption.originalMatrix);
  assert.equal(interruption.status,'INTERRUPTED_BATCH_PRESERVED_INPUTS_UNCHANGED');
  assert.deepEqual(interruption.changedInputs,[]);assert.equal(interruption.actualExitCode,null);
  assert.equal(hashFile(reuse.originalActor.path),reuse.originalActor.sha256);
  assert.equal(resolve(actorPath),resolve(policy.actor));
  const originalSource=readFileSync(policy.originalActor,'utf8'),currentSource=readFileSync(actorPath,'utf8');
  const loop=source=>{
    const begin=source.indexOf('for(const {preset,repetition,captureMode} of jobs){');
    const end=source.indexOf('\nconst successStatus=',begin);
    assert(begin>=0&&end>begin);return source.slice(begin,end);
  };
  assert.equal(loop(currentSource),loop(originalSource),'Per-session actor loop changed');
  assert.deepEqual(policy.schedule,['3-2d-common','3-2d-full','3-3d-common','3-3d-full','3-mixed-common','3-mixed-full']);
  const hardware=referenceMachine();assert.equal(hardware.id,original.hardware.id,'Reference machine identity changed');
  return {identity:policy.identity,policy:ref(policyPath),reuseContract:ref(reusePath),prefix:ref(prefixPath),
    originalMatrix:ref(originalPath),interruption:ref(reuse.interruptionAudit),originalActor:ref(policy.originalActor),
    admission:ref('scripts/engine/r17-capture-pair-recovery-admission.mjs'),observedUtc:new Date().toISOString(),hardware,
    schedule:policy.schedule,scope:'Six fresh sessions after an interrupted batch. No claim of one uninterrupted18-session driver or identical transient OS/cache state.',
    qualification:'NOT_RUN',formalAdmission:false};
}
