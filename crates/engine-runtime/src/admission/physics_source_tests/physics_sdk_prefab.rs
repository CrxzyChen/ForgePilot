use super::*;

#[test]
fn physics_program_external_restore_continues_and_rejects_forgery() {
    use crate::native_execution::UntrustedNativePhysicsCheckpoint;
    use sha2::{Digest, Sha256};
    for three in [false, true] {
        let value = selected(
            three,
            r#"
exports.run={onFixedUpdate(ctx){
 if(ctx.tick%3===0)ctx.instantiatePhysicsPrefab(request);
 else if(ctx.tick%3===1)ctx.commandPhysics(motion);
 else ctx.destroyPhysicsObject('fixture:new');
 ctx.setState({r:ctx.randomU32()});ctx.emit('fixture:cycle',{tick:ctx.tick});
}};
"#,
        );
        let mut live = open(value.clone()).unwrap();
        for tick in 0..9 {
            live.step(tick).unwrap();
            let before = live.checkpoint();
            let bytes = live
                .capture_physics_checkpoint()
                .unwrap()
                .encode_untrusted()
                .unwrap();
            let saved = UntrustedNativePhysicsCheckpoint::read(bytes.as_slice()).unwrap();
            let program: NativeProgram = serde_json::from_value(value.clone()).unwrap();
            let mut restored = program
                .restore_untrusted_physics(saved, Duration::from_secs(2))
                .unwrap();
            assert_eq!(restored.checkpoint(), before);
            let mut reference = open(value.clone()).unwrap();
            for previous in 0..=tick {
                reference.step(previous).unwrap();
            }
            for next in tick + 1..tick + 4 {
                assert_eq!(reference.step(next).unwrap(), restored.step(next).unwrap());
                assert_eq!(reference.checkpoint(), restored.checkpoint());
                assert_eq!(
                    reference
                        .capture_physics_checkpoint()
                        .unwrap()
                        .encode_untrusted()
                        .unwrap(),
                    restored
                        .capture_physics_checkpoint()
                        .unwrap()
                        .encode_untrusted()
                        .unwrap()
                );
            }
            if tick == 0 {
                let metadata_len = u32::from_le_bytes(bytes[8..12].try_into().unwrap()) as usize;
                let original = String::from_utf8(bytes[48..48 + metadata_len].to_vec()).unwrap();
                let solver = &bytes[48 + metadata_len..];
                for case in 0..5 {
                    let mut text = original.clone();
                    match case {
                        0 => {
                            let start = text.find("\"execution_revision\":\"").unwrap() + 22;
                            text.replace_range(start..start + 1, "!");
                        }
                        1 => {
                            text = text.replacen("\"tick\":1", "\"tick\":2", 1);
                        }
                        2 => {
                            let start = text.find("\"bindings\":").unwrap();
                            let pos = start + text[start..].find("fixture:new").unwrap();
                            text.replace_range(pos..pos + 11, "fixture:missing");
                        }
                        3 => {
                            text = text.replacen("\"born\":[\"fixture:new\"]", "\"born\":[]", 1);
                        }
                        _ => {
                            let start = text.find("\"position\":{\"x\":").unwrap() + 16;
                            let end = start + text[start..].find(',').unwrap();
                            text.replace_range(start..end, "999");
                        }
                    }
                    assert_ne!(text, original);
                    let metadata = text.as_bytes();
                    let mut forged = bytes[..48].to_vec();
                    forged[8..12].copy_from_slice(&(metadata.len() as u32).to_le_bytes());
                    let mut hash = Sha256::new();
                    hash.update(b"native-physics-execution-save/1");
                    hash.update(&forged[8..16]);
                    hash.update(metadata);
                    hash.update(solver);
                    forged[16..48].copy_from_slice(&hash.finalize());
                    forged.extend_from_slice(metadata);
                    forged.extend_from_slice(solver);
                    let saved = UntrustedNativePhysicsCheckpoint::read(forged.as_slice()).unwrap();
                    let program: NativeProgram = serde_json::from_value(value.clone()).unwrap();
                    assert!(
                        program
                            .restore_untrusted_physics(saved, Duration::from_secs(2))
                            .is_err(),
                        "case {case}"
                    );
                }
            }
            assert_eq!(live.checkpoint(), before);
        }
    }
}

