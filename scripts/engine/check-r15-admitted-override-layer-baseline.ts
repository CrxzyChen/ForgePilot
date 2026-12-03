import assert from'node:assert/strict';import{readFileSync}from'node:fs';import{runEngineGate,hashFile}from'./evidence.ts';
const measured='artifacts/engine-functional/R15/controller-runtime-process/run-jpIJcu/result.json';
await runEngineGate('R15','r15-render-animation/1','admitted-override-layer-before','BASELINE',[{id:'actual-default-and-timing-single-tick-cpu-failure-and-layer-map-builds',run(){
 const r=JSON.parse(readFileSync(measured,'utf8'));assert.equal(r.status,'FAIL');assert.equal(r.failures.length,1);assert.deepEqual(r.changedInputs,[]);assert.deepEqual(r.skips,[]);
 for(const p of ['crates/animation/src/controller_pose.rs','crates/animation/src/animation_pose_layers.rs','target/release/game-runtime.exe'])assert.equal(hashFile(p),r.hashes[p],p);
 const s=readFileSync('crates/animation/src/animation_pose_layers.rs','utf8');assert(s.includes('let targets = index(base)?;'));assert(s.includes('let mut mask = BTreeMap::new()'));assert(!s.includes('AdmittedOverride'));
 return {measured,ordinaryBatch1:[8.072916666666666,7.65625,7.942708333333333],budget:8,scope:'Actual full-run failures; immutable layer metadata rebuild identified. No target/workload reduction.'};
}}],['scripts/engine/check-r15-admitted-override-layer-baseline.ts','docs/design/R15-ADMITTED-OVERRIDE-LAYER-CONTRACT.json','crates/animation/src/controller_pose.rs','crates/animation/src/animation_pose_layers.rs',measured,'target/release/game-runtime.exe']);
