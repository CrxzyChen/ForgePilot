import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {runEngineGate} from './evidence.ts';
const measured='artifacts/engine-functional/R15/player-worker-cost/run-ynTfG2/result.json';
await runEngineGate('R15','r15-render-animation/1','player-snapshot-ownership-before','BASELINE',[{id:'actual-release-worker-snapshot-cost-and-repeated-owned-value-serialization-source',run(){
 const r=JSON.parse(readFileSync(measured,'utf8'));assert.equal(r.status,'PASS');assert.deepEqual(r.changedInputs,[]);assert.deepEqual(r.skips,[]);assert.equal(r.cases[0].details.sourceTicks,720);assert.equal(r.cases[0].details.actualPngBytesEqual,true);
 const s=readFileSync('crates/player/src/native_player.rs','utf8');assert(s.includes('"cameras":cameras,"drawables":drawables,"lights":lights,"resources":self.resources.values().collect::<Vec<_>>()'));
 return{measured,stages:r.cases[0].details.stages,scope:'Frozen actual diagnostic and original full snapshot implementation; no budget acceptance.'};
}}],['scripts/engine/check-r15-player-snapshot-ownership-baseline.ts','docs/design/R15-PLAYER-SNAPSHOT-OWNERSHIP-CONTRACT.json',measured,'crates/player/src/native_player.rs','target/release/ai-game-player.exe']);
