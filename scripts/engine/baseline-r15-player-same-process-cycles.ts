import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runEngineGate} from './evidence.ts';
const source='crates/player/src/main.rs';
await runEngineGate('R15','r15-render-animation/1','player-same-process-cycles-before','BASELINE',[{
 id:'ordinary-player-window-exits-one-run-with-no-same-surviving-process-reopen-measurement',run(){
  const main=readFileSync(source,'utf8');assert(main.includes('fn run() -> Result<(), String>'));assert(main.includes('.run_app(&mut app)'));assert(main.includes('app.close_native_window()?;'));
  assert(readFileSync('scripts/engine/check-r15-controller-player-window-process.ts','utf8').includes("postCycleRssGrowth:'NOT_RUN_SAME_SURVIVING_PROCESS_REOPEN_REQUIRED'"));
  return{sameProcessCycles:'NOT_IMPLEMENTED',postCycleRssGrowth:'NOT_RUN',survivingPid:'NOT_RUN',budgetMiB:32,productionPlayer:'UNCHANGED',plannedSessionsPerProcess:4,plannedProcesses:3};
 }
}],['scripts/engine/baseline-r15-player-same-process-cycles.ts','docs/design/R15-PLAYER-SAME-PROCESS-CYCLE-CONTRACT.json',source,'crates/player/src/native_player_worker.rs','crates/player/src/native_ui_bundle.rs','crates/player/Cargo.toml','Cargo.toml','Cargo.lock','scripts/engine/check-r15-controller-player-window-process.ts','target/release/ai-game-player.exe']);
