import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { hashFile } from '../engine/evidence.ts';
const directory=resolve(process.argv[2]),source=join(directory,'main.rs'),original=readFileSync(source,'utf8');let code=original;const changes=[];
function once(before,after){if(!code.includes(before))before=before.replaceAll('\n','\r\n');assert.equal(code.split(before).length,2,before);code=code.replace(before,after);changes.push({before,after});}
once('#![forbid(unsafe_code)]','#![forbid(unsafe_code)]\n#![recursion_limit = "256"]');
once('fn phase_take() -> Vec<Value> { RENDER_PHASES.with(|owner| { let mut data=owner.borrow_mut();data.0=None;std::mem::take(&mut data.1) }) }','fn phase_take() -> Vec<Value> { RENDER_PHASES.with(|owner| owner.borrow().1.clone()) }');
const helper=`std::thread_local! { static CRITICAL_HISTORY:std::cell::RefCell<(Vec<Value>,bool)>=const{std::cell::RefCell::new((Vec::new(),false))}; }
fn phase_record(tick:u64,outcome:&complete_frame_profile::Outcome){
 if !RENDER_PHASES.with(|o|o.borrow().0.is_some()){return;}
 phase_mark("host_tail");
 let stages=RENDER_PHASES.with(|o|{let mut v=o.borrow_mut();v.0=None;std::mem::take(&mut v.1)});
 let label=match outcome{complete_frame_profile::Outcome::Presented{..}=>"presented",complete_frame_profile::Outcome::Deferred=>"deferred",complete_frame_profile::Outcome::Discarded(_)=>"discarded"};
 CRITICAL_HISTORY.with(|o|{let mut h=o.borrow_mut();if h.0.len()>=20000{h.1=true;}else{h.0.push(json!({"tick":tick,"outcome":label,"stages":stages}));}});
}
fn critical_report()->Value{CRITICAL_HISTORY.with(|o|{let h=o.borrow();json!({"version":"native-critical-path-observation/1","capacity":20000,"truncated":h.1,"callbacks":h.0})})}
`;
once('struct PlayerApp {',helper+'struct PlayerApp {');
once('    fn finish_frame_profile(&mut self, started: Option<Instant>, outcome: complete_frame_profile::Outcome) {','    fn finish_frame_profile(&mut self, started: Option<Instant>, outcome: complete_frame_profile::Outcome) {\n        phase_record(self.tick,&outcome);');
once('                if let (Some(ui), Ok(items)) = (&mut self.native_ui, &mut items) {','                phase_mark("items_decode");\n                if let (Some(ui), Ok(items)) = (&mut self.native_ui, &mut items) {');
once('                if let Some(renderer) = &mut self.renderer {\n                    let camera =','                phase_mark("ui_append");\n                if let Some(renderer) = &mut self.renderer {\n                    let camera =');
once('                    let rendered = items.and_then(|items| {','                    phase_mark("camera_and_diagnostics");\n                    let rendered = items.and_then(|items| {');
once('                                    if !ready{return Ok(false)}','                                    phase_mark(if ready{"controller_prepare"}else{"controller_prepare_deferred"});\n                                    if !ready{return Ok(false)}');
once('phase_mark("items_camera_and_lighting")','phase_mark("render_setup")');
once('                "frameTimings":app.smoke_frame_timings,','                "frameTimings":app.smoke_frame_timings,"nativeCriticalPath":critical_report(),');
let reversed=code;for(const c of [...changes].reverse()){assert.equal(reversed.split(c.after).length,2);reversed=reversed.replace(c.after,c.before);}assert.equal(reversed,original);
const target=join(directory,'main-critical.rs');writeFileSync(target,code);
const child=join(directory,'critical');mkdirSync(child);
const cargo=readFileSync(join(directory,'Cargo.toml'),'utf8').replaceAll('ai-game-player-render-phase-observer','ai-game-player-native-critical-observer').replace('path = "main.rs"','path = "../main-critical.rs"');writeFileSync(join(child,'Cargo.toml'),cargo);copyFileSync(join(directory,'Cargo.lock'),join(child,'Cargo.lock'));
const inputs=[import.meta.filename,source,join(directory,'phase-source-diff.json'),'docs/development/contracts/N08-NATIVE-CRITICAL-PATH.json'];
writeFileSync(join(directory,'critical-proof.json'),JSON.stringify({identity:'native-critical-path-observer-source/1',status:'PREPARED_NOT_RUN',reverseByteEquality:true,changes,originalHashes:Object.fromEntries(inputs.map(p=>[resolve(p),hashFile(p)])),generatedHashes:Object.fromEntries([target,join(child,'Cargo.toml')].map(p=>[p,hashFile(p)])),scope:'Bounded passive stage clocks, deferred callbacks retained. No ordinary source mutation.'},null,2));console.log(JSON.stringify({manifest:join(child,'Cargo.toml'),proof:join(directory,'critical-proof.json')}));
