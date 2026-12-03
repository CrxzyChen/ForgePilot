use super::*;
use serde_json::json;

fn program(duration: u64) -> ControllerProgram {
    let definition = json!({"version":"native-locomotion-controller/1","id":"controller:locomotion","entryState":"state:idle",
    "parameters":[{"id":"parameter:speed","default":0,"min":0,"max":1}],
    "states":[{"id":"state:idle","clipId":"clip:idle"},{"id":"state:walk","clipId":"clip:walk"}],
    "transitions":[
        {"id":"transition:walk","from":"state:idle","to":"state:walk","parameter":"parameter:speed","operator":"gt","value":0.5,"durationTicks":duration},
        {"id":"transition:idle","from":"state:walk","to":"state:idle","parameter":"parameter:speed","operator":"lte","value":0.5,"durationTicks":duration}
    ]});
    ControllerProgram::parse(
        &serde_json::to_vec(&definition).unwrap(),
        &"a".repeat(64),
        &["clip:idle".into(), "clip:walk".into()]
            .into_iter()
            .collect(),
    )
    .unwrap()
}
fn update(speed: f64) -> BTreeMap<String, f64> {
    [("parameter:speed".into(), speed)].into_iter().collect()
}

#[test]
fn fade_holds_while_paused_and_half_speed_advances_both_clip_streams() {
    let p = program(15);
    let empty = BTreeMap::new();
    let mut state = MotionState::initial(&p, "animation-instance:a").unwrap();
    for tick in 1..=6 {
        state = state.prepare(&p, &update(1.0), &[], tick).unwrap();
        let streams = state.pose_streams(&p).unwrap();
        assert_eq!(streams.target_clip, "clip:walk");
        assert_eq!(streams.target_phase, tick as f64);
        assert_eq!(
            streams.origin,
            Some(("clip:idle".into(), tick as f64, tick as f64 / 15.0))
        );
    }
    state = state.prepare(&p, &empty, &[TimeControl::Pause], 7).unwrap();
    let held = state.pose_streams(&p).unwrap();
    for tick in 8..=15 {
        state = state.prepare(&p, &empty, &[], tick).unwrap();
        assert_eq!(state.pose_streams(&p).unwrap(), held);
    }
    state = state
        .prepare(
            &p,
            &empty,
            &[
                TimeControl::Resume,
                TimeControl::Speed {
                    numerator: 1,
                    denominator: 2,
                },
            ],
            16,
        )
        .unwrap();
    for tick in 16..=33 {
        if tick > 16 {
            state = state.prepare(&p, &empty, &[], tick).unwrap();
        }
        let phase = 6.0 + (tick - 15) as f64 / 2.0;
        let streams = state.pose_streams(&p).unwrap();
        assert_eq!(streams.target_phase, phase);
        assert_eq!(
            streams.origin,
            if phase < 15.0 {
                Some(("clip:idle".into(), phase, phase / 15.0))
            } else {
                None
            }
        );
    }
    assert!(state.transition.is_none());
    assert_eq!(state.time.position_tick, 15.0);
}

#[test]
fn thirty_two_independent_actors_prepare_one_scalar_decision_each() {
    let p = program(15);
    let empty = BTreeMap::new();
    let walk = update(1.0);
    let pause = [TimeControl::Pause];
    let states: Vec<_> = (0..32)
        .map(|i| MotionState::initial(&p, &format!("animation-instance:actor-{i}")).unwrap())
        .collect();
    let before = states.clone();
    let inputs: Vec<_> = states
        .iter()
        .enumerate()
        .map(|(i, state)| MotionInput {
            state,
            updates: if i == 0 { &empty } else { &walk },
            controls: if i == 1 { &pause } else { &[] },
        })
        .collect();
    let next = prepare_motion_batch(&p, &inputs, 1).unwrap();
    assert_eq!(next.len(), 32);
    assert_eq!(states, before);
    assert_eq!(next[0].state_id, "state:idle");
    assert_eq!(
        next[1].pose_streams(&p).unwrap().origin,
        Some(("clip:idle".into(), 0.0, 0.0))
    );
    assert!(
        next[2..]
            .iter()
            .all(|s| s.pose_streams(&p).unwrap().origin
                == Some(("clip:idle".into(), 1.0, 1.0 / 15.0)))
    );
    let controls = [TimeControl::Pause; 8];
    let inputs: Vec<_> = next
        .iter()
        .map(|state| MotionInput {
            state,
            updates: &empty,
            controls: &controls,
        })
        .collect();
    assert_eq!(prepare_motion_batch(&p, &inputs, 2).unwrap().len(), 32);
    // This proves batch decisions only; actual material consumers are not part
    // of this evaluator and cannot be claimed as measured renderer sharing.
}

