use super::*;

#[path = "advance_controller_tests.rs"]
mod advance_controller_tests;

#[test]
fn animation_pose_port_cancelled_nonfailed_execution_is_cancelled_and_failed_session_stays_failed() {
    let s = source(32);
    let req = requests(&s, 32);
    let live = open(s.clone());
    assert_eq!(live.prepare_animation_poses(&req).unwrap().len(), 32);
    let before = live.checkpoint();
    let work = live.work();
    live.cancellation_handle().cancel();
    assert_eq!(
        live.prepare_animation_poses(&req).unwrap_err().code,
        "SDK_EXECUTION_CANCELLED"
    );
    assert_eq!(live.checkpoint(), before);
    assert_eq!(live.work(), work);

    let mut failing_source = s;
    failing_source["modules"][0]["code"] =
        json!("exports.run={onFixedUpdate(){throw Error('fixture failure');}};");
    let mut failing = open(failing_source);
    assert!(failing.step(0).is_err());
    failing.cancellation_handle().cancel();
    assert_eq!(
        failing.prepare_animation_poses(&req).unwrap_err().code,
        "SDK_SESSION_FAILED"
    );
}
use ai_game_core::execution::{AnimationPoseRequest, AnimationPoseSnapshot};
use serde_json::json;
const TIMEOUT: Duration = Duration::from_secs(1);
const WORLD: [f64; 16] = [
    2., 0., 0., 0., 0., 3., 0., 0., 0., 0., 4., 0., 10., 20., 30., 1.,
];
pub(super) fn source(actors: usize) -> Value {
    let mut s = super::animation_action_tests::source(actors);
    let pose = &mut s["animation"]["roots"]["definition"];
    pose["nodes"] = json!([{"id":"node:prop","parentId":null,"pose":{"translation":[1,2,3],"rotation":[0,0,0,1],"scale":[1,1,1]}}]);
    for (clip, bone, value) in [
        (1, "bone:joint15", json!([0, 2, 0])),
        (2, "bone:joint1", json!([1, 0, 0])),
    ] {
        pose["clips"][clip]["tracks"].as_array_mut().unwrap().push(json!({"id":format!("track:pose-{clip}"),"target":{"kind":"bone","id":bone},"path":"translation","interpolation":"LINEAR","keys":[{"id":format!("key:pose-{clip}-a"),"tick":0,"value":[0,0,0]},{"id":format!("key:pose-{clip}-b"),"tick":60,"value":value}]}));
    }
    let hash = format!("{:x}", Sha256::digest(serde_json::to_vec(pose).unwrap()));
    for pair in s["components"].as_array_mut().unwrap() {
        if pair[1]["component_type"] == "animation:root-state" {
            pair[1]["value"]["sourceHash"] = json!(hash);
        }
    }
    s
}
fn open(s: Value) -> NativeExecution<ComponentSchemas> {
    serde_json::from_value::<NativeProgram>(s)
        .unwrap()
        .open(TIMEOUT)
        .unwrap()
}
pub(super) fn requests(s: &Value, actors: usize) -> Vec<AnimationPoseRequest> {
    let hash = format!(
        "{:x}",
        Sha256::digest(serde_json::to_vec(&s["animation"]["roots"]["definition"]).unwrap())
    );
    (0..actors)
        .map(|i| AnimationPoseRequest {
            instance: format!("animation-instance:actor-{i:02}"),
            source_hash: hash.clone(),
            actor_world: WORLD,
        })
        .collect()
}
fn value<'a>(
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
fn near(a: f64, b: f64) {
    assert!((a - b).abs() < 1e-10, "{a} != {b}");
}
fn oracle(
    p: &AnimationPoseSnapshot,
    saved: &crate::native_execution::NativeCheckpoint,
    actor: usize,
) {
    let c = value(saved, actor, "instance:controller");
    let time = c["timePosition"].as_f64().unwrap();
    let phase = (time - c["clipAnchorPosition"].as_f64().unwrap()) % 60.;
    let target = if c["stateId"] == "state:walk" {
        phase / 60.
    } else {
        0.
    };
    let x = if c["transitionId"] == "" {
        target
    } else {
        let origin = if c["transitionFrom"] == "state:walk" {
            (time - c["transitionFromClipAnchorPosition"].as_f64().unwrap()) % 60. / 60.
        } else {
            0.
        };
        let weight = (time - c["transitionStartPosition"].as_f64().unwrap())
            / c["transitionDurationTicks"].as_f64().unwrap();
        origin * (1. - weight) + target * weight
    };
    let a = value(saved, actor, "instance:action");
    let layer = if a["clipId"] == "" {
        0.
    } else {
        let phase = time - a["anchorPosition"].as_f64().unwrap();
        if a["looping"] == true {
            phase % 60. / 60.
        } else {
            phase.min(60.) / 60.
        }
    };
    assert_eq!(p.version, "native-animation-pose-snapshot/1");
    assert_eq!(p.committed_tick, saved.tick);
    assert_eq!(p.poses.len(), 17);
    assert_eq!(p.bone_worlds.len(), 16);
    assert_eq!(p.poses["bone:joint0"].translation, [0.; 3]);
    near(p.poses["bone:joint1"].translation[0], x);
    near(p.poses["bone:joint15"].translation[1], layer);
    near(p.bone_worlds["bone:joint1"][12], x);
    near(p.bone_worlds["bone:joint15"][13], layer);
    assert_eq!(&p.node_worlds["node:prop"][12..15], &[1., 2., 3.]);
    assert_eq!(p.socket_id, "socket:hand");
    near(p.socket_world[12], 10.);
    near(p.socket_world[13], 20. + 3. * (layer + 0.25));
    near(p.socket_world[14], 30.);
}
#[test]
fn animation_pose_port_thirty_two_committed_actors_six_hundred_ticks_match_scalar_affine_oracle() {
    let s = source(32);
    let req = requests(&s, 32);
    let mut live = open(s.clone());
    for tick in 0..600 {
        live.step(tick).unwrap();
        let saved = live.checkpoint();
        let world = live.world_work();
        let physics = live.physics_work();
        let work = live.work().clone();
        let output = live.prepare_animation_poses(&req).unwrap();
        assert_eq!(output.len(), 32);
        for (i, p) in output.iter().enumerate() {
            oracle(p, &saved, i);
        }
        assert_eq!(live.world_work(), world);
        assert_eq!(live.physics_work(), physics);
        assert_eq!(live.work().system_calls, work.system_calls);
        assert_eq!(live.checkpoint(), saved);
        if tick == 299 || tick == 329 {
            assert_eq!(output[1].poses["bone:joint15"].translation, [0.; 3]);
        }
    }
    assert_eq!(live.physics_work().unwrap().steps, 600);
    assert_eq!(live.physics_work().unwrap().commands_applied, 19200);
}
#[test]
fn animation_pose_port_active_fade_layer_and_pending_event_memory_wire_restore_match_detached_outputs()
 {
    let s = source(2);
    let req = requests(&s, 2);
    let mut live = open(s.clone());
    for tick in 0..126 {
        live.step(tick).unwrap();
    }
    let saved = live.capture_physics_checkpoint().unwrap();
    let mut fade = serde_json::from_value::<NativeProgram>(s.clone())
        .unwrap()
        .restore_physics_checkpoint(&saved, TIMEOUT)
        .unwrap();
    assert_eq!(
        live.prepare_animation_poses(&req).unwrap(),
        fade.prepare_animation_poses(&req).unwrap()
    );
    for tick in 126..450 {
        assert_eq!(live.step(tick).unwrap(), fade.step(tick).unwrap());
    }
    let saved = live.capture_physics_checkpoint().unwrap();
    let wire = saved.to_transfer().unwrap().read().unwrap();
    let mut memory = serde_json::from_value::<NativeProgram>(s.clone())
        .unwrap()
        .restore_physics_checkpoint(&saved, TIMEOUT)
        .unwrap();
    let mut serialized = serde_json::from_value::<NativeProgram>(s)
        .unwrap()
        .restore_untrusted_physics(wire, TIMEOUT)
        .unwrap();
    for tick in 450..600 {
        let output = live.prepare_animation_poses(&req).unwrap();
        assert_eq!(output, memory.prepare_animation_poses(&req).unwrap());
        assert_eq!(output, serialized.prepare_animation_poses(&req).unwrap());
        let mut edited = output.clone();
        edited[1].poses.get_mut("bone:joint15").unwrap().translation[1] = 123.;
        edited[1].socket_world[13] = 456.;
        assert_ne!(edited, output);
        assert_eq!(output, live.prepare_animation_poses(&req).unwrap());
        let receipt = live.step(tick).unwrap();
        assert_eq!(receipt, memory.step(tick).unwrap());
        assert_eq!(receipt, serialized.step(tick).unwrap());
    }
    assert_eq!(live.checkpoint(), memory.checkpoint());
    assert_eq!(live.checkpoint(), serialized.checkpoint());
}
#[test]
fn animation_pose_port_duplicate_unknown_stale_late_affine_overbudget_and_failed_session_reject_without_mutation()
 {
    let s = source(32);
    let req = requests(&s, 32);
    let mut live = open(s.clone());
    live.step(0).unwrap();
    for mode in 0..7 {
        let mut bad = req.clone();
        match mode {
            0 => bad[31] = bad[0].clone(),
            1 => bad[31].instance = "animation-instance:foreign".into(),
            2 => bad[31].source_hash = "f".repeat(64),
            3 => bad[31].actor_world = [0.; 16],
            4 => bad[31].actor_world[0] = f64::NAN,
            5 => bad[31].actor_world[3] = 1.,
            _ => bad.push(bad[0].clone()),
        }
        let saved = live.checkpoint();
        let world = live.world_work();
        let physics = live.physics_work();
        assert_eq!(
            live.prepare_animation_poses(&bad).unwrap_err().code,
            "SDK_ANIMATION_POSE_INVALID"
        );
        assert_eq!(live.world_work(), world);
        assert_eq!(live.physics_work(), physics);
        assert_eq!(live.checkpoint(), saved);
        assert_eq!(live.prepare_animation_poses(&req).unwrap().len(), 32);
    }
    let mut failing = s;
    failing["modules"][0]["code"] =
        json!("exports.run={onFixedUpdate(){throw Error('fixture failure');}};");
    let mut failing = open(failing);
    assert!(failing.step(0).is_err());
    assert_eq!(
        failing.prepare_animation_poses(&req).unwrap_err().code,
        "SDK_SESSION_FAILED"
    );
}
#[test]
fn animation_pose_port_limited_sources_unavailable_and_nonloop_attack_clamps_with_root_independence()
 {
    let no_pose = super::animation_controller_tests::source(2);
    let live = open(no_pose);
    assert_eq!(
        live.prepare_animation_poses(&[]).unwrap_err().code,
        "SDK_ANIMATION_POSE_UNAVAILABLE"
    );
    let mut s = source(2);
    s["modules"][0]["code"] = json!(
        "exports.run={onFixedUpdate(ctx){if(ctx.tick===0){ctx.controlAnimation({instance:'animation-instance:actor-01',control:{op:'play',clip:'clip:attack',looping:false}});ctx.writeField('actor:actor-01','instance:parameters','/p_speed',1);}}};"
    );
    let req = requests(&s, 2);
    let mut live = open(s);
    for tick in 0..90 {
        live.step(tick).unwrap();
    }
    let saved = live.checkpoint();
    let output = live.prepare_animation_poses(&req).unwrap();
    oracle(&output[1], &saved, 1);
    near(output[1].poses["bone:joint15"].translation[1], 1.);
    assert_eq!(output[1].poses["bone:joint0"].translation, [0.; 3]);
    assert!(
        value(&saved, 1, "instance:root")["deltaX"]
            .as_f64()
            .unwrap()
            > 0.
    );
}

