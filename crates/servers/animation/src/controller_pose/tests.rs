use super::*;
use glam::{DQuat, DVec3};
use serde_json::json;
mod source_reuse { include!("source_pose_cache_tests.rs"); }
fn definition() -> serde_json::Value {
    let bones:Vec<_>=(0..16).map(|i|json!({"id":format!("bone:joint{i}"),"parentId":if i==0{Value::Null}else{json!("bone:joint0")},
        "pose":{"translation":[0,0,0],"rotation":[0,0,0,1],"scale":[1,1,1]}})).collect();
    let channel = |clip: &str, bone: &str, end: [f64; 3]| {
        json!({"id":format!("track:{clip}-{bone}"),"target":{"kind":"bone","id":format!("bone:{bone}")},"path":"translation","interpolation":"LINEAR",
        "keys":[{"id":format!("key:{clip}-{bone}-a"),"tick":0,"value":[0,0,0]},{"id":format!("key:{clip}-{bone}-b"),"tick":60,"value":end}]})
    };
    json!({"version":"native-controller-pose/1","nodes":[],"bones":bones,
        "clips":[{"id":"clip:idle","durationTicks":60,"tracks":[]},
            {"id":"clip:walk","durationTicks":60,"tracks":[channel("walk","joint0",[1.0,0.0,0.0]),channel("walk","joint3",[0.0,1.0,0.0])]},
            {"id":"clip:attack","durationTicks":60,"tracks":[channel("attack","joint15",[0.0,2.0,0.0])]}],
        "rootBoneId":"bone:joint0","mask":(0..16).map(|i|json!({"boneId":format!("bone:joint{i}"),"weight":if i>=8 {1}else{0}})).collect::<Vec<_>>(),"layerWeight":0.5,
        "socket":{"id":"socket:hand","boneId":"bone:joint15","offset":DMat4::from_translation(DVec3::new(0.0,0.25,0.0)).to_cols_array()}})
}
use serde_json::Value;
fn program(d: Value) -> PoseProgram {
    PoseProgram::parse(&serde_json::to_vec(&d).unwrap(), &"a".repeat(64)).unwrap()
}
#[test]
fn source_sample_cache_validates_absolute_phase_clip_and_loop_endpoint_before_hits() {
    let d=definition();let p=program(d.clone());
    for id in ["clip:idle","clip:walk","clip:attack"] {
        let raw:Clip=serde_json::from_value(d["clips"].as_array().unwrap().iter().find(|c|c["id"]==id).unwrap().clone()).unwrap();
        for absolute in [-0.0,0.0,0.125,59.999,60.0,60.125,120.0,MAX_SAFE] {
            for looping in [false,true] {
                let local=if looping {absolute%60.0}else{absolute.min(60.0)};
                let expected=sample_clip_at(&raw,&p.nodes,&p.bones,local).unwrap().1;
                for _ in 0..2 {let actual=p.poses(id,absolute,looping).unwrap();for (key,e) in &expected {let a=&actual[key];assert_eq!(a.translation.map(f64::to_bits),e.translation.map(f64::to_bits));assert_eq!(a.rotation.map(f64::to_bits),e.rotation.map(f64::to_bits));assert_eq!(a.scale.map(f64::to_bits),e.scale.map(f64::to_bits));}}
            }
        }
    }
    for value in [-1.0,f64::NAN,f64::INFINITY,MAX_SAFE+1.0] {assert_eq!(p.poses("clip:idle",value,true).unwrap_err(),"Controller pose source phase");}
    assert_eq!(p.poses("clip:missing",0.0,true).unwrap_err(),"Unknown controller pose clip");
    let mut changed=d;changed["clips"][1]["tracks"][0]["keys"][1]["value"]=json!([9,0,0]);let replacement=program(changed);
    assert_ne!(p.poses("clip:walk",30.0,true).unwrap()["bone:joint0"].translation,replacement.poses("clip:walk",30.0,true).unwrap()["bone:joint0"].translation);
}
fn stream(clip: &str, phase: f64) -> PoseStreams {
    PoseStreams {
        target_clip: clip.into(),
        target_phase: phase,
        origin: None,
    }
}
fn near(a: f64, b: f64) {
    assert!((a - b).abs() < 1e-12, "{a} != {b}");
}

