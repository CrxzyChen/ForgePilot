use super::*;
use serde_json::json;
const TIMEOUT: Duration = Duration::from_secs(1);
fn source(actors: usize) -> Value {
    let mut s = super::animation_pose_port_tests::source(actors);
    let pose = &mut s["animation"]["roots"]["definition"];
    pose["bones"][1]["pose"]["translation"] = json!([1, 0, 0]);
    pose["bones"][2]["parentId"] = json!("bone:joint1");
    pose["bones"][2]["pose"]["translation"] = json!([1, 0, 0]);
    pose["clips"][2]["tracks"][1]["target"]["id"] = json!("bone:joint3");
    pose["socket"]["boneId"] = json!("bone:joint2");
    let hash = format!("{:x}", Sha256::digest(serde_json::to_vec(pose).unwrap()));
    let source_bones = pose["bones"].clone();
    let mut receiver = source_bones.clone();
    for b in receiver.as_array_mut().unwrap() {
        b["id"] = json!(b["id"].as_str().unwrap().replace("joint", "receiver"));
        if let Some(parent) = b["parentId"].as_str() {
            b["parentId"] = json!(parent.replace("joint", "receiver"));
        }
    }
    let constraints = json!({"version":"native-controller-constraints/1","poseSourceHash":hash,"sourceBones":source_bones,"receiverBones":receiver,
        "mapping":(0..16).map(|i|json!({"sourceBoneId":format!("bone:joint{i}"),"targetBoneId":format!("bone:receiver{i}"),"translationScale":1})).collect::<Vec<_>>(),
        "ik":{"rootBoneId":"bone:receiver0","jointBoneId":"bone:receiver1","tipBoneId":"bone:receiver2","target":[1,1,0],"pole":[0,0,1],"minBend":0,"maxBend":std::f64::consts::PI,"weight":1}});
    let morph = json!({"version":"native-controller-morph/1","baseSourceHash":"a".repeat(64),"cornerIds":(0..1536).map(|i|format!("vertex:v{}",i%256)).collect::<Vec<_>>(),
        "targets":[{"id":"morph:lift","name":"Lift","defaultWeight":0,"deltas":[{"vertexId":"vertex:v0","position":[0,0.1,0],"normal":null,"tangent":null}]},
            {"id":"morph:spread","name":"Spread","defaultWeight":0,"deltas":[{"vertexId":"vertex:v1","position":[0.1,0,0],"normal":null,"tangent":null}]}],"partTransform":null});
    s["animation"]["version"] = json!("native-animation-clocks/7");
    s["animation"]["deformations"] = json!({"constraints":constraints,"morph":morph,"bindings":[]});
    for pair in s["components"].as_array_mut().unwrap() {
        if pair[1]["component_type"] == "animation:root-state" {
            pair[1]["value"]["sourceHash"] = json!(hash);
        }
    }
    let defaults = json!({"targetX":1,"targetY":1,"targetZ":0,"poleX":0,"poleY":0,"poleZ":1,"weight":1,"morphA":0.25,"morphB":-0.25});
    s["registry"]["components"].as_array_mut().unwrap().push(json!({"type":"animation:deformation-parameters","label":"Deformation inputs",
        "fields":defaults.as_object().unwrap().iter().map(|(name,v)|json!({"name":name,"type":"number","default":v})).collect::<Vec<_>>()}));
    for i in 0..actors {
        let key =
            json!({"object":format!("actor:actor-{i:02}"),"component":"instance:deformation"});
        s["animation"]["deformations"]["bindings"]
            .as_array_mut()
            .unwrap()
            .push(json!({"instance":format!("animation-instance:actor-{i:02}"),"key":key}));
        let mut value = defaults.clone();
        value["targetY"] = json!(1. + i as f64 * 0.01);
        value["morphA"] = json!(i as f64 / 32.);
        s["components"]
            .as_array_mut()
            .unwrap()
            .push(json!([key,{"component_type":"animation:deformation-parameters","value":value}]));
        s["systems"][0]["writable"]
            .as_array_mut()
            .unwrap()
            .push(key);
    }
    s
}
fn open(s: Value) -> Result<NativeExecution<ComponentSchemas>, ExecutionError> {
    serde_json::from_value::<NativeProgram>(s)
        .unwrap()
        .open(TIMEOUT)
}
fn near(a: f64, b: f64) {
    assert!((a - b).abs() < 1e-8, "{a} != {b}");
}
#[test]
fn animation_deformation_thirty_two_independent_profiles_targets_masks_sockets_and_root_consumption()
 {
    if let Ok(path) = std::env::var("R15_DEFORMATION_TRANSPORT_FIXTURE") {
        std::fs::write(path, serde_json::to_vec(&source(2)).unwrap()).unwrap();
    }
    let s = source(32);
    let req = super::animation_pose_port_tests::requests(&s, 32);
    let mut live = open(s).unwrap();
    for tick in 0..600 {
        live.step(tick).unwrap();
        if [0, 126, 250, 300, 331, 421, 480, 599].contains(&tick) {
            let before = live.checkpoint();
            let work = live.world_work();
            let physics = live.physics_work();
            let poses = live.prepare_animation_poses(&req).unwrap();
            for (i, p) in poses.iter().enumerate() {
                assert_eq!(p.version, "native-animation-pose-snapshot/2");
                assert_eq!(p.bone_worlds.len(), 16);
                assert_eq!(p.poses.len(), 17);
                assert!(!p.poses.contains_key("bone:joint0"));
                assert!(p.poses.contains_key("node:prop"));
                let tip = &p.bone_worlds["bone:receiver2"];
                near(tip[12], 1.);
                near(tip[13], 1. + i as f64 * 0.01);
                near(tip[14], 0.);
                let socket = p.socket_world;
                let offset: [f64; 3] = std::array::from_fn(|a| tip[12 + a] + tip[4 + a] * 0.25);
                for a in 0..3 {
                    near(
                        socket[12 + a],
                        [10., 20., 30.][a] + [2., 3., 4.][a] * offset[a],
                    );
                }
                assert_eq!(p.poses["bone:receiver0"].translation, [0.; 3]);
                let metadata = p.deformation.as_ref().unwrap();
                assert_eq!(metadata.morph_base_hash, "a".repeat(64));
                near(metadata.morph_weights["morph:lift"], i as f64 / 32.);
                near(metadata.morph_weights["morph:spread"], -0.25);
            }
            assert_eq!(live.world_work(), work);
            assert_eq!(live.physics_work(), physics);
            assert_eq!(live.checkpoint(), before);
        }
    }
    assert_eq!(live.physics_work().unwrap().steps, 600);
    assert_eq!(live.physics_work().unwrap().commands_applied, 19200);
    assert_eq!(live.world_work().query_candidates_visited, 32);
}

