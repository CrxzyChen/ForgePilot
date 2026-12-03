import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {hashFile,runEngineGate} from './evidence.ts';
const beforePath='artifacts/engine-functional/R15/studio-controller-completion-poll-before/run-1g1PRA/result.json',before=JSON.parse(readFileSync(beforePath,'utf8'));
const paths=['studio/electron/renderer/EngineViewport.tsx','studio/electron/renderer/webgl3d-renderer.ts','scripts/fixtures/controller-viewport-capture.ts'];
const snapshots=paths.map(p=>join(dirname(beforePath),before.sourceSnapshots[p]));for(let i=0;i<paths.length;i++)assert.equal(hashFile(snapshots[i]!),before.hashes[paths[i]!]);
const result=await runEngineGate('R15','r15-render-animation/1','studio-controller-completion-poll-rejected','BASELINE',[{id:'original-correctness-now-pass-default-three-numeric-input-failures-no-stable-benefit',run(){
 const path='artifacts/engine-functional/R15/controller-studio-input-pixel/run-8GyhFE/result.json',r=JSON.parse(readFileSync(path,'utf8'));assert.equal(r.status,'PASS');const m=r.cases[0].details.measurements;assert.equal(m.filter((r:any)=>r.inputBudget==='FAIL').length,3);
 return{path,measurements:m,construction:'artifacts/engine-functional/R15/studio-controller-completion-poll/run-UjNXdR/result.json',decision:'REMOVE_FROM_DEFAULT_NO_MEASURED_ENDPOINT_IMPROVEMENT'};
}}],['scripts/engine/archive-r15-unqualified-completion-poll.ts',...paths,...snapshots,beforePath,'scripts/engine/check-r15-studio-controller-completion-poll.ts','docs/design/R15-STUDIO-CONTROLLER-COMPLETION-POLL-CONTRACT.json','docs/design/R15-STUDIO-COMPLETION-COMPOSED-CAPTURE-ADDENDUM.json','artifacts/engine-functional/R15/studio-controller-prewarm/run-Fa6nmA/result.json','artifacts/engine-functional/R15/studio-controller-completion-poll/run-N2yv7O/result.json','artifacts/engine-functional/R15/studio-controller-completion-poll/run-x5L7Mx/result.json','artifacts/engine-functional/R15/studio-controller-completion-poll/run-UjNXdR/result.json','artifacts/engine-functional/R15/controller-studio-input-pixel/run-8GyhFE/result.json']);
assert.equal(result.report.status,'PASS');const restoration=[];
for(let i=0;i<paths.length;i++){writeFileSync(paths[i]!,readFileSync(snapshots[i]!));assert.equal(hashFile(paths[i]!),before.hashes[paths[i]!]);restoration.push({path:paths[i],snapshot:snapshots[i],sha256:hashFile(paths[i]!),candidate:join(result.output,result.report.sourceSnapshots[paths[i]!])});}
writeFileSync(join(result.output,'restoration.json'),JSON.stringify({restoration,onlyTheseCandidateSourcesRestored:true},null,2)+'\n');
