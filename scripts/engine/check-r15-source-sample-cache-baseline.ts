import assert from'node:assert/strict';import{readFileSync}from'node:fs';import{runEngineGate,hashFile}from'./evidence.ts';
const measured='artifacts/engine-functional/R15/controller-runtime-process/run-GKKV5W/result.json';
await runEngineGate('R15','r15-render-animation/1','source-sample-cache-before','BASELINE',[{id:'actual-default-single-tick-cpu-failure-and-repeated-immutable-clip-samples',run(){
 const r=JSON.parse(readFileSync(measured,'utf8'));assert.equal(r.status,'FAIL');assert.equal(r.failures.length,1);assert.deepEqual(r.changedInputs,[]);assert.deepEqual(r.skips,[]);
 for(const p of ['crates/animation/src/controller_pose.rs','crates/animation/src/animation_instance.rs','target/release/game-runtime.exe'])assert.equal(hashFile(p),r.hashes[p],p);
 const s=readFileSync('crates/animation/src/controller_pose.rs','utf8');assert(s.includes('Ok(clip.sample(local)?.1)'));assert(!s.includes('SourceSampleCache'));
 return {measured,ordinaryBatch1:[8.28125,7.421875,7.5],budget:8,scope:'Immutable actual full-run failure; workload and budget unchanged.'};
}}],['scripts/engine/check-r15-source-sample-cache-baseline.ts','docs/design/R15-SOURCE-SAMPLE-CACHE-CONTRACT.json','crates/animation/src/controller_pose.rs','crates/animation/src/animation_instance.rs',measured,'target/release/game-runtime.exe']);