#[test]
fn physics_program_restore_allows_authorized_initial_body_recreation() {
    for three in [false, true] {
        let value = selected(
            three,
            r#"
exports.run={onFixedUpdate(ctx){
 if(ctx.tick===0)ctx.destroyPhysicsObject('fixture:body');
 if(ctx.tick===1)ctx.instantiatePhysicsPrefab({...request,instance:'fixture:body'});
 if(ctx.tick>=2)ctx.commandPhysics({...motion,commands:[{...motion.commands[0],body:'fixture:body'}]});
}};
"#,
        );
        let mut original = open(value.clone()).unwrap();
        original.step(0).unwrap();
        original.step(1).unwrap();
        let saved = original.capture_physics_checkpoint().unwrap();
        let program: NativeProgram = serde_json::from_value(value).unwrap();
        let mut restored = program
            .restore_physics_checkpoint(&saved, Duration::from_secs(2))
            .unwrap();
        for tick in 2..18 {
            assert_eq!(original.step(tick).unwrap(), restored.step(tick).unwrap());
            assert_eq!(original.checkpoint(), restored.checkpoint());
        }
    }
}

#[test]
fn physics_program_restore_preserves_prefab_lifecycle_and_namespace_authority() {
    for three in [false, true] {
        let mut value = selected(
            three,
            r#"
exports.run={onFixedUpdate(ctx){
 if(ctx.tick%3===0){ctx.instantiatePhysicsPrefab(request);}
 else if(ctx.tick%3===1){
  ctx.commandPhysics(motion);
  denied(()=>ctx.commandPhysics({...motion,commands:[{...motion.commands[0],body:'fixture:body'}]}),'SDK_WRITE_DENIED');
  denied(()=>ctx.writeField('fixture:new','fixture:transform','/position/x',999),'SDK_ENGINE_WRITE_DENIED');
  const visual=ctx.queryObjects().find(id=>id.startsWith('fixture:new/'));
  ctx.writeField(visual,'fixture:visual-transform','/position/x',ctx.tick);
 }else{ctx.destroyPhysicsObject('fixture:new');}
 ctx.setState({r:ctx.randomU32()});ctx.emit('fixture:cycle',{tick:ctx.tick});
}};
"#,
        );
        value["systems"][0]["writable"] = json!([]);
        value["registry"]["prefabs"]["asset:ball"]["objects"][1]["components"] =
            json!({"fixture:visual-transform":value["components"][0][1].clone()});
        let mut live = open(value.clone()).unwrap();
        for tick in 0..9 {
            live.step(tick).unwrap();
            let saved = live.capture_physics_checkpoint().unwrap();
            let program: NativeProgram = serde_json::from_value(value.clone()).unwrap();
            let mut restored = program
                .restore_physics_checkpoint(&saved, Duration::from_secs(2))
                .unwrap();
            assert_eq!(live.checkpoint(), restored.checkpoint());
            // Compare the next whole birth/motion/removal cycle from each boundary.
            let mut reference = open(value.clone()).unwrap();
            for previous in 0..=tick {
                reference.step(previous).unwrap();
            }
            assert_eq!(reference.checkpoint(), live.checkpoint());
            for next in tick + 1..tick + 4 {
                assert_eq!(reference.step(next).unwrap(), restored.step(next).unwrap());
                assert_eq!(reference.checkpoint(), restored.checkpoint());
            }
            let before = live.checkpoint();
            let mut changed = value.clone();
            changed["physics_prefabs"]["catalog"]["prefabs"]["asset:ball"][0]["collider"]["mass"] =
                json!(3);
            let program: NativeProgram = serde_json::from_value(changed).unwrap();
            assert_eq!(
                program
                    .restore_physics_checkpoint(&saved, Duration::from_secs(2))
                    .unwrap_err()
                    .code,
                "SDK_REVISION_CONFLICT"
            );
            assert_eq!(live.checkpoint(), before);
        }
    }
}