#[test]
fn active_fade_serialization_restores_exact_continuation_and_rejects_forged_state() {
    let p = program(15);
    let empty = BTreeMap::new();
    let initial = MotionState::initial(&p, "animation-instance:a").unwrap();
    let mut live = initial
        .prepare(
            &p,
            &update(1.0),
            &[TimeControl::Speed {
                numerator: 1,
                denominator: 2,
            }],
            1,
        )
        .unwrap();
    for tick in 2..=12 {
        live = live.prepare(&p, &empty, &[], tick).unwrap();
    }
    let saved = serde_json::to_value(&live).unwrap();
    let mut restored: MotionState = serde_json::from_value(saved.clone()).unwrap();
    for tick in 13..=60 {
        live = live.prepare(&p, &empty, &[], tick).unwrap();
        restored = restored.prepare(&p, &empty, &[], tick).unwrap();
        assert_eq!(live, restored);
        assert_eq!(
            live.pose_streams(&p).unwrap(),
            restored.pose_streams(&p).unwrap()
        );
    }
    for field in [
        "version",
        "hash",
        "state",
        "parameter",
        "time",
        "clip-anchor",
        "start",
        "origin-anchor",
        "transition",
        "duration",
    ] {
        let mut invalid = saved.clone();
        match field {
            "version" => invalid["version"] = json!("native-animation-motion-controller/2"),
            "hash" => invalid["definitionHash"] = json!("b".repeat(64)),
            "state" => invalid["stateId"] = json!("state:unknown"),
            "parameter" => invalid["parameters"]["parameter:speed"] = json!(2),
            "time" => invalid["time"]["positionTick"] = json!(7),
            "clip-anchor" => invalid["clipAnchorPosition"] = json!(-1),
            "start" => invalid["transition"]["startPosition"] = json!(7),
            "origin-anchor" => invalid["transition"]["fromClipAnchorPosition"] = json!(1),
            "transition" => invalid["transition"]["id"] = json!("transition:idle"),
            "duration" => invalid["transition"]["durationTicks"] = json!(14),
            _ => unreachable!(),
        }
        let invalid: MotionState = serde_json::from_value(invalid).unwrap();
        assert!(invalid.validate(&p).is_err(), "{field}");
    }
    let mut missing = saved.clone();
    missing.as_object_mut().unwrap().remove("transition");
    assert!(serde_json::from_value::<MotionState>(missing).is_err());
    let mut extra = saved;
    extra["palette"] = json!([]);
    assert!(serde_json::from_value::<MotionState>(extra).is_err());
}

#[test]
fn completing_fade_publishes_target_before_next_callback_reversal() {
    let p = program(15);
    let empty = BTreeMap::new();
    let mut state = MotionState::initial(&p, "animation-instance:a")
        .unwrap()
        .prepare(&p, &update(1.0), &[], 1)
        .unwrap();
    state = state.prepare(&p, &update(0.0), &[], 2).unwrap();
    for tick in 3..=15 {
        state = state.prepare(&p, &empty, &[], tick).unwrap();
    }
    assert_eq!(state.state_id, "state:walk");
    assert!(state.transition.is_none());
    state = state.prepare(&p, &empty, &[], 16).unwrap();
    assert_eq!(state.state_id, "state:idle");
    assert_eq!(
        state.pose_streams(&p).unwrap().origin,
        Some(("clip:walk".into(), 16.0, 1.0 / 15.0))
    );
    assert_eq!(state.pose_streams(&p).unwrap().target_phase, 1.0);
    for duration in [0, 15] {
        let p = program(duration);
        let state = MotionState::initial(&p, "animation-instance:a")
            .unwrap()
            .prepare(
                &p,
                &update(1.0),
                &[TimeControl::Speed {
                    numerator: 16,
                    denominator: 1,
                }],
                1,
            )
            .unwrap();
        assert_eq!(state.state_id, "state:walk");
        assert!(state.transition.is_none());
        assert_eq!(state.pose_streams(&p).unwrap().target_phase, 16.0);
    }
}

#[test]
fn late_actor_failure_and_shared_limits_reject_without_mutating_supplied_states() {
    let p = program(15);
    let empty = BTreeMap::new();
    let walk = update(1.0);
    let states: Vec<_> = (0..32)
        .map(|i| MotionState::initial(&p, &format!("animation-instance:actor-{i}")).unwrap())
        .collect();
    let before = states.clone();
    for bad in [
        update(f64::NAN),
        update(2.0),
        [("parameter:unknown".into(), 1.0)].into_iter().collect(),
    ] {
        let mut inputs: Vec<_> = states
            .iter()
            .map(|state| MotionInput {
                state,
                updates: &walk,
                controls: &[],
            })
            .collect();
        inputs[31].updates = &bad;
        assert!(prepare_motion_batch(&p, &inputs, 1).is_err());
        assert_eq!(states, before);
    }
    let controls = [TimeControl::Pause; 9];
    let inputs: Vec<_> = states
        .iter()
        .map(|state| MotionInput {
            state,
            updates: &empty,
            controls: &controls,
        })
        .collect();
    assert!(prepare_motion_batch(&p, &inputs, 1).is_err());
    let inputs = [
        MotionInput {
            state: &states[0],
            updates: &empty,
            controls: &[],
        },
        MotionInput {
            state: &states[0],
            updates: &empty,
            controls: &[],
        },
    ];
    assert!(prepare_motion_batch(&p, &inputs, 1).is_err());
    let mut too_many = states.clone();
    too_many.push(MotionState::initial(&p, "animation-instance:extra").unwrap());
    assert!(prepare_motion_batch(
        &p,
        &too_many
            .iter()
            .map(|state| MotionInput {
                state,
                updates: &empty,
                controls: &[]
            })
            .collect::<Vec<_>>(),
        1
    )
    .is_err());
    assert!(states[0].prepare(&p, &walk, &[], 2).is_err());
    assert_eq!(states, before);
}
