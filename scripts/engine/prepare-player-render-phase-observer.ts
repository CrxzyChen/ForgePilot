import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,copyFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {preparePlayerCycleObserver} from './prepare-player-cycle-observer.ts';
import {hashFile} from './evidence.ts';
const output=resolve(process.argv[2]!);assert(process.argv[2]);
const prepared=preparePlayerCycleObserver(output),preparation=JSON.parse(readFileSync(prepared.receipt,'utf8')),mainPath=join(output,'main.rs');
copyFileSync(mainPath,join(output,'cycle-preparation-main.rs'));
let main=readFileSync(mainPath,'utf8');
for(const change of [...preparation.changes].reverse()){assert.equal(main.split(change.replacement).length,2);main=main.replace(change.replacement,change.needle);}
const routed=main,changes:{needle:string;replacement:string}[]=[];
function once(needle:string,replacement:string){assert.equal(main.split(needle).length,2,needle);changes.push({needle,replacement});main=main.replace(needle,replacement);}
const helper=`std::thread_local! {
    static RENDER_PHASES: std::cell::RefCell<(Option<Instant>, Vec<Value>)> = const { std::cell::RefCell::new((None, Vec::new())) };
}
fn phase_begin() { RENDER_PHASES.with(|owner| { let mut data=owner.borrow_mut();data.0=Some(Instant::now());data.1.clear(); }); }
fn phase_mark(stage: &'static str) { RENDER_PHASES.with(|owner| { let mut data=owner.borrow_mut();if let Some(last)=data.0 { let now=Instant::now();let ms=now.duration_since(last).as_secs_f64()*1000.;data.0=Some(now);data.1.push(json!({"stage":stage,"elapsedMs":ms})); } }); }
fn phase_take() -> Vec<Value> { RENDER_PHASES.with(|owner| { let mut data=owner.borrow_mut();data.0=None;std::mem::take(&mut data.1) }) }

`;
once('struct PlayerApp {',helper+'struct PlayerApp {');
once('                let frame_started = Instant::now();','                let frame_started = Instant::now();\n                phase_begin();');
once('        let visibility_before=self.visibility_work;','        phase_mark("items_camera_and_lighting");\n        let visibility_before=self.visibility_work;');
once('        let frame = if let Some(surface) = &self.surface {','        phase_mark("residency_animation_materials_instances");\n        let frame = if let Some(surface) = &self.surface {');
once('        let offscreen = if frame.is_none() {','        phase_mark("surface_acquire");\n        let offscreen = if frame.is_none() {');
once('        self.queue.submit(Some(encoder.finish()));','        phase_mark("record_shadow_main_and_capture");\n        self.queue.submit(Some(encoder.finish()));');
once('        self.visibility_last_frame=self.visibility_work.since(visibility_before);','        phase_mark("submit_and_present");\n        self.visibility_last_frame=self.visibility_work.since(visibility_before);');
once('                                    "capture":capture.is_some()}));','                                    "capture":capture.is_some(),"renderPhases":phase_take()}));');
let reversed=main;for(const change of [...changes].reverse()){assert.equal(reversed.split(change.replacement).length,2);reversed=reversed.replace(change.replacement,change.needle);}assert.equal(reversed,routed);
writeFileSync(mainPath,main);
const cargo=readFileSync(prepared.manifest,'utf8').replaceAll('ai-game-player-cycle-observer','ai-game-player-render-phase-observer');writeFileSync(prepared.manifest,cargo);
const generated=[mainPath,join(output,'native_ui_bundle.rs'),prepared.manifest,prepared.lock],proof=join(output,'phase-source-diff.json');
writeFileSync(proof,JSON.stringify({identity:'r15-player-render-phase-observer-source/1',originalHashes:preparation.originalHashes,originalModules:preparation.originalModules,changes,reverseByteEqualityWithOrdinaryRun:true,cycleWrapperRemoved:true,generatedHashes:Object.fromEntries(generated.map(p=>[p,hashFile(p)])),normalShadersAndDependencies:'Original absolute paths and original profiles; standalone package identity only',defaultBinaries:'UNCHANGED_NO_BUILD_YET',scope:'Passive elapsed stage clocks only. No state/cadence/assets/visibility/layout/present mode changes. Diagnostic never qualifies default performance.'},null,2));
console.log(JSON.stringify({manifest:prepared.manifest,proof,binary:'target/release/ai-game-player-render-phase-observer.exe'}));
