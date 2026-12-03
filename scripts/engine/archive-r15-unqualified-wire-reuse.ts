import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {hashFile,runEngineGate} from './evidence.ts';
const production='studio/presentation/native-controller-wire.ts',beforePath='artifacts/engine-functional/R15/studio-controller-wire-reuse-before/run-AMGPUz/result.json';
const before=JSON.parse(readFileSync(beforePath,'utf8')),snapshot=join(dirname(beforePath),before.sourceSnapshots[production]);
assert.equal(hashFile(snapshot),before.hashes[production]);
const result=await runEngineGate('R15','r15-render-animation/1','studio-controller-wire-reuse-rejected','BASELINE',[{id:'preserve-correctness-and-both-paired-cost-reports-default-three-input-failures-no-stable-endpoint-benefit',run(){
 const path='artifacts/engine-functional/R15/controller-studio-input-pixel/run-SzB1sQ/result.json',r=JSON.parse(readFileSync(path,'utf8'));assert.equal(r.status,'PASS');const m=r.cases[0].details.measurements;assert.equal(m.filter((r:any)=>r.inputBudget==='FAIL').length,3);
 return{path,measurements:m,decision:'REMOVE_FROM_DEFAULT_NO_STABLE_MEASURED_ENDPOINT_BENEFIT',candidateSourceHash:hashFile(production),restoreSourceHash:before.hashes[production]};
}}],[production,'scripts/engine/check-r15-studio-controller-wire-reuse.ts','docs/design/R15-STUDIO-CONTROLLER-WIRE-REUSE-CONTRACT.json',beforePath,snapshot,'artifacts/engine-functional/R15/studio-controller-wire-reuse/run-HJjNsY/result.json','artifacts/engine-functional/R15/studio-controller-wire-reuse/run-769YqN/result.json','artifacts/engine-functional/R15/controller-studio-input-pixel/run-SzB1sQ/result.json']);
assert.equal(result.report.status,'PASS');
writeFileSync(production,readFileSync(snapshot));assert.equal(hashFile(production),before.hashes[production]);
writeFileSync(join(result.output,'restoration.json'),JSON.stringify({production,snapshot,sha256:hashFile(production),candidateRecovery:join(result.output,result.report.sourceSnapshots[production]),onlyThisCandidateSourceRestored:true},null,2)+'\n');
