use super::*;
use serde_json::json;
const TIMEOUT: Duration = Duration::from_secs(1);
fn pose() -> Value {
    json!({"version":"native-controller-pose/1","nodes":[],"bones":(0..16).map(|i|json!({"id":format!("bone:joint{i}"),"parentId":if i==0{Value::Null}else{json!("bone:joint0")},"pose":{"translation":[0,0,0],"rotation":[0,0,0,1],"scale":[1,1,1]}})).collect::<Vec<_>>(),
        "clips":[{"id":"clip:idle","durationTicks":60,"tracks":[]},{"id":"clip:attack","durationTicks":60,"tracks":[]},{"id":"clip:walk","durationTicks":60,"tracks":[{"id":"track:root","target":{"kind":"bone","id":"bone:joint0"},"path":"translation","interpolation":"LINEAR","keys":[{"id":"key:root-a","tick":0,"value":[0,0,0]},{"id":"key:root-b","tick":60,"value":[1,0,0]}]}]}],
        "rootBoneId":"bone:joint0","mask":(0..16).map(|i|json!({"boneId":format!("bone:joint{i}"),"weight":if i>=8{1}else{0}})).collect::<Vec<_>>(),"layerWeight":0.5,
        "socket":{"id":"socket:hand","boneId":"bone:joint15","offset":[1,0,0,0,0,1,0,0,0,0,1,0,0,0.25,0,1]}})
}
pub(super) fn source(actors: usize) -> Value {
    let mut s = super::animation_controller_tests::source(actors);
    let pose = pose();
    let hash = format!("{:x}", Sha256::digest(serde_json::to_vec(&pose).unwrap()));
    s["animation"]["version"] = json!("native-animation-clocks/5");
    s["animation"]["roots"] = json!({"definition":pose,"bindings":[]});
    s["physics"] = json!({"version":"native-physics/3","world":{"dimension":"3d","gravity":[0,0,0],"capacity":actors+1,"bodies":[]}});
    s["engine_write_policy"] = json!({"version":"native-engine-write-policy/1","components":[]});
    s["systems"][0]["object_namespace"] = json!("actor");
    s["registry"]["components"].as_array_mut().unwrap().push(json!({"type":"core:transform3d","label":"Transform","fields":[{"name":"position","type":"vec3","default":{"x":0,"y":0,"z":0}},{"name":"rotation","type":"vec3","default":{"x":0,"y":0,"z":0}},{"name":"scale","type":"vec3","default":{"x":1,"y":1,"z":1}}]}));
    let default = json!({"version":"native-animation-root-state/1","sourceHash":hash,"instanceId":"animation-instance:actor-00","bodyId":"body:actor-00","tick":0,"deltaX":0,"deltaZ":0});
    s["registry"]["components"].as_array_mut().unwrap().push(json!({"type":"animation:root-state","label":"Root receipt","fields":default.as_object().unwrap().iter().map(|(name,v)|json!({"name":name,"type":if v.is_number(){"number"}else{"string"},"default":v})).collect::<Vec<_>>()}));
    for i in 0..=actors {
        let wall = i == actors;
        let object = if wall {
            "actor:wall".into()
        } else {
            format!("actor:actor-{i:02}")
        };
        let body = if wall {
            "body:wall".into()
        } else {
            format!("body:actor-{i:02}")
        };
        let transform = json!({"object":object,"component":"instance:transform"});
        let position = if wall {
            [1.5, 0.0, 3.0]
        } else {
            [0.0, 0.0, i as f64 * 3.0]
        };
        let angle = if i == 2 && !wall {
            std::f64::consts::FRAC_PI_2
        } else {
            0.0
        };
        s["physics"]["world"]["bodies"].as_array_mut().unwrap().push(json!({"id":body,"transform":transform,"motion":if wall{"fixed"}else{"kinematic"},"position":position,"velocity":[0,0,0],"orientation":{"kind":"quaternion","xyzw":[0,(angle/2.0).sin(),0,(angle/2.0).cos()]},"shape":if wall{json!({"kind":"box","half_extents":[0.25,2,0.5]})}else{json!({"kind":"capsule","half_height":0.5,"radius":0.25})},"density":1,"restitution":0,"friction":0.5,"sensor":false,"memberships":4294967295u32,"filter":4294967295u32}));
        s["engine_write_policy"]["components"]
            .as_array_mut()
            .unwrap()
            .push(transform.clone());
        s["components"].as_array_mut().unwrap().push(json!([transform,{"component_type":"core:transform3d","value":{"position":{"x":position[0],"y":position[1],"z":position[2]},"rotation":{"x":0,"y":angle.to_degrees(),"z":0},"scale":{"x":1,"y":1,"z":1}}}]));
        s["systems"][0]["writable"]
            .as_array_mut()
            .unwrap()
            .push(transform);
        if wall {
            s["objects"].as_array_mut().unwrap().push(json!(object));
            continue;
        }
        let key = json!({"object":object,"component":"instance:root"});
        let instance = format!("animation-instance:actor-{i:02}");
        s["animation"]["roots"]["bindings"]
            .as_array_mut()
            .unwrap()
            .push(json!({"instance":instance,"body":body,"key":key}));
        let mut value = default.clone();
        value["instanceId"] = json!(instance);
        value["bodyId"] = json!(body);
        s["components"]
            .as_array_mut()
            .unwrap()
            .push(json!([key,{"component_type":"animation:root-state","value":value}]));
    }
    // Component-authoritative physics derives the quaternion once; a duplicate
    // f32 quaternion can disagree at the90-degree Euler boundary.
    for body in s["physics"]["world"]["bodies"].as_array_mut().unwrap() {
        body.as_object_mut().unwrap().remove("position");
        body.as_object_mut().unwrap().remove("orientation");
    }
    s["modules"][0]["code"] = json!(s["modules"][0]["code"].as_str().unwrap().replace(
        "onEvent(e,ctx){",
        "onEvent(e,ctx){if(e.sourceSystem==='engine:physics')return;"
    ));
    s
}
fn open(s: Value) -> Result<NativeExecution<ComponentSchemas>, ExecutionError> {
    serde_json::from_value::<NativeProgram>(s)
        .unwrap()
        .open(TIMEOUT)
}
fn component<'a>(
    saved: &'a crate::native_execution::NativeCheckpoint,
    actor: usize,
    name: &str,
) -> &'a Value {
    &saved
        .components
        .iter()
        .find(|(k, _)| k.object == format!("actor:actor-{actor:02}") && k.component == name)
        .unwrap()
        .1
        .value
}
#[test]
fn animation_roots_thirty_two_controllers_pause_speed_obstruction_orientation_and_complete_save() {
    let s = source(32);
    let mut live = open(s.clone()).unwrap();
    let mut expected = 0.0;
    for tick in 0..33 {
        live.step(tick).unwrap();
        let saved = live.checkpoint();
        expected += component(&saved, 3, "instance:root")["deltaX"]
            .as_f64()
            .unwrap();
    }
    let saved = live.capture_physics_checkpoint().unwrap();
    let mut memory = open(s.clone())
        .unwrap()
        .restore_physics_checkpoint(&saved)
        .unwrap();
    let mut wire = open(s)
        .unwrap()
        .restore_untrusted_physics(saved.to_transfer().unwrap().read().unwrap())
        .unwrap();
    for tick in 33..180 {
        let receipt = live.step(tick).unwrap();
        assert_eq!(receipt, memory.step(tick).unwrap());
        assert_eq!(receipt, wire.step(tick).unwrap());
        expected += component(&live.checkpoint(), 3, "instance:root")["deltaX"]
            .as_f64()
            .unwrap();
    }
    let saved = live.checkpoint();
    assert_eq!(saved, memory.checkpoint());
    assert_eq!(saved, wire.checkpoint());
    assert_eq!(
        component(&saved, 0, "instance:transform")["position"]["x"].as_f64(),
        Some(0.0)
    );
    let blocked = component(&saved, 1, "instance:transform")["position"]["x"]
        .as_f64()
        .unwrap();
    assert!(
        blocked > 0.5 && blocked < 1.1 && blocked < expected,
        "{blocked} / {expected}"
    );
    for actor in 3..32 {
        assert!(
            (component(&saved, actor, "instance:transform")["position"]["x"]
                .as_f64()
                .unwrap()
                - expected)
                .abs()
                < 1e-4
        );
    }
    assert!(
        component(&saved, 2, "instance:transform")["position"]["x"]
            .as_f64()
            .unwrap()
            .abs()
            < 1e-5
    );
    assert!(
        (component(&saved, 2, "instance:transform")["position"]["z"]
            .as_f64()
            .unwrap()
            - (6.0 - expected))
            .abs()
            < 1e-4
    );
    let work = live.physics_work().unwrap();
    assert_eq!(work.steps, 180);
    assert_eq!(work.commands_applied, 5760);
    assert_eq!(work.commands_queued, 5760);
    assert_eq!(work.query_requests, 5760);
    for actor in 0..32 {
        assert_eq!(
            component(&saved, actor, "instance:root")["tick"],
            json!(180)
        );
    }
}
#[test]
fn animation_roots_guest_parameter_mailbox_and_ordinary_writer_fail_before_solver() {
    for mode in 0..4 {
        let mut s = source(32);
        let code = match mode {
            0 => {
                "exports.run={onFixedUpdate(ctx){ctx.writeField('actor:actor-31','instance:parameters','/p_speed',1);throw Error('injected');}};"
            }
            1 => {
                "exports.run={onFixedUpdate(ctx){ctx.writeField('actor:actor-31','instance:parameters','/p_speed',2);}};"
            }
            2 => {
                "exports.run={onFixedUpdate(ctx){ctx.moveCharacter({body:'body:actor-01',translation:[0.1,0,0]});}};"
            }
            _ => {
                "exports.run={onFixedUpdate(ctx){for(let i=0;i<32;i++){ctx.writeField('actor:actor-'+String(i).padStart(2,'0'),'instance:parameters','/p_speed',1);ctx.controlAnimation({instance:'animation-instance:actor-'+String(i).padStart(2,'0'),control:{op:'speed',numerator:16,denominator:1}});}for(let i=0;i<256;i++)ctx.emit('game:custom',{});}};"
            }
        };
        s["modules"][0]["code"] = json!(code);
        let mut live = open(s).unwrap();
        let before = live.checkpoint();
        let e = live.step(0).unwrap_err();
        assert_eq!(
            e.code,
            match mode {
                0 => "SDK_SYSTEM_FAILED",
                1 => "SDK_ANIMATION_CONTROLLER_INVALID",
                2 => "SDK_PHYSICS_COMMAND_CONFLICT",
                _ => "SDK_EVENT_LIMIT",
            }
        );
        assert_eq!(live.checkpoint(), before);
        assert_eq!(live.physics_work().unwrap().steps, 0);
        assert_eq!(live.physics_work().unwrap().commands_applied, 0);
        let queued=match mode {2=>1,3=>32,_=>0};
        assert_eq!(live.physics_work().unwrap().commands_queued,queued);
        assert_eq!(live.physics_work().unwrap().commands_discarded,queued);
        assert_eq!(live.step(0).unwrap_err().code, "SDK_SESSION_FAILED");
    }
}
#[test]
fn animation_roots_source_sets_hashes_body_kind_catalog_and_root_write_ownership_reject() {
    for negative in 0..16 {
        let mut s = source(2);
        match negative {
            0 => {
                s["animation"]["roots"]["bindings"]
                    .as_array_mut()
                    .unwrap()
                    .pop();
            }
            1 => s["animation"]["roots"]["bindings"][1]["body"] = json!("body:actor-00"),
            2 => {
                s["animation"]["roots"]["bindings"][1]["key"] =
                    s["animation"]["bindings"][1]["key"].clone()
            }
            3 => s["physics"]["world"]["bodies"][0]["motion"] = json!("dynamic"),
            4 => s["physics"]["world"]["bodies"][0]["shape"] = json!({"kind":"ball","radius":0.25}),
            5 => s["animation"]["roots"]["definition"]["clips"][0]["durationTicks"] = json!(61),
            6 => s["animation"]["version"] = json!("native-animation-clocks/4"),
            7 => {
                s.as_object_mut().unwrap().remove("physics");
            }
            8 => s["animation"]["roots"]["bindings"][0]["body"] = json!("body:unknown"),
            9 => {
                s["components"]
                    .as_array_mut()
                    .unwrap()
                    .retain(|pair| pair[0]["component"] != "instance:root");
            }
            10 => {
                for pair in s["components"].as_array_mut().unwrap() {
                    if pair[0]["component"] == "instance:root" {
                        pair[1]["enabled"] = json!(false);
                    }
                }
            }
            11 => {
                for pair in s["components"].as_array_mut().unwrap() {
                    if pair[0]["component"] == "instance:root" {
                        pair[1]["value"]["sourceHash"] = json!("c".repeat(64));
                    }
                }
            }
            12 => {
                for pair in s["components"].as_array_mut().unwrap() {
                    if pair[0]["component"] == "instance:root" {
                        pair[1]["value"]["tick"] = json!(1);
                    }
                }
            }
            13 => s["physics"]["world"]["bodies"][0]["sensor"] = json!(true),
            14 => s["animation"]["roots"]["bindings"][0]["key"]["object"] = json!("actor:wall"),
            _ => {for pair in s["components"].as_array_mut().unwrap(){if pair[1]["component_type"]=="animation:clock" {pair[1]["value"]["loop"]=json!(false);}}},
        };
        assert!(open(s).is_err(), "negative {negative}");
    }
    let mut s = source(1);
    s["animation"]["roots"] = Value::Null;
    assert!(serde_json::from_value::<NativeProgram>(s).is_err());
    assert!(open(source(33)).is_err());
    let mut s = source(1);
    s["systems"][0]["writable"]
        .as_array_mut()
        .unwrap()
        .push(json!({"object":"actor:actor-00","component":"instance:root"}));
    s["modules"][0]["code"] = json!(
        "exports.run={onFixedUpdate(ctx){try{ctx.writeField('actor:actor-00','instance:root','/deltaX',1);}catch(e){if(e.code==='SDK_ENGINE_WRITE_DENIED')return;throw e;}throw Error('root write bypass');}};"
    );
    let mut live = open(s).unwrap();
    live.step(0).unwrap();
    assert_eq!(
        component(&live.checkpoint(), 0, "instance:root")["deltaX"].as_f64(),
        Some(0.0)
    );
}
#[test]
fn animation_roots_complete_restore_rejects_forged_consumption_receipts_without_replay() {
    let s = source(2);
    let mut live = open(s.clone()).unwrap();
    for tick in 0..20 {
        live.step(tick).unwrap();
    }
    let saved = live.capture_physics_checkpoint().unwrap();
    for (field, value) in [
        ("sourceHash", json!("c".repeat(64))),
        ("instanceId", json!("animation-instance:foreign")),
        ("bodyId", json!("body:foreign")),
        ("tick", json!(19)),
        ("deltaX", json!(0.25)),
        ("extra", json!(true)),
    ] {
        // Replace only a canonical JSON component inside the exported envelope;
        // rehashing integrity does not grant source/state admission.
        let original = component(&live.checkpoint(), 1, "instance:root").clone();
        let mut changed = original.clone();
        changed[field] = value;
        let bytes = saved.encode_untrusted().unwrap();
        let size = u32::from_le_bytes(bytes[8..12].try_into().unwrap()) as usize;
        let metadata = std::str::from_utf8(&bytes[48..48 + size]).unwrap();
        let before = serde_json::to_string(&original).unwrap();
        assert_eq!(metadata.matches(&before).count(), 1);
        let metadata = metadata.replace(&before, &serde_json::to_string(&changed).unwrap());
        let solver = &bytes[48 + size..];
        let mut hash = Sha256::new();
        hash.update(b"native-physics-execution-save/1");
        hash.update((metadata.len() as u32).to_le_bytes());
        hash.update((solver.len() as u32).to_le_bytes());
        hash.update(metadata.as_bytes());
        hash.update(solver);
        let mut forged = bytes[..16].to_vec();
        forged[8..12].copy_from_slice(&(metadata.len() as u32).to_le_bytes());
        forged.extend_from_slice(&hash.finalize());
        forged.extend_from_slice(metadata.as_bytes());
        forged.extend_from_slice(solver);
        let admitted =
            crate::native_execution::UntrustedNativePhysicsCheckpoint::read(forged.as_slice())
                .unwrap();
        assert!(
            open(s.clone())
                .unwrap()
                .restore_untrusted_physics(admitted)
                .is_err(),
            "{field}"
        );
    }
    let mut changed = s.clone();
    changed["animation"]["roots"]["definition"]["clips"][2]["tracks"][0]["keys"][1]["value"] =
        json!([2, 0, 0]);
    let changed_hash = format!(
        "{:x}",
        Sha256::digest(serde_json::to_vec(&changed["animation"]["roots"]["definition"]).unwrap())
    );
    for pair in changed["components"].as_array_mut().unwrap() {
        if pair[1]["component_type"] == "animation:root-state" {
            pair[1]["value"]["sourceHash"] = json!(changed_hash);
        }
    }
    assert_eq!(
        open(changed)
            .unwrap()
            .restore_physics_checkpoint(&saved)
            .unwrap_err()
            .code,
        "SDK_REVISION_CONFLICT"
    );
    assert!(
        serde_json::from_value::<NativeProgram>(s)
            .unwrap()
            .restore(live.checkpoint(), TIMEOUT)
            .is_err()
    );
    let before = live.physics_work().unwrap().commands_applied;
    live.step(20).unwrap();
    assert_eq!(live.physics_work().unwrap().commands_applied - before, 2);
}