#[test]
fn animation_deformation_structural_extra_missing_and_disabled_inputs_reject_before_solver() {
    for mode in 0..3 {
        let mut s = source(2);
        let code = match mode {
            0 => {
                "ctx.addTypedComponent('actor:actor-01','instance:extra','animation:deformation-parameters',{targetX:1,targetY:1,targetZ:0,poleX:0,poleY:0,poleZ:1,weight:1,morphA:0,morphB:0});"
            }
            1 => "ctx.removeComponent('actor:actor-01','instance:deformation');",
            _ => "ctx.setComponentEnabled('actor:actor-01','instance:deformation',false);",
        };
        s["modules"][0]["code"] = json!(format!("exports.run={{onFixedUpdate(ctx){{{code}}}}};"));
        let mut live = open(s).unwrap();
        let before = live.checkpoint();
        assert_eq!(
            live.step(0).unwrap_err().code,
            "SDK_ANIMATION_DEFORMATION_INVALID",
            "mode {mode}"
        );
        assert_eq!(live.checkpoint(), before);
        assert_eq!(live.physics_work().unwrap().steps, 0);
        assert_eq!(live.physics_work().unwrap().commands_applied, 0);
    }
}
#[test]
fn animation_deformation_guest_scalar_writes_are_committed_not_engine_owned_and_late_bounds_rollback()
 {
    let mut s = source(32);
    s["modules"][0]["code"] = json!(
        "exports.run={onFixedUpdate(ctx){for(let i=0;i<32;i++){const obj='actor:actor-'+String(i).padStart(2,'0');ctx.writeField(obj,'instance:deformation','/targetY',1.5);ctx.writeField(obj,'instance:deformation','/morphA',.5);}if(ctx.tick===1)ctx.writeField('actor:actor-31','instance:deformation','/morphB',2);}};"
    );
    let req = super::animation_pose_port_tests::requests(&s, 32);
    let mut live = open(s).unwrap();
    live.step(0).unwrap();
    let poses = live.prepare_animation_poses(&req).unwrap();
    for p in poses {
        near(p.bone_worlds["bone:receiver2"][13], 1.5);
        near(p.deformation.unwrap().morph_weights["morph:lift"], 0.5);
    }
    let before = live.checkpoint();
    let work = live.physics_work().unwrap();
    let error = live.step(1).unwrap_err();
    assert_eq!(error.code, "SDK_ANIMATION_DEFORMATION_INVALID");
    assert_eq!(live.checkpoint(), before);
    assert_eq!(live.physics_work().unwrap().steps, work.steps);
    assert_eq!(
        live.physics_work().unwrap().commands_applied,
        work.commands_applied
    );
    assert_eq!(
        live.prepare_animation_poses(&req).unwrap_err().code,
        "SDK_SESSION_FAILED"
    );
}
#[test]
fn animation_deformation_complete_memory_wire_future_outputs_and_profile_revision_match() {
    let s = source(2);
    let req = super::animation_pose_port_tests::requests(&s, 2);
    let mut live = open(s.clone()).unwrap();
    for tick in 0..480 {
        live.step(tick).unwrap();
    }
    let saved = live.capture_physics_checkpoint().unwrap();
    let mut memory = open(s.clone())
        .unwrap()
        .restore_physics_checkpoint(&saved)
        .unwrap();
    let mut wire = open(s.clone())
        .unwrap()
        .restore_untrusted_physics(saved.to_transfer().unwrap().read().unwrap())
        .unwrap();
    for tick in 480..600 {
        let p = live.prepare_animation_poses(&req).unwrap();
        assert_eq!(p, memory.prepare_animation_poses(&req).unwrap());
        assert_eq!(p, wire.prepare_animation_poses(&req).unwrap());
        let r = live.step(tick).unwrap();
        assert_eq!(r, memory.step(tick).unwrap());
        assert_eq!(r, wire.step(tick).unwrap());
    }
    assert_eq!(live.checkpoint(), memory.checkpoint());
    assert_eq!(live.checkpoint(), wire.checkpoint());
    let mut changed = s;
    changed["animation"]["deformations"]["morph"]["targets"][0]["defaultWeight"] = json!(0.5);
    assert_eq!(
        open(changed)
            .unwrap()
            .restore_physics_checkpoint(&saved)
            .unwrap_err()
            .code,
        "SDK_REVISION_CONFLICT"
    );
}
#[test]
fn animation_deformation_cold_profiles_input_sets_versions_keys_and_foreign_bones_reject() {
    let good = source(2);
    for mode in 0..13 {
        let mut s = good.clone();
        match mode {
            0 => s["animation"]["version"] = json!("native-animation-clocks/6"),
            1 => s["animation"]["deformations"] = Value::Null,
            2 => {
                s["animation"]["deformations"]["bindings"][1]["instance"] =
                    json!("animation-instance:foreign")
            }
            3 => {
                s["animation"]["deformations"]["bindings"][1]["key"] =
                    s["animation"]["controllers"]["bindings"][1]["parameters"].clone()
            }
            4 => {
                s["animation"]["deformations"]["constraints"]["poseSourceHash"] =
                    json!("f".repeat(64))
            }
            5 => {
                s["animation"]["deformations"]["constraints"]["sourceBones"][1]["pose"]["translation"] =
                    json!([2, 0, 0])
            }
            6 => s["animation"]["deformations"]["morph"]["cornerIds"] = json!([]),
            7 => s["animation"]["deformations"]["morph"]["targets"][0]["defaultWeight"] = json!(2),
            8 => {
                s["animation"]["deformations"]
                    .as_object_mut()
                    .unwrap()
                    .remove("bindings");
            }
            12 => {
                s["animation"]["deformations"]["morph"]["oversize"] = json!("x".repeat(256 * 1024))
            }
            _ => {
                let pair = s["components"]
                    .as_array_mut()
                    .unwrap()
                    .iter_mut()
                    .find(|p| {
                        p[0]["object"] == "actor:actor-01"
                            && p[0]["component"] == "instance:deformation"
                    })
                    .unwrap();
                match mode {
                    9 => pair[1]["enabled"] = json!(false),
                    10 => pair[1]["value"]["weight"] = json!(-1),
                    _ => pair[1]["value"]["foreign"] = json!(0),
                }
            }
        }
        match serde_json::from_value::<NativeProgram>(s) {
            Ok(p) => assert!(p.open(TIMEOUT).is_err(), "mode {mode}"),
            Err(_) => {}
        }
    }
}

