use super::*;
use crate::native_session::{AdvanceControllerRequest, AdvanceRequest, AnimationPoseObservationRequest, NativeSession, ObjectObservationRequest, PROTOCOL};
use ai_game_core::execution::AnimationPoseSelection;
use std::rc::Rc;

fn fixture(actors: usize) -> Value {
    let mut s = source(actors);
    s["spatial"] = json!("bounds3d-snapshot/1");
    s["object_states"] = json!({});
    for (index, object) in s["objects"].clone().as_array().unwrap().iter().enumerate() {
        let id = object.as_str().unwrap();
        s["object_states"][id] = json!({"name":id,"parent":null,"enabled":true,"visible":true,"order":index});
    }
    s
}
fn command(session: &NativeSession<ComponentSchemas>, actors: &[AnimationPoseSelection], sequence: u64) -> AdvanceControllerRequest {
    let saved = session.physics_checkpoint().unwrap().components().clone();
    AdvanceControllerRequest {
        version: "native-advance-controller/1".into(), actors: actors.to_vec(),
        advance: AdvanceRequest {protocol: PROTOCOL.into(), session: "session:compound".into(), revision: saved.execution_revision,
            sequence, expected_tick: saved.tick, ticks: 1, inputs: vec![vec![]], persistence_boundary: None, persistence_inputs: vec![]},
    }
}
fn selections(s: &Value, count: usize) -> Vec<AnimationPoseSelection> {
    requests(s, count).into_iter().map(|r| AnimationPoseSelection {instance:r.instance, source_hash:r.source_hash}).collect()
}

#[test]
fn advance_controller_matches_separate_commit_world_and_all_pose_lanes_with_retry() {
    let s = fixture(32);
    let actors = selections(&s, 32);
    let mut combined = NativeSession::new("session:compound".into(), open(s.clone())).unwrap();
    let mut separate = NativeSession::new("session:compound".into(), open(s)).unwrap();
    let mut moved = false;
    for sequence in 0..180 {
        let request = command(&combined, &actors, sequence);
        let saved_request = request.advance.clone();
        let ordinary = separate.advance(saved_request.clone()).unwrap();
        let result = combined.advance_controller(request).unwrap();
        assert!(result.presentation_failure.is_none());
        assert!(result.advance.failure.is_none());
        assert_eq!(serde_json::to_value(result.advance.as_ref()).unwrap(), serde_json::to_value(ordinary.as_ref()).unwrap());
        let observed = separate.observe_objects(&ObjectObservationRequest {
            version:"native-object-observation/1".into(),session:saved_request.session.clone(),revision:saved_request.revision.clone(),expected_tick:sequence+1,
            objects:(0..32).map(|i|format!("actor:actor-{i:02}")).collect(),
        }).unwrap();
        let expected: Vec<_> = actors.iter().zip(observed.data.objects).map(|(actor, row)| {
            let m = row.presentation.unwrap().matrix3d.unwrap();
            AnimationPoseRequest {instance:actor.instance.clone(),source_hash:actor.source_hash.clone(),actor_world:[m[0],m[1],m[2],0.,m[3],m[4],m[5],0.,m[6],m[7],m[8],0.,m[9],m[10],m[11],1.]}
        }).collect();
        moved |= expected[3].actor_world[12] > 0.;
        assert_eq!(result.actors.as_ref().unwrap(), &expected);
        let pose = separate.observe_animation_poses(&AnimationPoseObservationRequest {
            version:"native-animation-pose-observation/1".into(),session:saved_request.session.clone(),revision:saved_request.revision.clone(),expected_tick:sequence+1,actors:expected,
        }).unwrap();
        assert_eq!(serde_json::to_value(result.pose.as_ref().unwrap()).unwrap(), serde_json::to_value(pose).unwrap());
        let checkpoint = combined.physics_checkpoint().unwrap().encode_untrusted().unwrap();
        assert_eq!(checkpoint, separate.physics_checkpoint().unwrap().encode_untrusted().unwrap());
        let retry = combined.advance_controller(AdvanceControllerRequest {version:"native-advance-controller/1".into(),advance:saved_request,actors:actors.clone()}).unwrap();
        assert!(Rc::ptr_eq(&result.advance, &retry.advance));
        assert_eq!(serde_json::to_value(result.pose).unwrap(), serde_json::to_value(retry.pose).unwrap());
        assert_eq!(checkpoint, combined.physics_checkpoint().unwrap().encode_untrusted().unwrap());
    }
    assert!(moved, "fixture must exercise committed actor movement");
}