#[test]
fn animation_pose_observation_identity_tick_retry_detached_output_and_close_are_exact() {
    use crate::native_session::{AdvanceRequest, AnimationPoseObservationRequest, NativeSession};
    let s = source(2);
    if let Ok(path) = std::env::var("R15_POSE_TRANSPORT_FIXTURE") {
        std::fs::write(path, serde_json::to_vec(&s).unwrap()).unwrap();
    }
    let actors = requests(&s, 2);
    let execution = open(s);
    let expected = execution.prepare_animation_poses(&actors).unwrap();
    let revision = execution.revision().to_owned();
    let mut session = NativeSession::new("session:pose-fixture".into(), execution).unwrap();
    let mut query = AnimationPoseObservationRequest {
        version: "native-animation-pose-observation/1".into(),
        session: "session:pose-fixture".into(),
        revision: revision.clone(),
        expected_tick: 0,
        actors,
    };
    assert_eq!(
        session.observe_animation_poses(&query).unwrap().actors,
        expected
    );
    let before = session.physics_checkpoint().unwrap().components().clone();
    for mode in 0..5 {
        let old = (
            query.version.clone(),
            query.session.clone(),
            query.revision.clone(),
            query.expected_tick,
            query.actors.clone(),
        );
        let code = match mode {
            0 => {
                query.version = "future".into();
                "SDK_OBSERVATION_VERSION"
            }
            1 => {
                query.session = "session:stale".into();
                "SDK_SESSION_IDENTITY_CONFLICT"
            }
            2 => {
                query.revision = "f".repeat(64);
                "SDK_SESSION_IDENTITY_CONFLICT"
            }
            3 => {
                query.expected_tick = 1;
                "SDK_OBSERVATION_TICK"
            }
            _ => {
                query.actors[1].source_hash = "f".repeat(64);
                "SDK_ANIMATION_POSE_INVALID"
            }
        };
        assert_eq!(
            session.observe_animation_poses(&query).unwrap_err().code,
            code
        );
        assert_eq!(*session.physics_checkpoint().unwrap().components(), before);
        (
            query.version,
            query.session,
            query.revision,
            query.expected_tick,
            query.actors,
        ) = old;
    }
    let advance = AdvanceRequest {
        protocol: "native-session/6".into(),
        session: query.session.clone(),
        revision,
        sequence: 0,
        expected_tick: 0,
        ticks: 8,
        inputs: vec![vec![]; 8],
        persistence_boundary: None,
        persistence_inputs: vec![],
    };
    let receipt = session.advance(advance.clone()).unwrap();
    assert_eq!(receipt.next_tick, 8);
    assert!(receipt.failure.is_none());
    assert_eq!(
        session.observe_animation_poses(&query).unwrap_err().code,
        "SDK_OBSERVATION_TICK"
    );
    query.expected_tick = 8;
    let mut result = session.observe_animation_poses(&query).unwrap();
    result.actors[1].socket_world[13] = 999.;
    assert_ne!(
        result.actors,
        session.observe_animation_poses(&query).unwrap().actors
    );
    assert!(Rc::ptr_eq(&receipt, &session.advance(advance).unwrap()));
    session.close();
    assert_eq!(
        session.observe_animation_poses(&query).unwrap_err().code,
        "SDK_SESSION_CLOSED"
    );
}