#[test]
fn captured_pose_input_survives_world_advance_cancel_and_owner_drop_without_reparse() {
    fn send_sync<T:Send+Sync>(){} send_sync::<crate::native_execution::CapturedAnimationPoses>();
    let s=source(32);let req=super::animation_pose_port_tests::requests(&s,32);
    let mut live=open(s).unwrap(); live.step(0).unwrap();
    let before=live.checkpoint();
    let input=live.capture_animation_poses(&req).unwrap();
    assert_eq!(input.version(),"native-captured-animation-input/1");
    assert_eq!(input.revision(),live.revision());assert_eq!(input.tick(),1);assert_eq!(input.len(),32);
    assert!(input.retained_bytes()>32*16*8 && input.retained_bytes()<256*1024);
    let expected=live.prepare_animation_poses(&req).unwrap();
    assert_eq!(live.checkpoint(),before);
    for tick in 1..8 {live.step(tick).unwrap();}
    assert_ne!(live.prepare_animation_poses(&req).unwrap(),expected);
    live.cancellation_handle().cancel();
    assert!(live.capture_animation_poses(&req).is_err());
    drop(live);
    let actual=std::thread::spawn(move||{let first=input.sample().unwrap();assert_eq!(input.sample().unwrap(),first);first}).join().unwrap();
    assert_eq!(actual,expected);
}

#[path = "pause_composition_tests.rs"]
mod pause_composition_tests;
