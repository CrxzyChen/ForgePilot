use super::*;
use crate::{
    animation_hierarchy::Pose,
    animation_ik::{GeometryInput, solve},
    controller_pose::PoseProgram,
    motion_controller::PoseStreams,
};
use glam::{DMat4, DQuat, DVec3};
use serde_json::{Value, json};
fn bones(prefix: &str) -> Value {
    json!((0..16).map(|i| json!({"id":format!("bone:{prefix}{i}"),
        "parentId":if i==0 {Value::Null} else {json!(format!("bone:{prefix}{}",if i==2 {1}else{0}))},
        "pose":{"translation":if i==1 || i==2 {[1,0,0]}else{[0,0,0]},"rotation":[0,0,0,1],"scale":[1,1,1]}})).collect::<Vec<_>>())
}
fn definition() -> Value {
    json!({"version":"native-controller-constraints/1","poseSourceHash":"a".repeat(64),
        "sourceBones":bones("source"),"receiverBones":bones("receiver"),
        "mapping":(0..16).map(|i|json!({"sourceBoneId":format!("bone:source{i}"),"targetBoneId":format!("bone:receiver{i}"),"translationScale":1})).collect::<Vec<_>>(),
        "ik":{"rootBoneId":"bone:receiver0","jointBoneId":"bone:receiver1","tipBoneId":"bone:receiver2",
            "target":[1,1,0],"pole":[0,0,1],"minBend":0,"maxBend":std::f64::consts::PI,"weight":1}})
}
fn parse(d: &Value) -> Result<ConstraintProgram, String> {
    ConstraintProgram::parse(&serde_json::to_vec(d).unwrap(), &"b".repeat(64))
}
fn target(weight: f64) -> IkTarget {
    IkTarget {
        target: [1.0, 1.0, 0.0],
        pole: [0.0, 0.0, 1.0],
        weight,
    }
}
fn near(a: f64, b: f64) {
    assert!((a - b).abs() < 1e-9, "{a} != {b}");
}
fn geometry() -> GeometryInput {
    GeometryInput {
        root: [0.0; 3],
        joint: [1.0, 0.0, 0.0],
        tip: [2.0, 0.0, 0.0],
        target: [1.0, 1.0, 0.0],
        pole: [0.0, 0.0, 1.0],
        min_bend: 0.0,
        max_bend: std::f64::consts::PI,
    }
}
#[test]
fn analytic_geometry_reaches_clamps_and_falls_back_without_iterations() {
    let mut g = geometry();
    let out = solve(&g).unwrap();
    for axis in 0..3 {
        near(out.tip[axis], g.target[axis]);
    }
    near(out.joint.length(), 1.0);
    near((out.tip - out.joint).length(), 1.0);
    assert!(out.reached && !out.clamped && !out.plane_fallback);
    g.target = [8.0, 0.0, 0.0];
    g.pole = [9.0, 0.0, 0.0];
    let out = solve(&g).unwrap();
    assert!(out.clamped && out.plane_fallback && !out.reached);
    near(out.tip.x, 2.0);
    near(out.residual, 6.0);
    g.min_bend = 2.0;
    g.max_bend = 1.0;
    assert!(solve(&g).is_err());
    g = geometry();
    g.joint = g.root;
    assert!(solve(&g).is_err());
    g = geometry();
    g.target[2] = f64::NAN;
    assert!(solve(&g).is_err());
}
#[test]
fn sixteen_bone_profile_weighted_ik_and_explicit_mapping_preserve_inputs() {
    let d = definition();
    let p = parse(&d).unwrap();
    let source: Vec<Node> = serde_json::from_value(d["sourceBones"].clone()).unwrap();
    let mut sampled: BTreeMap<String, Pose> = source
        .iter()
        .map(|b| (b.id.clone(), b.pose.clone()))
        .collect();
    sampled.insert(
        "node:mesh".into(),
        Pose {
            translation: [0.0, 0.0, 3.0],
            rotation: [0.0, 0.0, 0.0, 1.0],
            scale: [1.0; 3],
        },
    );
    let before = sampled.clone();
    let rest = p
        .apply(&"a".repeat(64), &source, &sampled, target(0.0))
        .unwrap();
    near(
        world_matrices(
            p.receiver_bones(),
            &rest
                .iter()
                .filter(|(id, _)| id.starts_with("bone:"))
                .map(|(id, v)| (id.clone(), v.clone()))
                .collect(),
        )
        .unwrap()["bone:receiver2"]
            .w_axis
            .x,
        2.0,
    );
    let full = p
        .apply(&"a".repeat(64), &source, &sampled, target(1.0))
        .unwrap();
    assert_eq!(full.len(), 17);
    assert!(!full.contains_key("bone:source0"));
    assert_eq!(full["node:mesh"].translation, [0.0, 0.0, 3.0]);
    let only = full
        .iter()
        .filter(|(id, _)| id.starts_with("bone:"))
        .map(|(id, v)| (id.clone(), v.clone()))
        .collect();
    let world = world_matrices(p.receiver_bones(), &only).unwrap();
    for axis in 0..3 {
        near(
            world["bone:receiver2"].w_axis[axis],
            target(1.0).target[axis],
        );
    }
    let half = p
        .apply(&"a".repeat(64), &source, &sampled, target(0.5))
        .unwrap();
    assert_ne!(
        half["bone:receiver0"].rotation,
        rest["bone:receiver0"].rotation
    );
    assert_ne!(
        half["bone:receiver0"].rotation,
        full["bone:receiver0"].rotation
    );
    for (id, pose) in &sampled {
        assert_eq!(pose.translation, before[id].translation);
        assert_eq!(pose.rotation, before[id].rotation);
    }
    assert_eq!(p.profile_hash(), "b".repeat(64));
}
#[test]
fn retarget_bind_orientation_parent_scale_and_translation_scale_match_explicit_oracle() {
    let mut d = definition();
    d["receiverBones"][0]["pose"]["rotation"] =
        json!(DQuat::from_rotation_z(std::f64::consts::FRAC_PI_2).to_array());
    d["receiverBones"][0]["pose"]["scale"] = json!([2, 2, 2]);
    d["mapping"][1]["translationScale"] = json!(0.5);
    let source: Vec<Node> = serde_json::from_value(d["sourceBones"].clone()).unwrap();
    let receiver: Vec<Node> = serde_json::from_value(d["receiverBones"].clone()).unwrap();
    let mapping: Vec<Mapping> = serde_json::from_value(d["mapping"].clone()).unwrap();
    let mut sampled = BTreeMap::new();
    let mut pose = source[1].pose.clone();
    pose.translation[0] = 2.0;
    sampled.insert(source[1].id.clone(), pose);
    let out = animation_retarget::retarget(&source, &receiver, &sampled, &mapping).unwrap();
    near(out["bone:receiver1"].translation[0], 1.0);
    near(out["bone:receiver1"].translation[1], -0.25);
    let world = world_matrices(&receiver, &out).unwrap();
    near(world["bone:receiver1"].w_axis.x, 0.5);
    near(world["bone:receiver1"].w_axis.y, 2.0);
    for axis in 0..4 {
        near(
            out["bone:receiver0"].rotation[axis],
            receiver[0].pose.rotation[axis],
        );
    }
}
#[test]
fn cold_profile_versions_hashes_mapping_chain_scale_and_runtime_targets_reject() {
    let base = definition();
    for change in 0..9 {
        let mut d = base.clone();
        match change {
            0 => d["version"] = json!("native-controller-constraints/2"),
            1 => d["poseSourceHash"] = json!("bad"),
            2 => {
                d["mapping"].as_array_mut().unwrap().pop();
            }
            3 => d["mapping"][15]["targetBoneId"] = json!("bone:receiver0"),
            4 => d["receiverBones"][2]["parentId"] = json!("bone:receiver0"),
            5 => d["receiverBones"][0]["pose"]["scale"] = json!([2, 1, 1]),
            6 => d["ik"]["weight"] = json!(1.1),
            7 => d["sourceBones"][0]["parentId"] = json!("bone:source2"),
            _ => d["extra"] = json!(true),
        };
        assert!(parse(&d).is_err(), "negative {change}");
    }
    assert!(ConstraintProgram::parse(&vec![b' '; 256 * 1024 + 1], &"b".repeat(64)).is_err());
    assert!(ConstraintProgram::parse(&serde_json::to_vec(&base).unwrap(), "bad").is_err());
    let p = parse(&base).unwrap();
    let mut source: Vec<Node> = serde_json::from_value(base["sourceBones"].clone()).unwrap();
    assert!(
        p.apply(&"c".repeat(64), &source, &BTreeMap::new(), target(1.0))
            .is_err()
    );
    source[4].pose.translation[0] = 1.0;
    assert!(
        p.apply(&"a".repeat(64), &source, &BTreeMap::new(), target(1.0))
            .is_err()
    );
    source = serde_json::from_value(base["sourceBones"].clone()).unwrap();
    for mut t in [target(-0.1), target(1.1), target(f64::NAN)] {
        assert!(
            p.apply(&"a".repeat(64), &source, &BTreeMap::new(), t)
                .is_err()
        );
        t = target(1.0);
        t.target[0] = f64::INFINITY;
        assert!(
            p.apply(&"a".repeat(64), &source, &BTreeMap::new(), t)
                .is_err()
        );
    }
    let mut sampled = BTreeMap::new();
    let mut animated = source[3].pose.clone();
    animated.scale = [2.0; 3];
    sampled.insert(source[3].id.clone(), animated);
    assert!(
        p.apply(&"a".repeat(64), &source, &sampled, target(1.0))
            .is_err()
    );
}
fn pose_definition() -> Value {
    let d = definition();
    json!({"version":"native-controller-pose/1","nodes":[{"id":"node:mesh","parentId":null,"pose":{"translation":[0,0,3],"rotation":[0,0,0,1],"scale":[1,1,1]}}],"bones":d["sourceBones"],
        "clips":[{"id":"clip:idle","durationTicks":60,"tracks":[]},{"id":"clip:walk","durationTicks":60,"tracks":[{"id":"track:root","target":{"kind":"bone","id":"bone:source0"},"path":"translation","interpolation":"LINEAR","keys":[{"id":"key:root-a","tick":0,"value":[0,0,0]},{"id":"key:root-b","tick":60,"value":[1,0,0]}]}]},{"id":"clip:attack","durationTicks":60,"tracks":[]}],
        "rootBoneId":"bone:source0","mask":(0..16).map(|i|json!({"boneId":format!("bone:source{i}"),"weight":if i>=8{1}else{0}})).collect::<Vec<_>>(),"layerWeight":0.5,
        "socket":{"id":"socket:hand","boneId":"bone:source2","offset":DMat4::from_translation(DVec3::new(0.0,0.25,0.0)).to_cols_array()}})
}
#[test]
fn constrained_pose_derives_receiver_socket_after_ik_and_retains_node_and_source_root() {
    let p = PoseProgram::parse(
        &serde_json::to_vec(&pose_definition()).unwrap(),
        &"a".repeat(64),
    )
    .unwrap();
    let profile = parse(&definition()).unwrap();
    let streams = PoseStreams {
        target_clip: "clip:walk".into(),
        target_phase: 30.0,
        origin: None,
    };
    let mut actor = DMat4::from_scale_rotation_translation(
        DVec3::new(2.0, 3.0, 4.0),
        DQuat::from_rotation_y(0.7),
        DVec3::new(5.0, 6.0, 7.0),
    );
    actor.y_axis.x += 0.25;
    let out = p
        .sample_constrained(
            &streams,
            1.0,
            None,
            &actor.to_cols_array(),
            &profile,
            target(1.0),
        )
        .unwrap();
    assert_eq!(out.poses.len(), 17);
    assert_eq!(out.bone_worlds.len(), 16);
    assert_eq!(out.node_worlds.len(), 1);
    assert!(!out.poses.contains_key("bone:source0"));
    near(out.node_worlds["node:mesh"].w_axis.z, 3.0);
    for axis in 0..3 {
        near(
            out.bone_worlds["bone:receiver2"].w_axis[axis],
            target(1.0).target[axis],
        );
    }
    let expected = actor
        * out.bone_worlds["bone:receiver2"]
        * DMat4::from_translation(DVec3::new(0.0, 0.25, 0.0));
    for (a, b) in out.socket_world.iter().zip(expected.to_cols_array()) {
        near(*a, b);
    }
    assert_eq!(out.socket_id, "socket:hand");
    assert_eq!(out.root_delta, p.sample_root_delta(&streams, 1.0).unwrap());
    near(out.root_delta[0], 1.0 / 60.0);
    assert!(
        p.sample_constrained(
            &streams,
            1.0,
            None,
            &actor.to_cols_array(),
            &profile,
            target(2.0)
        )
        .is_err()
    );
}
#[test]
fn thirty_two_actor_targets_and_late_failure_use_detached_bounded_batch() {
    use crate::controller_pose::{ActorPoseInput, ConstrainedActorInput};
    let p = PoseProgram::parse(
        &serde_json::to_vec(&pose_definition()).unwrap(),
        &"a".repeat(64),
    )
    .unwrap();
    let profile = parse(&definition()).unwrap();
    let streams = PoseStreams {
        target_clip: "clip:walk".into(),
        target_phase: 30.0,
        origin: None,
    };
    let identity = DMat4::IDENTITY.to_cols_array();
    let ids: Vec<_> = (0..33)
        .map(|i| format!("animation-instance:actor{i}"))
        .collect();
    let mut actors: Vec<_> = ids
        .iter()
        .enumerate()
        .map(|(i, id)| ConstrainedActorInput {
            pose: ActorPoseInput {
                instance: id,
                streams: &streams,
                effective_delta: 1.0,
                layer: None,
                actor_world: &identity,
            },
            ik: IkTarget {
                target: [1.0, 0.5 + i as f64 / 64.0, 0.0],
                pole: [0.0, 0.0, 1.0],
                weight: 1.0,
            },
        })
        .collect();
    let out = p
        .prepare_constrained_batch(&profile, &actors[..32])
        .unwrap();
    assert_eq!(out.len(), 32);
    for (pose, input) in out.iter().zip(&actors) {
        for axis in 0..3 {
            near(
                pose.bone_worlds["bone:receiver2"].w_axis[axis],
                input.ik.target[axis],
            );
        }
    }
    assert!(p.prepare_constrained_batch(&profile, &actors).is_err());
    actors[31].ik.weight = 2.0;
    assert!(
        p.prepare_constrained_batch(&profile, &actors[..32])
            .unwrap_err()
            .contains(ids[31].as_str())
    );
    actors[31].ik.weight = 1.0;
    actors[31].pose.instance = &ids[0];
    assert!(
        p.prepare_constrained_batch(&profile, &actors[..32])
            .is_err()
    );
    near(streams.target_phase, 30.0);
    assert_eq!(identity, DMat4::IDENTITY.to_cols_array());
}
