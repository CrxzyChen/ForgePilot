use super::*;
use serde_json::json;
fn definition(duration: u64) -> serde_json::Value {
    json!({"version":"native-locomotion-controller/1","id":"controller:locomotion","entryState":"state:idle",
    "parameters":[{"id":"parameter:speed","default":0,"min":0,"max":1}],
    "states":[{"id":"state:idle","clipId":"clip:idle"},{"id":"state:walk","clipId":"clip:walk"}],
    "transitions":[
        {"id":"transition:walk","from":"state:idle","to":"state:walk","parameter":"parameter:speed","operator":"gt","value":0.5,"durationTicks":duration},
        {"id":"transition:idle","from":"state:walk","to":"state:idle","parameter":"parameter:speed","operator":"lte","value":0.5,"durationTicks":duration}
    ]})
}
fn program(duration: u64) -> ControllerProgram {
    ControllerProgram::parse(
        &serde_json::to_vec(&definition(duration)).unwrap(),
        &"a".repeat(64),
        &["clip:idle".into(), "clip:walk".into(), "clip:attack".into()]
            .into_iter()
            .collect(),
    )
    .unwrap()
}
fn update(value: f64) -> BTreeMap<String, f64> {
    [("parameter:speed".into(), value)].into_iter().collect()
}

#[test]
fn thirty_two_actor_decisions_are_independent_and_material_parts_do_not_repeat_them() {
    let p = program(15);
    let empty = BTreeMap::new();
    let mut states: Vec<_> = (0..32)
        .map(|i| {
            p.initial_state(&format!("animation-instance:actor-{i:02}"))
                .unwrap()
        })
        .collect();
    for tick in 1..=120 {
        states = p
            .prepare_batch(
                &states
                    .iter()
                    .map(|state| ActorInput {
                        state,
                        updates: &empty,
                    })
                    .collect::<Vec<_>>(),
                tick,
            )
            .unwrap()
            .into_iter()
            .map(|d| d.state)
            .collect();
    }
    let speed = update(1.0);
    let actors: Vec<_> = states
        .iter()
        .enumerate()
        .map(|(i, state)| ActorInput {
            state,
            updates: if i == 0 { &empty } else { &speed },
        })
        .collect();
    let decisions = p.prepare_batch(&actors, 121).unwrap();
    assert_eq!(decisions.len(), 32);
    assert_eq!(
        decisions.iter().filter(|d| d.clip_change.is_some()).count(),
        31
    );
    assert_eq!(decisions[0].state.state_id, "state:idle");
    assert!(decisions[1..]
        .iter()
        .all(|d| d.state.state_id == "state:walk"));
    for d in &decisions[1..] {
        assert_eq!(p.blend_weight(&d.state).unwrap(), Some(1.0 / 15.0));
    }
    // Four semantic presentation consumers reuse each resulting actor state;
    // no material consumer is submitted as a second authoritative actor.
    let consumers: Vec<_> = decisions
        .iter()
        .flat_map(|d| (0..4).map(move |_| &d.state))
        .collect();
    assert_eq!(consumers.len(), 128);
    for actor in 0..32 {
        assert!(consumers[actor * 4..actor * 4 + 4]
            .iter()
            .all(|s| std::ptr::eq(*s, &decisions[actor].state)));
    }
    assert!(states
        .iter()
        .all(|s| s.state_id == "state:idle" && s.tick == 120));
}