#[test]
fn physics_program_restore_does_not_resurrect_deleted_initial_bindings() {
    for three in [false, true] {
        let value = selected(
            three,
            r#"
exports.run={onFixedUpdate(ctx){
 if(ctx.tick===0)ctx.destroyPhysicsObject('fixture:body');
 if(ctx.tick===1)ctx.instantiatePhysicsPrefab(request);
 if(ctx.tick>=2)ctx.commandPhysics(motion);
}};
"#,
        );
        let mut live = open(value.clone()).unwrap();
        live.step(0).unwrap();
        let saved = live.capture_physics_checkpoint().unwrap();
        let program: NativeProgram = serde_json::from_value(value).unwrap();
        let mut restored = program
            .restore_physics_checkpoint(&saved, Duration::from_secs(2))
            .unwrap();
        assert_eq!(live.checkpoint(), restored.checkpoint());
        assert!(
            !restored
                .objects_snapshot()
                .contains(&"fixture:body".to_string())
        );
        for tick in 1..17 {
            assert_eq!(live.step(tick).unwrap(), restored.step(tick).unwrap());
            assert_eq!(live.checkpoint(), restored.checkpoint());
        }
    }
}

fn selected(three: bool, code: &str) -> Value {
    let mut value = source(three);
    value["physics"]["world"]["capacity"] = json!(4);
    value["registry"]["schemaVersion"] = json!("native-registry/2");
    let mut body = value["physics"]["world"]["bodies"][0].clone();
    body.as_object_mut().unwrap().remove("position");
    body.as_object_mut().unwrap().remove("orientation");
    body["dynamics"] = json!({"gravity_scale":0,"linear_damping":0});
    body["collider"] = json!({"offset":if three {json!([0.3,0,0])} else {json!([0.3,0])},"mass":2});
    let component = value["components"][0][1].clone();
    value["registry"]["prefabs"] = json!({"asset:ball":{"root":"fixture:body","objects":[
        {"id":"fixture:body","state":value["object_states"]["fixture:body"],"components":{"fixture:transform":component}},
        {"id":"fixture:visual","state":{"name":"Visual","parent":"fixture:body","enabled":true,"visible":true,"order":0},"components":{}}
    ]}});
    value["physics_prefabs"] = json!({"version":"native-physics-prefabs/1","catalog":{"dimension":if three {"3d"} else {"2d"},"prefabs":{"asset:ball":[body]}}});
    value["systems"][0]["writable"]
        .as_array_mut()
        .unwrap()
        .push(json!({"object":"fixture:new","component":"fixture:transform"}));
    value["modules"][0]["code"] = json!(format!(r#"
function denied(f,code){{try{{f();}}catch(e){{if(e.code===code)return;throw e;}}throw Error('expected '+code);}}
const request={{prefab:'asset:ball',instance:'fixture:new',translation:OFFSET}};
const query={{kind:'overlap',dimension:'DIM',position:ZERO,shape:{{kind:'ball',radius:10}},limit:8}};
const motion={{dimension:'DIM',commands:[{{kind:'velocity',body:'fixture:new',value:VELOCITY}}]}};
{code}
"#).replace("DIM",if three {"3d"} else {"2d"}).replace("ZERO",if three {"[0,0,0]"} else {"[0,0]"}).replace("OFFSET",if three {"[2,0,0]"} else {"[2,0]"}).replace("VELOCITY",if three {"[1,0,0]"} else {"[1,0]"}));
    value
}
fn pair(value: &mut Value) {
    value["systems"][0]["export"] = json!("a");
    let mut second = value["systems"][0].clone();
    second["id"] = json!("fixture:b");
    second["export"] = json!("b");
    value["systems"].as_array_mut().unwrap().push(second);
}
#[test]
fn physical_prefab_birth_visibility_motion_destroy_and_replay() {
    for three in [false, true] {
        let mut value = selected(
            three,
            r#"
let old;
exports.a={onFixedUpdate(ctx){
 old=ctx.instantiatePhysicsPrefab;
 if(ctx.tick===0 || ctx.tick===3){
  const map=ctx.instantiatePhysicsPrefab(request);
  if(map['fixture:body']!=='fixture:new'||!map['fixture:visual'].startsWith('fixture:new/'))throw Error('mapping');
  if(ctx.queryObjects().includes('fixture:new'))throw Error('early component');
  if(ctx.queryPhysicsSnapshot(query).hits.some(h=>h.body==='fixture:new'))throw Error('early solver');
  denied(()=>ctx.commandPhysics(motion),'PHYSICS_BODY_UNKNOWN');
 }else if(ctx.tick===1){
  if(!ctx.queryPhysicsSnapshot(query).hits.some(h=>h.body==='fixture:new'))throw Error('missing solver');
  ctx.commandPhysics(motion);
 }else if(ctx.tick===2){
  if(ctx.readField('fixture:new','fixture:transform','/position/x')<=2)throw Error('not moving');
  ctx.destroyPhysicsObject('fixture:new');
 }
}};
exports.b={onFixedUpdate(ctx){
 denied(()=>old(request),'SDK_VIEW_EXPIRED');
 if(ctx.tick===0 || ctx.tick===3){
  if(!ctx.queryObjects().includes('fixture:new'))throw Error('missing component');
  denied(()=>ctx.writeField('fixture:new','fixture:transform','/position/x',5),'SDK_ENGINE_WRITE_DENIED');
  if(ctx.queryPhysicsSnapshot(query).hits.some(h=>h.body==='fixture:new'))throw Error('early solver');
 }else if(ctx.tick===2 && ctx.queryObjects().includes('fixture:new'))throw Error('not removed');
}};
"#,
        );
        pair(&mut value);
        let mut a = open(value.clone()).unwrap();
        let mut b = open(value).unwrap();
        for tick in 0..5 {
            assert_eq!(a.step(tick).unwrap(), b.step(tick).unwrap());
        }
        assert_eq!(a.checkpoint(), b.checkpoint());
        let w = a.physics_work().unwrap();
        assert_eq!(
            (w.insertions, w.configured_insertions, w.removals),
            (4, 4, 1)
        );
        assert_eq!(
            (w.commands_queued, w.commands_applied, w.commands_discarded),
            (4, 4, 0)
        );
        assert_eq!(
            (
                w.cold_checkpoint_captures,
                w.mass_recomputations,
                w.dynamics_updates,
                w.collider_updates
            ),
            (1, 0, 0, 0)
        );
    }
}
#[test]
fn physical_prefab_guest_failure_discards_birth_and_ownership() {
    for three in [false, true] {
        let mut value = selected(
            three,
            "exports.a={onFixedUpdate(ctx){ctx.instantiatePhysicsPrefab(request);}};exports.b={onFixedUpdate(ctx){if(!ctx.queryObjects().includes('fixture:new'))throw Error('not visible');throw Error('abort');}};",
        );
        pair(&mut value);
        let mut live = open(value).unwrap();
        let before = live.checkpoint();
        assert_eq!(live.step(0).unwrap_err().code, "SDK_SYSTEM_FAILED");
        assert_eq!(live.checkpoint(), before);
        let w = live.physics_work().unwrap();
        assert_eq!(
            (
                w.insertions,
                w.steps,
                w.commands_applied,
                w.commands_discarded
            ),
            (2, 0, 0, 1)
        );
        assert_eq!(live.step(0).unwrap_err().code, "SDK_SESSION_FAILED");
    }
}
#[test]
fn physical_prefab_cold_catalog_admission_and_revision() {
    for three in [false, true] {
        let base = selected(three, "exports.run={onFixedUpdate(){}};");
        let a = open(base.clone()).unwrap();
        let mut changed = base.clone();
        changed["physics_prefabs"]["catalog"]["prefabs"]["asset:ball"][0]["collider"]["mass"] =
            json!(4);
        assert_ne!(a.revision(), open(changed).unwrap().revision());
        for (pointer, value) in [
            (
                "/registry/prefabs/asset:ball/objects/0/state/enabled",
                json!(false),
            ),
            (
                "/physics_prefabs/catalog/prefabs/asset:ball/0/id",
                json!("different:id"),
            ),
            (
                "/physics_prefabs/catalog/prefabs/asset:ball/0/transform/component",
                json!("missing:key"),
            ),
        ] {
            let mut bad = base.clone();
            *bad.pointer_mut(pointer).unwrap() = value;
            assert_eq!(open(bad).unwrap_err().code, "SDK_PHYSICS_PREFAB_INVALID");
        }
        let mut mismatch = selected(!three, "exports.run={onFixedUpdate(){}};");
        mismatch["physics_prefabs"] = base["physics_prefabs"].clone();
        mismatch["registry"]["prefabs"] = base["registry"]["prefabs"].clone();
        mismatch["registry"]["components"]
            .as_array_mut()
            .unwrap()
            .push(base["registry"]["components"][0].clone());
        assert_eq!(
            open(mismatch).unwrap_err().code,
            "SDK_PHYSICS_PREFAB_INVALID"
        );
        let mut missing = base.clone();
        missing.as_object_mut().unwrap().remove("physics");
        assert_eq!(open(missing).unwrap_err().code, "SDK_PHYSICS_UNAVAILABLE");
        let mut absent = base;
        absent.as_object_mut().unwrap().remove("physics_prefabs");
        absent["modules"][0]["code"] = json!(
            "exports.run={onFixedUpdate(ctx){if(ctx.instantiatePhysicsPrefab!==undefined)throw Error('unselected');}};"
        );
        open(absent).unwrap().step(0).unwrap();
    }
}
#[test]
fn physical_prefab_reserves_capacity_and_rejects_unauthorized_or_malformed_requests() {
    for three in [false, true] {
        let mut value = selected(
            three,
            r#"exports.run={onFixedUpdate(ctx){
 denied(()=>ctx.instantiatePhysicsPrefab({...request,instance:'foreign:new'}),'SDK_STRUCTURE_DENIED');
 denied(()=>ctx.instantiatePhysicsPrefab({...request,translation:[NaN,0]}),'SDK_NUMBER_INVALID');
 denied(()=>ctx.instantiatePhysicsPrefab({...request,extra:true}),'SDK_PHYSICS_PREFAB_INVALID');
 ctx.instantiatePhysicsPrefab(request);
 denied(()=>ctx.instantiatePhysicsPrefab({...request,instance:'fixture:other'}),'PHYSICS_CAPACITY');
}};"#,
        );
        value["physics"]["world"]["capacity"] = json!(3);
        let mut live = open(value).unwrap();
        live.step(0).unwrap();
        assert_eq!(live.physics_work().unwrap().insertions, 3);
    }
}

