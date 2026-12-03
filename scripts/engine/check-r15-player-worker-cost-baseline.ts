import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runEngineGate} from './evidence.ts';
const paths=['artifacts/engine-functional/R15/controller-player-window-process/run-y0UWXj/result.json','artifacts/engine-functional/R15/player-thread-attribution/run-Htfmg1/result.json','artifacts/engine-functional/R15/player-thread-attribution/run-vchC6j/result.json'];
await runEngineGate('R15','r15-render-animation/1','player-worker-cost-before','BASELINE',[{id:'actual-player-process-and-owned-thread-cpu-failure-with-current-unmeasured-stage-source',run(){
 const reports=paths.map(p=>JSON.parse(readFileSync(p,'utf8')));assert(reports.every(r=>r.status==='PASS'&&r.skips.length===0&&r.changedInputs.length===0));
 const m=reports[0].cases[0].details.measurements;assert.equal(m.length,3);assert(m.every((r:any)=>r.wholeProcessCpuPerTickVsParentBound==='FAIL'&&r.actualSourceTicks>=720));
 for(const r of reports.slice(1)){assert.equal(r.cases.length,2);assert(r.cases[1].details.delta.rows.some((t:any)=>t.name==='native-simulation'&&t.cpuMs>0));}
 const source=readFileSync('crates/player/src/native_player_worker.rs','utf8');assert(source.includes('player.step(&inputs)'));assert(source.includes('then(|| player.snapshot())'));assert(source.includes('cold.owned_frame(snapshot,revision)'));assert(!source.includes('AI_GAME_PLAYER_WORKER_PROFILE'));
 return{reports:paths,wholeProcessCpuRanges:m.map((r:any)=>r.wholeProcessCpuMsPerTickInterval),stageCost:'NOT_RUN',scope:'Frozen actual process/thread data and unmeasured stage source. No budget or functionality acceptance.'};
}}],['scripts/engine/check-r15-player-worker-cost-baseline.ts','docs/design/R15-PLAYER-WORKER-COST-CONTRACT.json',...paths,'crates/player/src/native_player.rs','crates/player/src/native_player_worker.rs','crates/player/src/native_controller_projection.rs','crates/player/src/native_controller_resources.rs','target/release/ai-game-player.exe']);