#[test]
fn fifteen_tick_fade_defers_reversal_and_restores_exact_continuation() {
    let p = program(15);
    let empty = BTreeMap::new();
    let mut state = p
        .step(
            &p.initial_state("animation-instance:a").unwrap(),
            &update(1.0),
            1,
        )
        .unwrap()
        .state;
    assert_eq!(state.transition.as_ref().unwrap().start_tick, 0);
    state = p.step(&state, &update(0.0), 2).unwrap().state;
    assert_eq!(state.state_id, "state:walk");
    assert_eq!(state.parameters["parameter:speed"], 0.0);
    for tick in 3..15 {
        let restored: ControllerState =
            serde_json::from_slice(&serde_json::to_vec(&state).unwrap()).unwrap();
        assert_eq!(
            p.step(&state, &empty, tick).unwrap(),
            p.step(&restored, &empty, tick).unwrap()
        );
        state = p.step(&state, &empty, tick).unwrap().state;
        assert_eq!(p.blend_weight(&state).unwrap(), Some(tick as f64 / 15.0));
    }
    let reversal = p.step(&state, &empty, 15).unwrap();
    assert_eq!(reversal.state.state_id, "state:idle");
    assert_eq!(reversal.clip_change.as_ref().unwrap().start_tick, 14);
    assert_eq!(p.blend_weight(&reversal.state).unwrap(), Some(1.0 / 15.0));
    let mut state = reversal.state;
    for tick in 16..=29 {
        state = p.step(&state, &empty, tick).unwrap().state;
    }
    assert!(state.transition.is_none());
    assert_eq!(state.state_id, "state:idle");
    for duration in [0, 1] {
        let p = program(duration);
        let state = p
            .step(
                &p.initial_state("animation-instance:a").unwrap(),
                &update(1.0),
                1,
            )
            .unwrap()
            .state;
        assert!(state.transition.is_none());
        p.validate_state(&state).unwrap();
        assert_eq!(
            p.step(&state, &empty, 2).unwrap().state.state_id,
            "state:walk"
        );
    }
}

#[test]
fn invalid_parameters_or_final_actor_reject_atomic_batch_without_mutation() {
    let p = program(15);
    let empty = BTreeMap::new();
    let speed = update(1.0);
    let states: Vec<_> = (0..32)
        .map(|i| {
            p.initial_state(&format!("animation-instance:actor-{i}"))
                .unwrap()
        })
        .collect();
    let before = states.clone();
    for updates in [
        update(2.0),
        update(f64::NAN),
        [("parameter:unknown".into(), 0.0)].into_iter().collect(),
    ] {
        let mut inputs: Vec<_> = states
            .iter()
            .map(|state| ActorInput {
                state,
                updates: &speed,
            })
            .collect();
        inputs[31].updates = &updates;
        assert!(p.prepare_batch(&inputs, 1).is_err());
        assert_eq!(states, before);
    }
    assert!(p
        .prepare_batch(
            &[
                ActorInput {
                    state: &states[0],
                    updates: &empty
                },
                ActorInput {
                    state: &states[0],
                    updates: &empty
                }
            ],
            1
        )
        .is_err());
    assert!(p.step(&states[0], &speed, 2).is_err());
    let mut too_many = states.clone();
    too_many.push(p.initial_state("animation-instance:extra").unwrap());
    assert!(p
        .prepare_batch(
            &too_many
                .iter()
                .map(|state| ActorInput {
                    state,
                    updates: &empty
                })
                .collect::<Vec<_>>(),
            1
        )
        .is_err());
}

#[test]
fn source_and_saved_state_reject_unknown_semantics_revisions_and_forged_fades() {
    let p = program(15);
    let clips = ["clip:idle".into(), "clip:walk".into()]
        .into_iter()
        .collect();
    for mutation in [
        "version",
        "extra",
        "clip",
        "duplicate",
        "ambiguous",
        "parameter",
        "duration",
        "range",
        "third-state",
    ] {
        let mut d = definition(15);
        match mutation {
            "version" => d["version"] = json!("native-locomotion-controller/2"),
            "extra" => d["fakeSuccess"] = json!(true),
            "clip" => d["states"][1]["clipId"] = json!("clip:missing"),
            "duplicate" => d["states"][1]["id"] = json!("state:idle"),
            "ambiguous" => d["transitions"][1]["from"] = json!("state:idle"),
            "parameter" => d["transitions"][0]["parameter"] = json!("parameter:unknown"),
            "duration" => d["transitions"][0]["durationTicks"] = json!(121),
            "range" => d["parameters"][0]["default"] = json!(2),
            _ => {
                let third = json!({"id":"state:attack","clipId":"clip:idle"});
                d["states"].as_array_mut().unwrap().push(third);
            }
        }
        assert!(
            ControllerProgram::parse(&serde_json::to_vec(&d).unwrap(), &"a".repeat(64), &clips)
                .is_err(),
            "{mutation}"
        );
    }
    let saved = p
        .step(
            &p.initial_state("animation-instance:a").unwrap(),
            &update(1.0),
            1,
        )
        .unwrap()
        .state;
    let mut absent = serde_json::to_value(&saved).unwrap();
    absent.as_object_mut().unwrap().remove("transition");
    assert!(serde_json::from_value::<ControllerState>(absent).is_err());
    for mutation in [
        "hash",
        "state",
        "parameter",
        "transition",
        "origin",
        "target",
        "duration",
        "start",
        "expired",
        "epoch",
    ] {
        let mut invalid = saved.clone();
        match mutation {
            "hash" => invalid.definition_hash = "b".repeat(64),
            "state" => invalid.state_id = "state:missing".into(),
            "parameter" => {
                invalid.parameters.clear();
            }
            "transition" => invalid.transition.as_mut().unwrap().id = "transition:unknown".into(),
            "origin" => invalid.transition.as_mut().unwrap().from = "state:missing".into(),
            "target" => invalid.transition.as_mut().unwrap().to = "state:idle".into(),
            "duration" => invalid.transition.as_mut().unwrap().duration_ticks = 0,
            "start" => invalid.transition.as_mut().unwrap().start_tick = 1,
            "expired" => invalid.tick = 15,
            _ => invalid.tick = MAX_SAFE + 1,
        }
        assert!(p.validate_state(&invalid).is_err(), "{mutation}");
    }
    let mut near_end = p.initial_state("animation-instance:a").unwrap();
    near_end.tick = MAX_SAFE - 1;
    assert!(p.step(&near_end, &update(1.0), MAX_SAFE).is_err());
    assert!(ControllerProgram::parse(&vec![b' '; 65537], &"a".repeat(64), &clips).is_err());
}

