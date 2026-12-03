import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {dirname,join} from 'node:path';import {hashFile,runEngineGate} from './evidence.ts';
const previous='artifacts/engine-functional/R15/player-worker-cost/run-ynTfG2/result.json',current=process.argv[2];assert(current,'Pass the current worker-cost result path');
const currentResult=JSON.parse(readFileSync(current,'utf8')),previousResult=JSON.parse(readFileSync(previous,'utf8'));
const currentPng=join(dirname(currentResult.cases[0].details.default),'default.png'),previousPng=join(dirname(previousResult.cases[0].details.default),'default.png');
await runEngineGate('R15','r15-render-animation/1','player-snapshot-ownership','ACTUAL_CURRENT_RELEASE_PARENT_SOURCE720_VS_FROZEN_PRECHANGE_DEFAULT_PNG_WITH_ORIGINAL_WORKER_CASES',[
 {id:'actual-postchange-default-parent-image-and-original-stage-case-results-match-frozen-before',run(){
  for(const r of[currentResult,previousResult]){assert.equal(r.status,'PASS');assert.equal(r.cases.length,2);assert.deepEqual(r.changedInputs,[]);assert.deepEqual(r.skips,[]);for(const[p,h]of Object.entries(r.artifactHashes))assert.equal(hashFile(p),h,p);}
  for(const[p,h]of Object.entries(currentResult.hashes))assert.equal(hashFile(p),h,p);
  assert(readFileSync(currentPng).equals(readFileSync(previousPng)),'Default parent image changed from frozen original snapshot implementation');
  assert.equal(currentResult.cases[0].details.sourceTicks,720);assert.equal(currentResult.cases[0].details.warmSourceTicks,120);assert.equal(currentResult.cases[0].details.sampledSourceTicks,600);
  return{current,previous,actualPngBytesEqual:true,priorStages:previousResult.cases[0].details.stages,currentStages:currentResult.cases[0].details.stages,scope:'Actual default Release720Tick ordinarywindow output and original stage/capacity/image assertions. Frozen original reconstruction unit oracle and all original Rust cases must be separately current; this does not accept whole P83-02 or frame/input/RSS budgets.'};
 }}
],['scripts/engine/check-r15-player-snapshot-ownership.ts','docs/design/R15-PLAYER-SNAPSHOT-OWNERSHIP-CONTRACT.json',current,previous,currentPng,previousPng,'crates/player/src/native_player.rs','crates/player/src/native_player_snapshot_test.rs','target/release/ai-game-player.exe']);
