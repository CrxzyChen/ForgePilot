import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {hashFile,runEngineGate} from './evidence.ts';
import contract from '../../docs/design/R15-CONTROLLER-STUDIO-SKIN-SUBMISSION-CONTRACT.json' with {type:'json'};
const before=JSON.parse(readFileSync(contract.before,'utf8')),diagnostic=JSON.parse(readFileSync(contract.diagnostic,'utf8'));
await runEngineGate('R15','r15-render-animation/1','controller-studio-submission-before','BASELINE',[
 {id:'actual-normal-source7-long-window-failure-and-private-output-acquisition-work-frozen-before-batch-state-implementation',run(){
  assert.equal(before.status,'PASS');assert.deepEqual(before.changedInputs,[]);assert.deepEqual(before.failures,[]);assert.deepEqual(before.skips,[]);
  for(const hashes of [before.hashes,before.artifactHashes])for(const[file,hash]of Object.entries(hashes))assert.equal(hashFile(file),hash,'Stale '+file);
  const measurements=before.cases[0].details.measurements;assert.equal(measurements.length,3);
  for(const m of measurements){assert.equal(m.actualCommittedTicks,720);assert.equal(m.observations.length,2);
   assert.equal(m.observations[0].cpuBudget,'FAIL');assert.equal(m.observations[1].gpuBudget,'PASS');}
  assert.equal(diagnostic.status,'MEASURED_DIAGNOSTIC_NOT_ACCEPTANCE');assert(diagnostic.subcosts.selected_output_acquire>40);
  return{before:contract.before,diagnostic:contract.diagnostic,measurements,thirdRunIsolation:'NOT_QUALIFIED_OVERLAPPING_DIAGNOSTIC',originalBudgets:{cpu:16.7,gpu:8},fullReadbackStillRequired:true};
 }}
],['scripts/engine/check-r15-controller-studio-submission-baseline.ts','docs/design/R15-CONTROLLER-STUDIO-SKIN-SUBMISSION-CONTRACT.json',contract.before,contract.diagnostic,
 ...Object.keys(before.hashes)],()=>[contract.before,contract.diagnostic,...Object.keys(before.artifactHashes)]);