#[test]
fn advance_controller_rejects_precommit_selection_and_retry_conflicts_without_mutation() {
    let s = fixture(2);
    let actors = selections(&s, 2);
    let mut session = NativeSession::new("session:compound".into(), open(s)).unwrap();
    let before = session.physics_checkpoint().unwrap().components().clone();
    for case in 0..9 {
        let mut request = command(&session, &actors, 0);
        match case {
            0 => request.version = "native-advance-controller/0".into(),
            1 => request.actors.clear(),
            2 => request.actors = vec![actors[0].clone();33],
            3 => request.actors[1] = actors[0].clone(),
            4 => request.actors[0].source_hash = "0".repeat(64),
            5 => request.actors[0].instance = "animation-instance:absent".into(),
            6 => request.advance.sequence = 1,
            7 => request.advance.expected_tick = 1,
            _ => request.advance.revision = "wrong".into(),
        }
        assert!(session.advance_controller(request).is_err(), "case {case}");
        assert_eq!(before, session.physics_checkpoint().unwrap().components().clone());
    }
    let first = command(&session, &actors, 0).advance;
    session.advance_controller(command(&session, &actors, 0)).unwrap();
    let committed = session.physics_checkpoint().unwrap().components().clone();
    let error = session.advance_controller(AdvanceControllerRequest {version:"native-advance-controller/1".into(),advance:first,actors:vec![actors[0].clone()]}).unwrap_err();
    assert_eq!(error.code, "SDK_REQUEST_CONFLICT");
    assert_eq!(committed, session.physics_checkpoint().unwrap().components().clone());
    session.advance(command(&session, &actors, 1).advance).unwrap();
    let mut old_command = command(&session, &actors, 1);
    old_command.advance.expected_tick = 1;
    assert_eq!(session.advance_controller(old_command).unwrap_err().code, "SDK_REQUEST_CONFLICT");
    session.close();
    assert!(session.checkpoint().is_err());
}

#[test]
fn advance_controller_retains_partial_gameplay_failure_and_exact_retry() {
    let mut s = fixture(2);
    let actors = selections(&s, 2);
    s["modules"][0]["code"] = json!("exports.run={onFixedUpdate(ctx){if(ctx.tick===2)throw Error('fixture failure');}};");
    let mut session = NativeSession::new("session:compound".into(), open(s)).unwrap();
    let mut request = command(&session, &actors, 0);
    request.advance.ticks = 4;
    request.advance.inputs = vec![vec![];4];
    let retry_request = request.advance.clone();
    let result = session.advance_controller(request).unwrap();
    assert_eq!(result.advance.next_tick, 2);
    assert_eq!(result.advance.ticks.len(), 2);
    assert!(result.advance.failure.is_some());
    assert!(result.pose.is_none() && result.actors.is_none() && result.presentation_failure.is_none());
    let retry = session.advance_controller(AdvanceControllerRequest {version:"native-advance-controller/1".into(),advance:retry_request,actors}).unwrap();
    assert!(Rc::ptr_eq(&result.advance, &retry.advance));
    assert!(retry.pose.is_none());
}

#[test]
fn advance_controller_postcommit_cancelled_presentation_preserves_original_commit_receipt() {
    let s = fixture(2);
    let actors = selections(&s, 2);
    let execution = open(s);
    let cancellation = execution.cancellation_handle();
    let mut session = NativeSession::new("session:compound".into(), execution).unwrap();
    let request = command(&session, &actors, 0);
    let original = request.advance.clone();
    let committed = session.advance_controller(request).unwrap();
    assert_eq!(committed.advance.next_tick, 1);
    cancellation.cancel();
    let retry = session.advance_controller(AdvanceControllerRequest {version:"native-advance-controller/1".into(),advance:original,actors}).unwrap();
    assert!(Rc::ptr_eq(&committed.advance, &retry.advance));
    assert_eq!(retry.presentation_failure.unwrap().code, "SDK_EXECUTION_CANCELLED");
    assert!(retry.actors.is_none() && retry.pose.is_none());
    assert!(retry.advance.failure.is_none());
    assert_eq!(retry.advance.ticks.len(), 1);
}