#[test]
fn sixteen_bone_crossfade_upper_mask_and_affine_socket_preserve_actor_transform() {
    let mut d = definition();
    d["nodes"] = json!([{"id":"node:mesh","parentId":null,"pose":{"translation":[0,0,0],"rotation":[0,0,0,1],"scale":[1,1,1]}}]);
    d["clips"][1]["tracks"].as_array_mut().unwrap().push(json!({"id":"track:node","target":{"kind":"node","id":"node:mesh"},"path":"translation","interpolation":"LINEAR","keys":[{"id":"key:node-a","tick":0,"value":[0,0,0]},{"id":"key:node-b","tick":60,"value":[0,0,2]}]}));
    let q = DQuat::from_rotation_z(std::f64::consts::FRAC_PI_2);
    d["bones"][15]["pose"]["rotation"] = json!(q.to_array());
    d["bones"][15]["pose"]["scale"] = json!([2, 1, 3]);
    let p = program(d);
    let mut actor = DMat4::from_scale_rotation_translation(
        DVec3::new(2.0, 3.0, 4.0),
        DQuat::from_rotation_y(0.7),
        DVec3::new(5.0, 6.0, 7.0),
    );
    // Preserve a finite non-TRS affine shear supplied by the world hierarchy.
    actor.y_axis.x += 0.25;
    let streams = PoseStreams {
        target_clip: "clip:walk".into(),
        target_phase: 30.0,
        origin: Some(("clip:idle".into(), 30.0, 0.5)),
    };
    let output = p
        .sample(
            &streams,
            1.0,
            Some(LayerTime {
                absolute_tick: 30.0,
                looping: true,
            }),
            &actor.to_cols_array(),
        )
        .unwrap();
    assert_eq!(output.poses.len(), 17);
    assert_eq!(output.bone_worlds.len(), 16);
    assert_eq!(output.node_worlds.len(), 1);
    near(output.poses["node:mesh"].translation[2], 0.5);
    near(output.node_worlds["node:mesh"].w_axis.z, 0.5);
    near(output.poses["bone:joint3"].translation[1], 0.25);
    near(output.poses["bone:joint15"].translation[1], 0.5);
    assert_eq!(output.poses["bone:joint0"].translation, [0.0; 3]);
    near(output.root_delta[0], 1.0 / 120.0);
    let expected = actor
        * DMat4::from_scale_rotation_translation(
            DVec3::new(2.0, 1.0, 3.0),
            q,
            DVec3::new(0.0, 0.5, 0.0),
        )
        * DMat4::from_translation(DVec3::new(0.0, 0.25, 0.0));
    for (a, b) in output.socket_world.iter().zip(expected.to_cols_array()) {
        near(*a, b);
    }
    assert_eq!(output.socket_id, "socket:hand");
}

#[test]
fn root_intervals_remain_continuous_across_loops_pause_and_reverse_crossfade() {
    let p = program(definition());
    let identity = DMat4::IDENTITY.to_cols_array();
    let mut total = 0.0;
    for phase in 1..=180 {
        let out = p
            .sample(&stream("clip:walk", phase as f64), 1.0, None, &identity)
            .unwrap();
        assert_eq!(
            p.sample_root_delta(&stream("clip:walk", phase as f64), 1.0)
                .unwrap(),
            out.root_delta
        );
        near(out.root_delta[0], 1.0 / 60.0);
        assert_eq!(out.root_delta[1..], [0.0, 0.0]);
        total += out.root_delta[0];
        assert_eq!(out.poses["bone:joint0"].translation, [0.0; 3]);
    }
    near(total, 3.0);
    let paused = p
        .sample(&stream("clip:walk", 180.0), 0.0, None, &identity)
        .unwrap();
    assert_eq!(paused.root_delta, [0.0; 3]);
    let reverse = PoseStreams {
        target_clip: "clip:idle".into(),
        target_phase: 1.0,
        origin: Some(("clip:walk".into(), 181.0, 1.0 / 15.0)),
    };
    let out = p.sample(&reverse, 1.0, None, &identity).unwrap();
    assert_eq!(p.sample_root_delta(&reverse, 1.0).unwrap(), out.root_delta);
    near(out.root_delta[0], 14.0 / 900.0);
    assert!(out.root_delta[0] > 0.0);
    near(
        p.sample(&stream("clip:walk", 32.0), 16.0, None, &identity)
            .unwrap()
            .root_delta[0],
        16.0 / 60.0,
    );
}

