import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {hashFile,runEngineGate} from './evidence.ts';
import contract from '../../docs/design/R15-CONTROLLER-STUDIO-SKIN-CANDIDATE-CONTRACT.json' with {type:'json'};
const r=JSON.parse(readFileSync(contract.priorProof,'utf8')),d=JSON.parse(readFileSync(contract.diagnostic,'utf8'));
await runEngineGate('R15','r15-render-animation/1','controller-studio-candidate-before','BASELINE',[
 {id:'actual-owned-state-batch-still-requeries-every-created-output-and-frozen-driver-cost-before-owned-candidate-path',run(){
  assert.equal(r.status,'PASS');assert.deepEqual(r.changedInputs,[]);assert.deepEqual(r.skips,[]);assert.deepEqual(r.failures,[]);
  for(const[p,h]of Object.entries({...r.hashes,...r.artifactHashes}))assert.equal(hashFile(p),h,'Stale '+p);
  assert.equal(r.cases[0].details.cases.length,13);assert(d.subcosts.selected_output_acquire>16.7);assert(d.methods.isBuffer>5);assert(d.methods.getBufferParameter>5);
  return{priorProof:contract.priorProof,diagnostic:contract.diagnostic,source:r.hashes,originalQueries:r.cases[0].details.individualQueries,batchQueries:r.cases[0].details.batchQueries,formalP82_02:'NOT_RUN'};
 }}
],['scripts/engine/check-r15-controller-studio-candidate-baseline.ts','docs/design/R15-CONTROLLER-STUDIO-SKIN-CANDIDATE-CONTRACT.json',contract.priorProof,contract.diagnostic,...Object.keys(r.hashes)],()=>[contract.priorProof,contract.diagnostic,...Object.keys(r.artifactHashes)]);
