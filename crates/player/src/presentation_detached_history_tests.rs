use std::{sync::Arc,collections::BTreeMap};
use serde_json::Value;
use ai_game_presentation::projection::{burst::Burst,cache::ProjectionCache as Scene};
use ai_game_presentation::budget;
use ai_game_presentation::projection::detached_history::*;
use crate::projection::cache::ObjectInput;
use ai_game_presentation::observation::steps::StepTimings;
use ai_game_core::ComponentData;
use serde_json::json;

fn burst(start: i64) -> Value {
    let descriptor: Value = serde_json::from_str(include_str!(
        "../../../schemas/native-burst3d-component.json"
    ))
    .unwrap();
    let mut value = Value::Object(
        descriptor["fields"]
            .as_array()
            .unwrap()
            .iter()
            .map(|field| {
                (
                    field["name"].as_str().unwrap().into(),
                    field["default"].clone(),
                )
            })
            .collect(),
    );
    value["version"] = "native-burst3d/6".into();
    value["detachOnTrigger"] = true.into();
    value["maxBursts"] = 4.into();
    value["durationTicks"] = 60.into();
    value["delayTicks"] = 8.into();
    value["startTick"] = start.into();
    value["alphaCurve"] = json!({"x":0,"y":0.6,"z":0});
    value
}
fn scene() -> Scene {
    let mut scene = Scene::new(Arc::new(BTreeMap::new()), true, true, false, false);
    let descriptor: Value = serde_json::from_str(include_str!(
        "../../../schemas/native-camera3d-component.json"
    ))
    .unwrap();
    let camera = Value::Object(
        descriptor["fields"]
            .as_array()
            .unwrap()
            .iter()
            .map(|field| {
                (
                    field["name"].as_str().unwrap().into(),
                    field["default"].clone(),
                )
            })
            .collect(),
    );
    scene
        .apply(
            ObjectInput {
                id: "fixture:camera".into(),
                metadata: Some(json!({"enabled":true,"visible":true,"order":0})),
                values: [(
                    "instance:camera".into(),
                    ComponentData {
                        value: camera,
                        enabled: true,
                        component_type: Some("render:camera3d".into()),
                    },
                )]
                .into(),
                matrix2d: None,
                matrix3d: Some([1., 0., 0., 0., 1., 0., 0., 0., 1., 0., 0., 20.]),
                animation: Ok(None),
            },
            &mut StepTimings::default(),
        )
        .unwrap();
    scene.finish().unwrap();
    scene
}
fn apply(scene: &mut Scene, id: &str, start: i64, tick: u64, x: f64) {
    scene.tick = tick;
    scene
        .apply(input(id, burst(start), x), &mut StepTimings::default())
        .unwrap();
    scene.finish().unwrap();
}
fn input(id: &str, burst: Value, x: f64) -> ObjectInput {
    ObjectInput {
        id: id.into(),
        metadata: Some(json!({"enabled":true,"visible":true,"order":0})),
        values: BTreeMap::from([
            (
                "instance:mesh".into(),
                ComponentData {
                    value: json!({}),
                    enabled: true,
                    component_type: Some("render:mesh3d".into()),
                },
            ),
            (
                "instance:burst".into(),
                ComponentData {
                    value: burst,
                    enabled: true,
                    component_type: Some("render:burst3d".into()),
                },
            ),
        ])
        .into(),
        matrix2d: None,
        matrix3d: Some([1., 0., 0., 0., 1., 0., 0., 0., 1., x, 0., 0.]),
        animation: Ok(None),
    }
}
fn records(scene: &Scene, id: &str) -> Value {
    scene.parts[id].1[0]["burstEmissions"].clone()
}

