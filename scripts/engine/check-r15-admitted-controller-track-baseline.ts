import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runEngineGate,hashFile} from './evidence.ts';
const measured='artifacts/engine-functional/R15/controller-runtime-process/run-ETzESy/result.json';
const raw='artifacts/engine-functional/r15-controller-runtime-process/run-kFcQJn/measurement-1-0-false.json';
await runEngineGate('R15','r15-render-animation/1','admitted-controller-track-before','BASELINE',[{id:'full-source7-normal-release-process-budget-failure-and-immutable-key-rescan',run(){
 const r=JSON.parse(readFileSync(measured,'utf8'));assert.equal(r.status,'FAIL');assert.equal(r.failures.length,1);assert.deepEqual(r.skips,[]);assert.deepEqual(r.changedInputs,[]);
 for(const p of ['crates/animation/src/controller_pose.rs','crates/animation/src/animation_sampling.rs','crates/animation/src/animation_instance.rs','target/release/game-runtime.exe'])assert.equal(hashFile(p),r.hashes[p],p);
 assert.equal(hashFile(raw),r.artifactHashes[raw.replaceAll('/','\\').startsWith('D:')?raw:'D:\\game-creator\\'+raw.replaceAll('/','\\')]);
 const m=JSON.parse(readFileSync(raw,'utf8'));assert.equal(m.committedTicks,720);assert.equal(m.processCpuBudget,'FAIL');assert(m.meanProcessCpuMsPerTick>8);assert.equal(m.peakRssBudget,'PASS');assert.equal(m.processAfterClose,'ABSENT');
 const source=readFileSync('crates/animation/src/animation_sampling.rs','utf8');assert(source.includes('for (index, key) in keys.iter().enumerate()'));assert(!source.includes('AdmittedTrack'));
 return {measured,raw,meanCpu:m.meanProcessCpuMsPerTick,originalChecks:'Every immutable key revisited by each sample; retained baseline and original sampler.',qualification:'NOT_RUN'};
}}],['scripts/engine/check-r15-admitted-controller-track-baseline.ts','docs/design/R15-ADMITTED-CONTROLLER-TRACK-CONTRACT.json','crates/animation/src/controller_pose.rs','crates/animation/src/animation_sampling.rs','crates/animation/src/animation_instance.rs',measured,raw,'target/release/game-runtime.exe']);
