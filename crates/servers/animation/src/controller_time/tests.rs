use super::*;
use serde_json::json;
#[test]
fn thirty_two_independent_controller_times_pause_and_speed_without_material_decisions() {
    let mut states: Vec<_> = (0..32)
        .map(|i| ControllerTime::initial(&format!("animation-instance:actor-{i}")).unwrap())
        .collect();
    let pause = [TimeControl::Pause];
    let half = [TimeControl::Speed {
        numerator: 1,
        denominator: 2,
    }];
    let empty = [];
    let inputs: Vec<_> = states
        .iter()
        .enumerate()
        .map(|(i, state)| ActorTimeInput {
            state,
            controls: if i % 3 == 0 {
                &pause
            } else if i % 3 == 1 {
                &half
            } else {
                &empty
            },
        })
        .collect();
    states = prepare_actor_times(&inputs, 1).unwrap();
    for tick in 2..=720 {
        states = prepare_actor_times(
            &states
                .iter()
                .map(|state| ActorTimeInput {
                    state,
                    controls: &empty,
                })
                .collect::<Vec<_>>(),
            tick,
        )
        .unwrap();
    }
    for (i, state) in states.iter().enumerate() {
        assert_eq!(state.tick, 720);
        assert_eq!(
            state.position_tick,
            if i % 3 == 0 {
                0.0
            } else if i % 3 == 1 {
                360.0
            } else {
                720.0
            }
        );
    }
}
#[test]
fn pause_resume_half_speed_and_save_hold_fade_until_fifteen_animation_ticks() {
    let mut state = ControllerTime::initial("animation-instance:a").unwrap();
    for tick in 1..=6 {
        state = state.prepare(&[], tick).unwrap();
    }
    for tick in 7..=15 {
        state = state
            .prepare(
                if tick == 7 {
                    &[TimeControl::Pause]
                } else {
                    &[]
                },
                tick,
            )
            .unwrap();
        assert_eq!(state.position_tick, 6.0);
        assert_eq!(state.fade_weight(0.0, 15).unwrap(), 0.4);
    }
    let restored: ControllerTime =
        serde_json::from_slice(&serde_json::to_vec(&state).unwrap()).unwrap();
    let controls = [
        TimeControl::Resume,
        TimeControl::Speed {
            numerator: 1,
            denominator: 2,
        },
    ];
    assert_eq!(
        state.prepare(&controls, 16).unwrap(),
        restored.prepare(&controls, 16).unwrap()
    );
    state = state.prepare(&controls, 16).unwrap();
    assert_eq!(state.position_tick, 6.5);
    for tick in 17..=33 {
        state = state.prepare(&[], tick).unwrap();
    }
    assert_eq!(state.position_tick, 15.0);
    assert_eq!(state.fade_weight(0.0, 15).unwrap(), 1.0);
    assert_eq!(state.fade_weight(15.0, 0).unwrap(), 1.0);
}
#[test]
fn anchored_rational_time_matches_existing_instance_without_recurring_fractional_drift() {
    use crate::animation_instance::{instance_position, Clip, Instance};
    let clip: Clip =
        serde_json::from_value(json!({"id":"clip:walk","durationTicks":60,"tracks":[]})).unwrap();
    for (numerator, denominator) in [(1, 3), (1, 7), (7, 13), (16, 1), (0, 1)] {
        let speed = [TimeControl::Speed {
            numerator,
            denominator,
        }];
        let mut time = ControllerTime::initial("animation-instance:a").unwrap();
        let instance:Instance=serde_json::from_value(json!({"schemaVersion":"1.0.0","instanceId":"animation-instance:a","animationId":"animation:test","clipId":"clip:walk","simulationTicksPerSecond":60,"anchorTick":0,"positionTick":0,"speed":{"numerator":numerator,"denominator":denominator},"playing":true,"loop":true})).unwrap();
        for tick in 1..=720 {
            time = time
                .prepare(if tick == 1 { &speed } else { &[] }, tick)
                .unwrap();
            assert_eq!(
                time.position_tick,
                instance_position("animation:test", 60, &instance, &clip, tick).unwrap()
            );
        }
    }
}
#[test]
fn global_control_overflow_duplicate_actor_and_late_failure_leave_all_times_unchanged() {
    let states: Vec<_> = (0..32)
        .map(|i| ControllerTime::initial(&format!("animation-instance:actor-{i}")).unwrap())
        .collect();
    let before = states.clone();
    let eight = vec![TimeControl::Pause; 8];
    let inputs: Vec<_> = states
        .iter()
        .map(|state| ActorTimeInput {
            state,
            controls: &eight,
        })
        .collect();
    assert_eq!(prepare_actor_times(&inputs, 1).unwrap().len(), 32);
    let nine = vec![TimeControl::Pause; 9];
    assert!(prepare_actor_times(
        &states
            .iter()
            .map(|state| ActorTimeInput {
                state,
                controls: &nine
            })
            .collect::<Vec<_>>(),
        1
    )
    .is_err());
    let invalid = [
        TimeControl::Speed {
            numerator: 1,
            denominator: 0,
        },
        TimeControl::Speed {
            numerator: 1,
            denominator: 1,
        },
    ];
    let mut inputs: Vec<_> = states
        .iter()
        .map(|state| ActorTimeInput {
            state,
            controls: &[],
        })
        .collect();
    inputs[31].controls = &invalid;
    assert!(prepare_actor_times(&inputs, 1).is_err());
    assert_eq!(states, before);
    assert!(prepare_actor_times(
        &[
            ActorTimeInput {
                state: &states[0],
                controls: &[]
            },
            ActorTimeInput {
                state: &states[0],
                controls: &[]
            }
        ],
        1
    )
    .is_err());
}
#[test]
fn malformed_saved_time_reverse_ticks_overflow_and_positive_speed_precision_fail_closed() {
    let state = ControllerTime::initial("animation-instance:a").unwrap();
    for kind in [
        "version",
        "actor",
        "anchor",
        "position",
        "speed",
        "denominator",
    ] {
        let mut bad = state.clone();
        match kind {
            "version" => bad.version = "native-animation-controller-time/2".into(),
            "actor" => bad.instance_id = "array-index:0".into(),
            "anchor" => bad.anchor_tick = 1,
            "position" => bad.position_tick = 1.0,
            "speed" => bad.speed_numerator = 17,
            _ => bad.speed_denominator = 0,
        }
        assert!(bad.prepare(&[], 1).is_err(), "{kind}");
    }
    assert!(state.prepare(&[], 0).is_err());
    assert!(state.fade_weight(1.0, 15).is_err());
    assert!(state.fade_weight(0.0, 121).is_err());
    let mut near_limit = state.clone();
    near_limit.position_tick = MAX_SAFE as f64;
    near_limit.anchor_position_tick = near_limit.position_tick;
    assert!(near_limit.prepare(&[], 1).is_err());
    assert!(near_limit
        .prepare(
            &[TimeControl::Speed {
                numerator: 1,
                denominator: 1000
            }],
            1
        )
        .is_err());
    assert_eq!(
        near_limit
            .prepare(&[TimeControl::Pause], 1)
            .unwrap()
            .position_tick,
        MAX_SAFE as f64
    );
    assert!(serde_json::from_value::<TimeControl>(json!({"op":"seek","position_tick":0})).is_err());
    let mut extra = serde_json::to_value(&state).unwrap();
    extra["fakeSuccess"] = json!(true);
    assert!(serde_json::from_value::<ControllerTime>(extra).is_err());
}
