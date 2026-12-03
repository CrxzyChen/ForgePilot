import { installedCrateSource } from './installed-crate-source.ts';
import assert from'node:assert/strict';import{readFileSync}from'node:fs';import{runEngineGate,hashFile}from'./evidence.ts';
const trace='artifacts/engine-functional/R15/pose-cost-trace/run-dI3NCb/result.json';
const macro = installedCrateSource('serde_json-1.0.151', 'src/macros.rs');
await runEngineGate('R15','r15-render-animation/1','typed-process-reply-before','BASELINE',[{id:'actual-pose-value-cost-and-second-full-success-envelope-value-materialization',run(){
 const r=JSON.parse(readFileSync(trace,'utf8'));assert.equal(r.status,'PASS');assert.deepEqual(r.changedInputs,[]);assert.deepEqual(r.skips,[]);for(const f of ['crates/engine-runtime/src/bin/game-runtime.rs','target/release/game-runtime.exe'])assert.equal(hashFile(f),r.hashes[f]);
 for(const p of Object.values(r.cases[0].details.measurements).map((m:any)=>m.path) as string[])assert.equal(hashFile(p),r.artifactHashes[p]);
 assert(readFileSync(macro,'utf8').includes('$crate::to_value(&$other).unwrap()'));
 const s=readFileSync('crates/engine-runtime/src/bin/game-runtime.rs','utf8');assert(s.includes('Ok(value) => json!({"ok":true,"result":value})'));assert(!s.includes('enum ProcessReply'));
 return{trace,macro,scope:'Installed implementation proves envelope rebuild; actual trace distinguishes compute, first materialization and write. Not a promise of budget pass.'};
}}],['scripts/engine/check-r15-typed-process-reply-baseline.ts','docs/design/R15-TYPED-PROCESS-REPLY-CONTRACT.json','crates/engine-runtime/src/bin/game-runtime.rs',trace,macro,'target/release/game-runtime.exe']);