#[test]
fn detached_history_roundtrip_preserves_affines_delay_and_first_dirty_trigger() {
    let mut live = scene();
    apply(&mut live, "fixture:emitter", 1, 1, 2.);
    apply(&mut live, "fixture:emitter", 5, 5, 8.);
    apply(&mut live, "fixture:emitter", 5, 6, 99.);
    let before = records(&live, "fixture:emitter");
    assert_eq!(before.as_array().unwrap().len(), 2);
    let history = History::capture(&live, 6).unwrap();
    assert_eq!(history.capture_tick(), 6);
    assert!(!history.is_empty());
    // Both records are legitimately pending their eight-Tick delay.
    assert!(
        history.emitters[0]
            .emissions
            .iter()
            .all(|e| Burst::parse(&e.burst).unwrap().phase(6).is_none())
    );
    let decoded: History = serde_json::from_slice(&serde_json::to_vec(&history).unwrap()).unwrap();
    let mut restored = scene();
    apply(&mut restored, "fixture:emitter", 5, 6, 99.);
    assert_eq!(records(&restored, "fixture:emitter"), json!([]));
    restored.install_detached_history(decoded, 6).unwrap();
    assert_eq!(records(&restored, "fixture:emitter"), before);
    let retained = restored.parts["fixture:emitter"].clone();
    restored.prune_preparation_seed("fixture:emitter");
    assert!(Arc::ptr_eq(&retained, &restored.parts["fixture:emitter"]));
    apply(&mut restored, "fixture:emitter", 7, 7, 200.);
    let next = records(&restored, "fixture:emitter");
    assert_eq!(next.as_array().unwrap().len(), 3);
    assert_eq!(next[0]["worldMatrix"][12], 2.);
    assert_eq!(next[1]["worldMatrix"][12], 8.);
    assert_eq!(next[2]["worldMatrix"][12], 200.);
    let recaptured = History::capture(&restored, 7).unwrap();
    let mut changed = scene();
    apply(&mut changed, "fixture:emitter", 7, 7, 200.);
    changed
        .install_detached_history(recaptured.clone(), 7)
        .unwrap();
    changed.prune_preparation_seed("fixture:emitter");
    let mut appearance = burst(7);
    appearance["durationTicks"] = 61.into();
    changed.tick = 8;
    changed
        .apply(
            input("fixture:emitter", appearance, 400.),
            &mut StepTimings::default(),
        )
        .unwrap();
    assert_eq!(records(&changed, "fixture:emitter"), json!([]));
    let mut deleted = scene();
    apply(&mut deleted, "fixture:emitter", 7, 7, 200.);
    deleted.install_detached_history(recaptured, 7).unwrap();
    deleted.prune_preparation_seed("fixture:emitter");
    let mut deletion = input("fixture:emitter", burst(7), 200.);
    deletion.metadata = None;
    deleted.tick = 8;
    deleted
        .apply(deletion, &mut StepTimings::default())
        .unwrap();
    assert!(!deleted.parts.contains_key("fixture:emitter"));
    apply(&mut restored, "fixture:emitter", -1, 8, 300.);
    assert_eq!(records(&restored, "fixture:emitter"), json!([]));
    assert!(History::capture(&restored, 8).unwrap().is_empty());
    restored.prune_preparation_seed("fixture:emitter");
    assert!(!restored.parts.contains_key("fixture:emitter"));
}

#[test]
fn detached_history_rejects_corruption_and_late_binding_atomically() {
    let mut live = scene();
    for (id, x) in [("fixture:a", 2.), ("fixture:b", 4.)] {
        apply(&mut live, id, 1, 1, x);
    }
    let history = History::capture(&live, 2).unwrap();
    let encoded = serde_json::to_value(&history).unwrap();
    for case in [
        "version",
        "tick",
        "duplicate",
        "draw",
        "asset",
        "settings",
        "seed",
        "matrix",
        "future",
        "unknown",
        "missing-medium",
        "medium",
    ] {
        let mut invalid = encoded.clone();
        match case {
            "version" => invalid["version"] = "native-detached-history/99".into(),
            "tick" => invalid["captureTick"] = 3.into(),
            "duplicate" => invalid["emitters"][1] = invalid["emitters"][0].clone(),
            "draw" => invalid["emitters"][1]["drawId"] = "render:foreign".into(),
            "asset" => invalid["emitters"][1]["asset"] = json!({"id":"fixture:other"}),
            "settings" => {
                invalid["emitters"][1]["emissions"][0]["burst"]["durationTicks"] = 61.into()
            }
            "seed" => invalid["emitters"][1]["emissions"][0]["burst"]["seed"] = 91.into(),
            "matrix" => invalid["emitters"][1]["emissions"][0]["worldMatrix"][15] = 0.into(),
            "future" => invalid["emitters"][1]["emissions"][0]["burst"]["startTick"] = 30.into(),
            "unknown" => invalid["emitters"][1]["gpuHandle"] = 1.into(),
            "missing-medium" => {
                invalid["emitters"][1]
                    .as_object_mut()
                    .unwrap()
                    .remove("particleMedium");
            }
            "medium" => {
                invalid["emitters"][1]["particleMedium"] = json!({"version":"native-particle-medium/1","softDistance":1,"density":1,"lighting":"smoke","scattering":0})
            }
            _ => unreachable!(),
        }
        let mut candidate = scene();
        for id in ["fixture:a", "fixture:b"] {
            apply(&mut candidate, id, 1, 2, 99.);
        }
        let a = candidate.parts["fixture:a"].clone();
        let b = candidate.parts["fixture:b"].clone();
        let result = serde_json::from_value::<History>(invalid)
            .map_err(|e| e.to_string())
            .and_then(|history| candidate.install_detached_history(history, 2));
        assert!(result.is_err(), "{case}");
        assert!(Arc::ptr_eq(&a, &candidate.parts["fixture:a"]), "{case}");
        assert!(Arc::ptr_eq(&b, &candidate.parts["fixture:b"]), "{case}");
    }
}