#[test]
fn physical_prefab_shared_budget_and_namespace_control_do_not_authorize_static_bodies() {
    for three in [false, true] {
        let mut value = selected(
            three,
            r#"exports.run={onFixedUpdate(ctx){
 if(ctx.tick===0){ctx.instantiatePhysicsPrefab(request);return;}
 ctx.commandPhysics(motion);
 denied(()=>ctx.commandPhysics({...motion,commands:[{...motion.commands[0],body:'fixture:body'}]}),'SDK_WRITE_DENIED');
 const commands=Array.from({length:85},()=>motion.commands[0]);
 for(let i=0;i<3;i++)ctx.commandPhysics({...motion,commands});
 denied(()=>ctx.instantiatePhysicsPrefab({...request,instance:'fixture:other'}),'SDK_PHYSICS_COMMAND_LIMIT');
}};"#,
        );
        value["systems"][0]["writable"] = json!([]);
        let mut live = open(value.clone()).unwrap();
        live.step(0).unwrap();
        live.step(1).unwrap();
        assert_eq!(live.physics_work().unwrap().commands_applied, 257);
        let mut other = value.clone();
        other["systems"][0]["object_namespace"] = json!("other");
        assert!(open(other).unwrap().step(0).is_err());
        // A separate callback in a different namespace cannot control the new body.
        value["modules"][0]["code"] = json!(
            value["modules"][0]["code"]
                .as_str()
                .unwrap()
                .replace("exports.run=", "exports.a=")
                .to_owned()
                + "exports.b={onFixedUpdate(ctx){if(ctx.tick===1)denied(()=>ctx.commandPhysics(motion),'SDK_WRITE_DENIED');}};"
        );
        pair(&mut value);
        value["systems"][1]["object_namespace"] = json!("other");
        // Run the foreign callback first on Tick 1 so the queue limit is not the rejection cause.
        value["systems"].as_array_mut().unwrap().reverse();
        let mut live = open(value).unwrap();
        live.step(0).unwrap();
        live.step(1).unwrap();
    }
}
