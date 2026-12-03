import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runEngineGate} from './evidence.ts';
const receipt='artifacts/engine-functional/R15/selected-release-frames/run-dW7RuI/result.json',failure='artifacts/engine-functional/R15/P82-01/run-zpV7DS/result.json',source='crates/player/src/animation_lod.rs';
await runEngineGate('R15','r15-render-animation/1','player-unmodified-animation-draw-before','BASELINE',[
 {id:'actual-basic2-player-three120warm600frame-budget-failure-and-source-unconditional-copy-not-attributed-cost',run(){const r=JSON.parse(readFileSync(receipt,'utf8')),f=JSON.parse(readFileSync(failure,'utf8')),rows=r.cases[0].details.measurements;assert.equal(rows.length,3);assert(rows.every((r:any)=>r.warmFrames===120&&r.measuredFrames===600));assert.equal(rows[0].frameProcessingBudget,'FAIL');assert.equal(rows[0].frameHandlerP95Ms,16.9386);assert.equal(f.status,'FAIL');assert.equal(f.cases[3].status,'FAIL');assert(readFileSync(source,'utf8').includes('let mut result=draw.clone();\r\n    let Some(input)=result.animation.as_mut()'));return{receipt,failure,rows:rows.map((r:any)=>({repetition:r.repetition,p95Ms:r.frameHandlerP95Ms,budget:r.frameProcessingBudget})),sourceBranch:'Always copy before missing LOD check',cloneAllocationAndExclusiveCost:'NOT_MEASURED',qualification:'NOT_ACCEPTED'};}}
],['scripts/engine/baseline-r15-player-unmodified-animation-draw.ts','docs/design/R15-PLAYER-UNMODIFIED-ANIMATION-DRAW-CONTRACT.json',source,'crates/player/src/main.rs','target/release/ai-game-player.exe',receipt,failure]);