#[test]
fn detached_history_bounds_expiry_and_seed_retirement_preserve_existing_limits() {
    let mut live = scene();
    apply(&mut live, "fixture:emitter", 1, 1, 2.);
    let history = History::capture(&live, 2).unwrap();
    assert!(history.retained_bytes().unwrap() < LIMIT);
    assert!(History::capture(&live, 69).unwrap().is_empty());
    let mut excessive = history.clone();
    excessive.emitters[0].asset = json!({"oversized":"x".repeat(LIMIT)});
    assert!(excessive.retained_bytes().is_err());
    let mut excessive = history.clone();
    excessive.emitters[0].emissions = vec![excessive.emitters[0].emissions[0].clone(); 5];
    assert!(excessive.validate().is_err());
    let mut excessive = history.clone();
    excessive.emitters = vec![excessive.emitters[0].clone(); 17];
    assert!(excessive.validate().is_err());
    let mut particles = history.clone();
    particles.emitters = (0..5)
        .map(|n| {
            let mut emitter = history.emitters[0].clone();
            emitter.object_id = format!("fixture:emitter{n}");
            emitter.draw_id = format!("render:draw{n}");
            emitter.burst["count"] = 16.into();
            emitter.emissions[0].burst["count"] = 16.into();
            emitter
        })
        .collect();
    assert!(particles.validate().is_err());
    let mut nonfinite = history.clone();
    nonfinite.emitters[0].emissions[0].world_matrix[12] = Value::Null;
    assert!(nonfinite.validate().is_err());

    let mut expired = history.clone();
    expired.capture_tick = 69;
    let mut expired_scene = scene();
    apply(&mut expired_scene, "fixture:emitter", 1, 69, 50.);
    expired_scene.install_detached_history(expired, 69).unwrap();
    assert_eq!(records(&expired_scene, "fixture:emitter"), json!([]));

    let mut candidate = scene();
    apply(&mut candidate, "fixture:emitter", 1, 2, 99.);
    candidate.resources = Arc::new(BTreeMap::from([(
        "fixture:oversized".into(),
        json!("x".repeat(budget::OUTPUT_BYTES)),
    )]));
    let original = candidate.parts["fixture:emitter"].clone();
    assert!(
        candidate
            .install_detached_history(history.clone(), 2)
            .is_err()
    );
    assert!(Arc::ptr_eq(&original, &candidate.parts["fixture:emitter"]));

    let mut candidate = scene();
    apply(&mut candidate, "fixture:emitter", 1, 2, 99.);
    candidate.install_detached_history(history, 2).unwrap();
    let weak = Arc::downgrade(&candidate.parts["fixture:emitter"]);
    candidate.clear();
    assert!(weak.upgrade().is_none());
    assert!(candidate.parts.is_empty());
}

#[test]
fn detached_history_future_binding_and_local_owner_are_explicit() {
    let mut live = scene();
    apply(&mut live, "fixture:emitter", 8, 1, 3.);
    let history = History::capture(&live, 2).unwrap();
    assert_eq!(history.emitters[0].emissions[0].burst["startTick"], 8);
    let mut candidate = scene();
    apply(&mut candidate, "fixture:emitter", 8, 2, 20.);
    candidate.install_detached_history(history, 2).unwrap();
    assert_eq!(
        records(&candidate, "fixture:emitter")[0]["worldMatrix"][12],
        3.
    );

    let (program, scene) = crate::application_execution_tests::tests::fixture();
    let mut player = crate::ExecutionOwner::open(&program, &scene).unwrap();
    assert!(
        player
            .visual
            .capture_local_detached_history(0)
            .unwrap()
            .unwrap()
            .is_empty()
    );
    player
        .step_prepared(&[], &mut StepTimings::default(), false)
        .unwrap();
    assert!(
        player
            .visual
            .capture_local_detached_history(player.tick())
            .unwrap()
            .is_none()
    );
    {
        let ports = player.output_ports();
        ports
            .visual
            .complete_controller_observation(ports.source, |requests| {
                ports
                    .runtime
                    .capture_animation_poses(requests)
                    .map_err(ai_game_application::execution_error::diagnostic)
            })
    }
    .unwrap();
    assert!(
        player
            .visual
            .capture_local_detached_history(player.tick())
            .unwrap()
            .is_none()
    );
}