#[test]
fn declared_controller_fade_matches_existing_sixteen_bone_native_crossfade_math() {
    use crate::animation_hierarchy::Node;
    use crate::animation_instance::{sample_crossfade, Clip, Crossfade};
    let p = program(15);
    let empty = BTreeMap::new();
    let mut state = p.initial_state("animation-instance:a").unwrap();
    for tick in 1..=120 {
        state = p.step(&state, &empty, tick).unwrap().state;
    }
    let decision = p.step(&state, &update(1.0), 121).unwrap();
    let change = decision.clip_change.unwrap();
    state = decision.state;
    let playback = |clip: &str, anchor: u64| json!({"schemaVersion":"1.0.0","instanceId":"animation-instance:a","animationId":"animation:test","clipId":clip,"simulationTicksPerSecond":60,"anchorTick":anchor,"positionTick":0,"speed":{"numerator":1,"denominator":1},"playing":true,"loop":true});
    let fade:Crossfade=serde_json::from_value(json!({"schemaVersion":"1.0.0","from":playback(&change.from_clip,0),"to":playback(&change.to_clip,change.start_tick),"startTick":change.start_tick,"durationTicks":change.duration_ticks})).unwrap();
    let clips:Vec<Clip>=serde_json::from_value(json!([
        {"id":"clip:idle","durationTicks":60,"tracks":[]},
        {"id":"clip:walk","durationTicks":60,"tracks":[{"id":"track:root","target":{"kind":"bone","id":"bone:joint0"},"path":"translation","interpolation":"LINEAR","keys":[{"id":"key:start","tick":0,"value":[0,0,0]},{"id":"key:end","tick":60,"value":[6,0,0]}]}]}
    ])).unwrap();
    let bones:Vec<Node>=serde_json::from_value(json!((0..16).map(|i|json!({"id":format!("bone:joint{i}"),"parentId":if i==0 {serde_json::Value::Null}else{json!(format!("bone:joint{}",i-1))},"pose":{"translation":[0,0,0],"rotation":[0,0,0,1],"scale":[1,1,1]}})).collect::<Vec<_>>())).unwrap();
    for tick in 121..135 {
        if tick > 121 {
            state = p.step(&state, &empty, tick).unwrap().state;
        }
        let (weight, poses) =
            sample_crossfade("animation:test", 60, &fade, &clips, &[], &bones, tick).unwrap();
        assert_eq!(Some(weight), p.blend_weight(&state).unwrap());
        assert_eq!(poses.len(), 16);
        assert!(
            (poses["bone:joint0"].translation[0] - ((tick - 120) as f64 * 0.1 * weight)).abs()
                < 1e-12
        );
    }
    state = p.step(&state, &empty, 135).unwrap().state;
    assert_eq!(p.blend_weight(&state).unwrap(), None);
    let (weight, poses) =
        sample_crossfade("animation:test", 60, &fade, &clips, &[], &bones, 135).unwrap();
    assert_eq!(weight, 1.0);
    assert!((poses["bone:joint0"].translation[0] - 1.5).abs() < 1e-12);
}
