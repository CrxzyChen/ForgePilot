import assert from 'node:assert/strict';
import { readFileSync,writeFileSync,mkdirSync,copyFileSync } from 'node:fs';
import { join,resolve } from 'node:path';
import { hashFile } from '../engine/evidence.ts';
const directory=resolve(process.argv[2]),source=join(directory,'main-critical.rs'),original=readFileSync(source,'utf8');
let code=original;const changes=[];
function replace(text,before,after,changes){if(!text.includes(before))before=before.replaceAll('\n','\r\n');assert.equal(text.split(before).length,2,before);changes.push({before,after});return text.replace(before,after);}
const once=(before,after)=>{code=replace(code,before,after,changes);};
const controllerSource=resolve('crates/player/src/native_controller_presentation.rs'),controllerOriginal=readFileSync(controllerSource,'utf8'),controllerChanges=[];let controller=controllerOriginal;
const patch=(before,after)=>{controller=replace(controller,before,after,controllerChanges);};
patch('pub(crate) fn items(snapshot:&Value,version:&Verified,committed:&ControllerFrame)->Result<Vec<RenderItem>,String>{','pub(crate) fn items(snapshot:&Value,version:&Verified,committed:&ControllerFrame)->Result<Vec<RenderItem>,String>{\n    crate::phase_mark("controller_catalog_selection");');
patch('    let mut items=crate::snapshot_render_items_inner(snapshot)?;let mut seen=BTreeSet::new();','    crate::phase_mark("controller_frame_admission");\n    let mut items=crate::snapshot_render_items_inner(snapshot)?;crate::phase_mark("drawable_conversion");let mut seen=BTreeSet::new();');
patch('    Ok(items)\n}','    crate::phase_mark("controller_binding_admission");\n    Ok(items)\n}');
const controllerTarget=join(directory,'controller-admission.rs');writeFileSync(controllerTarget,controller);
once('#[path = '+JSON.stringify(controllerSource.replaceAll('\\','/'))+']','#[path = '+JSON.stringify(controllerTarget.replaceAll('\\','/'))+']');
once('fn phase_begin() { RENDER_PHASES.with','fn phase_begin() { MESH_PARSE.with(|o|*o.borrow_mut()=(0.,0.,0u64,0u64));RENDER_PHASES.with');
const helper=`std::thread_local!{static MESH_PARSE:std::cell::RefCell<(f64,f64,u64,u64)>=const{std::cell::RefCell::new((0.,0.,0,0))};}
fn mesh_parse_record(animated:bool,elapsed:std::time::Duration){MESH_PARSE.with(|o|{let mut v=o.borrow_mut();if animated{v.1+=elapsed.as_secs_f64()*1000.;v.3+=1;}else{v.0+=elapsed.as_secs_f64()*1000.;v.2+=1;}});}
fn mesh_parse_report()->Value{MESH_PARSE.with(|o|{let v=o.borrow();json!({"staticMs":v.0,"animatedMs":v.1,"staticCalls":v.2,"animatedCalls":v.3})})}
`;
once('fn phase_record(tick:u64,outcome:&complete_frame_profile::Outcome){',helper+'fn phase_record(tick:u64,outcome:&complete_frame_profile::Outcome){');
once('"outcome":label,"stages":stages','"outcome":label,"stages":stages,"meshParse":mesh_parse_report()');
once('        .map(RenderItem::Primitive)\n        .collect::<Vec<_>>();\n    let Some(drawables)','        .map(RenderItem::Primitive)\n        .collect::<Vec<_>>();\n    phase_mark("primitive_conversion");\n    let Some(drawables)');
once('        if drawable.get("primitive").and_then(Value::as_str) == Some("mesh3d") {\n            let position','        if drawable.get("primitive").and_then(Value::as_str) == Some("mesh3d") {\n            let parse_started=Instant::now();let parse_animated=drawable.get("animation").is_some();\n            let position');
once('            }));\n            continue;\n        }\n        let screen_space','            }));\n            mesh_parse_record(parse_animated,parse_started.elapsed());\n            continue;\n        }\n        let screen_space');
function reverse(text,changes,original){for(const c of [...changes].reverse()){assert.equal(text.split(c.after).length,2);text=text.replace(c.after,c.before);}assert.equal(text,original);}
reverse(code,changes,original);reverse(controller,controllerChanges,controllerOriginal);
const target=join(directory,'main-admission.rs');writeFileSync(target,code);const child=join(directory,'admission');mkdirSync(child);
const cargo=readFileSync(join(directory,'critical/Cargo.toml'),'utf8').replaceAll('ai-game-player-native-critical-observer','ai-game-player-drawable-admission-observer').replace('../main-critical.rs','../main-admission.rs');writeFileSync(join(child,'Cargo.toml'),cargo);copyFileSync(join(directory,'Cargo.lock'),join(child,'Cargo.lock'));
const base=JSON.parse(readFileSync(join(directory,'critical-proof.json'),'utf8'));
const inputs=[import.meta.filename,source,controllerSource,'docs/development/contracts/N08-NATIVE-DRAWABLE-ADMISSION.json'];
writeFileSync(join(directory,'admission-proof.json'),JSON.stringify({identity:'native-drawable-admission-observer-source/1',reverseByteEquality:true,changes,controllerChanges,originalHashes:{...base.originalHashes,...base.generatedHashes,...Object.fromEntries(inputs.map(p=>[resolve(p),hashFile(p)]))},generatedHashes:Object.fromEntries([target,controllerTarget,join(child,'Cargo.toml')].map(p=>[p,hashFile(p)]))},null,2));
console.log(JSON.stringify({manifest:join(child,'Cargo.toml')}));
