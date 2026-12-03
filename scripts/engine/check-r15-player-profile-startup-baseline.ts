import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runEngineGate,hashFile} from './evidence.ts';
const measured='artifacts/engine-functional/R15/player-complete-frame-lifecycle/run-fjy1ws/result.json';
await runEngineGate('R15','r15-render-animation/1','player-profile-startup-before','BASELINE',[{
 id:'actual-source600-default-observed-and-device-window-measurement-capacity-failure-retains-original-assertions',run(){
  const r=JSON.parse(readFileSync(measured,'utf8'));assert.equal(r.status,'FAIL');assert.equal(r.cases.length,2);assert.equal(r.failures.length,2);assert.deepEqual(r.changedInputs,[]);assert.deepEqual(r.skips,[]);assert(r.failures.every((c:any)=>c.error.includes("'TRUNCATED'")));
  for(const p of['crates/player/src/complete_frame_profile.rs','crates/player/src/main.rs','target/release/ai-game-player.exe','scripts/engine/check-r15-player-complete-frame-lifecycle.ts'])assert.equal(hashFile(p),r.hashes[p],p);
  return{measured,failedCases:r.failures.map((c:any)=>c.id),scope:'Actual measurement capacity failure only, not renderer/image/game failure. No source600/device image parity or budget PASS inferred from successful process exits.'};
 }
}],['scripts/engine/check-r15-player-profile-startup-baseline.ts','docs/design/R15-PLAYER-PROFILE-STARTUP-CONTRACT.json',measured,'crates/player/src/complete_frame_profile.rs','crates/player/src/main.rs','target/release/ai-game-player.exe','scripts/engine/check-r15-player-complete-frame-lifecycle.ts']);
