import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runEngineGate,hashFile} from './evidence.ts';
const measured='artifacts/engine-functional/R15/player-complete-frame-lifecycle/run-PT7nuD/result.json';
await runEngineGate('R15','r15-render-animation/1','player-recovery-accounting-before','BASELINE',[{
 id:'actual-one-device-recovery-many-polls-misclassified-as-independent-terminal-intervals',run(){
  const r=JSON.parse(readFileSync(measured,'utf8'));assert.equal(r.status,'FAIL');assert.equal(r.cases.length,2);assert.equal(r.failures.length,1);assert.deepEqual(r.changedInputs,[]);assert.deepEqual(r.skips,[]);assert(r.failures[0].error.includes("'TRUNCATED'"));assert.equal(r.cases[0].details.actualPngBytesEqual,true);
  for(const p of['crates/player/src/complete_frame_profile.rs','crates/player/src/main.rs','target/release/ai-game-player.exe','scripts/engine/check-r15-player-complete-frame-lifecycle.ts'])assert.equal(hashFile(p),r.hashes[p],p);
  const raw=Object.keys(r.artifactHashes).find(p=>p.endsWith('recovered.process.json'));assert(raw);assert.equal(hashFile(raw),r.artifactHashes[raw]);const process=JSON.parse(readFileSync(raw,'utf8')),report=JSON.parse(process.stdout),ledger=report.completeFrameTimings;assert.equal(process.exit,0);assert.equal(ledger.status,'TRUNCATED');assert.equal(ledger.boundaries['device-recovery-pending'],19956);assert.equal(ledger.discards.length,128);assert.equal(ledger.discardedIntervals,19956);
  return{measured,raw,pendingRecoveryPolls:19956,recordedRecoveryCpuMs:ledger.discardedCpuMs,defaultObservedPng:'ACTUAL_PASS_IN_FIRST_CASE',actualDeviceLedger:'FAIL_TRUNCATED',scope:'Actual source600 device recovery diagnostic failure; process success or preserved costs do not grant final measured lifecycle acceptance.'};
 }
}],['scripts/engine/check-r15-player-recovery-accounting-baseline.ts','docs/design/R15-PLAYER-RECOVERY-ACCOUNTING-CONTRACT.json',measured,'crates/player/src/complete_frame_profile.rs','crates/player/src/main.rs','target/release/ai-game-player.exe','scripts/engine/check-r15-player-complete-frame-lifecycle.ts']);