#[test]
fn thirty_two_independent_actor_streams_prepare_one_detached_pose_each() {
    let p = program(definition());
    let identity = DMat4::IDENTITY.to_cols_array();
    let ids: Vec<_> = (0..32)
        .map(|i| format!("animation-instance:actor-{i}"))
        .collect();
    let streams: Vec<_> = (0..32)
        .map(|i| {
            stream(
                if i % 2 == 0 { "clip:idle" } else { "clip:walk" },
                (i + 1) as f64,
            )
        })
        .collect();
    let inputs: Vec<_> = ids
        .iter()
        .zip(&streams)
        .map(|(instance, streams)| ActorPoseInput {
            instance,
            streams,
            effective_delta: 1.0,
            layer: None,
            actor_world: &identity,
        })
        .collect();
    let outputs = p.prepare_batch(&inputs).unwrap();
    assert_eq!(outputs.len(), 32);
    for (i, out) in outputs.iter().enumerate() {
        near(out.root_delta[0], if i % 2 == 0 { 0.0 } else { 1.0 / 60.0 });
        assert_eq!(out.poses.len(), 16);
    }
    assert_eq!(p.source_hash(), "a".repeat(64));
    // Detached data can be consumed repeatedly without advancing a controller;
    // actual material draw/pose sharing is a separate installed-host gate.
}

#[test]
fn cold_source_hash_schema_hierarchy_mask_channel_and_socket_negatives_reject() {
    for mutation in [
        "version",
        "extra",
        "bone",
        "parent",
        "root-parent",
        "root-mask",
        "mask",
        "clip",
        "duration",
        "channel",
        "socket",
        "affine",
        "weight",
    ] {
        let mut d = definition();
        match mutation {
            "version" => d["version"] = json!("native-controller-pose/2"),
            "extra" => d["fakeSuccess"] = json!(true),
            "bone" => d["bones"][1]["id"] = json!("bone:joint0"),
            "parent" => d["bones"][1]["parentId"] = json!("bone:missing"),
            "root-parent" => d["bones"][0]["parentId"] = json!("bone:joint1"),
            "root-mask" => d["mask"][0]["weight"] = json!(1),
            "mask" => {
                d["mask"].as_array_mut().unwrap().pop();
            }
            "clip" => d["clips"][1]["id"] = json!("clip:idle"),
            "duration" => d["clips"][1]["durationTicks"] = json!(0),
            "channel" => d["clips"][1]["tracks"][0]["target"]["id"] = json!("bone:missing"),
            "socket" => d["socket"]["boneId"] = json!("bone:missing"),
            "affine" => d["socket"]["offset"][15] = json!(0),
            "weight" => d["layerWeight"] = json!(2),
            _ => unreachable!(),
        }
        assert!(
            PoseProgram::parse(&serde_json::to_vec(&d).unwrap(), &"a".repeat(64)).is_err(),
            "{mutation}"
        );
    }
    assert!(PoseProgram::parse(&vec![b' '; 256 * 1024 + 1], &"a".repeat(64)).is_err());
    assert!(
        PoseProgram::parse(&serde_json::to_vec(&definition()).unwrap(), &"g".repeat(64)).is_err()
    );
}

#[test]
fn invalid_phase_affine_weight_and_late_actor_reject_atomic_preparation() {
    let p = program(definition());
    let identity = DMat4::IDENTITY.to_cols_array();
    let valid = stream("clip:walk", 2.0);
    for bad in [
        stream("clip:missing", 2.0),
        stream("clip:walk", f64::NAN),
        stream("clip:walk", -1.0),
        PoseStreams {
            target_clip: "clip:walk".into(),
            target_phase: 2.0,
            origin: Some(("clip:idle".into(), 2.0, 2.0)),
        },
    ] {
        let inputs = [
            ActorPoseInput {
                instance: "animation-instance:a",
                streams: &valid,
                effective_delta: 1.0,
                layer: None,
                actor_world: &identity,
            },
            ActorPoseInput {
                instance: "animation-instance:b",
                streams: &bad,
                effective_delta: 1.0,
                layer: None,
                actor_world: &identity,
            },
        ];
        assert!(p.prepare_batch(&inputs).is_err());
        near(valid.target_phase, 2.0);
    }
    let singular = [0.0; 16];
    assert!(p.sample(&valid, 1.0, None, &singular).is_err());
    for delta in [f64::NAN, -1.0, 17.0, 3.0] {
        assert!(p.sample(&valid, delta, None, &identity).is_err());
    }
    assert!(
        p.sample(
            &valid,
            1.0,
            Some(LayerTime {
                absolute_tick: f64::NAN,
                looping: true
            }),
            &identity
        )
        .is_err()
    );
    let inputs: Vec<_> = (0..33)
        .map(|_| ActorPoseInput {
            instance: "animation-instance:a",
            streams: &valid,
            effective_delta: 1.0,
            layer: None,
            actor_world: &identity,
        })
        .collect();
    assert!(p.prepare_batch(&inputs).is_err());
    assert!(p.prepare_batch(&inputs[..2]).is_err());
}
