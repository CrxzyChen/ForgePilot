use ai_game_audio::state::State;
use serde_json::{Value, json};

#[path = "native_audio_v2_trace_tests.rs"]
mod trace;

fn key(name: &str) -> Value {
    json!({"object":"actor:audio","component":format!("instance:{name}")})
}
fn packet() -> Value {
    json!({
      "version":"native-audio-presentation/2","session":"session:audio2","execution":"fixture-audio2","revision":0,"tick":0,"reset":true,
      "source":{"version":"native-audio-controls/2",
        "clips":[{"id":"clip:tone","sha256":"a".repeat(64),"sample_rate":8000,"channels":1,"frames":1000,"decodedBytes":4000}],
        "buses":[{"id":"bus:master","key":key("master")},{"id":"bus:effects","key":key("effects")}],
        "listener":key("listener"),"voices":[{"id":"voice:a","key":key("voice"),"emitter":key("emitter")}]},
      "voices":[{"id":"voice:a","active":true,"state":{"schemaVersion":"native-audio-voice/1","voiceId":"voice:a","clipId":"clip:tone","busId":"bus:effects","anchorTick":0,"positionUnits":0,"playSequence":1,"playing":true,"loop":true,"volume":0.5}}],
      "buses":[{"id":"bus:master","active":true,"state":{"schemaVersion":"native-audio-bus/1","busId":"bus:master","volume":0.5,"muted":false}},{"id":"bus:effects","active":true,"state":{"schemaVersion":"native-audio-bus/1","busId":"bus:effects","volume":0.5,"muted":false}}],
      "listener":{"key":key("listener"),"active":true,"state":{"schemaVersion":"native-audio-listener/1","position":{"x":0,"y":0,"z":0}}},
      "emitters":[{"key":key("emitter"),"active":true,"state":{"schemaVersion":"native-audio-emitter/1","position":{"x":6,"y":0,"z":0},"referenceDistance":2,"maximumDistance":10}}]
    })
}
fn resources() -> Vec<Value> {
    vec![
        json!({"id":"clip:tone","kind":"audio","projectPath":"assets/tone.wav","sourceHash":"a".repeat(64)}),
    ]
}
#[test]
fn native_audio_v2_initial_target_state_is_admitted() {
    let state = State::admit(None, packet(), Some(resources())).unwrap();
    assert_eq!(state.voices.len(), 1);
    assert_eq!(state.clips["clip:tone"].frames, 1000);
}

fn delta() -> Value {
    json!({"version":"native-audio-presentation/2","session":"session:audio2","execution":"fixture-audio2","revision":1,"baseRevision":0,"tick":1,"reset":false,"voices":[],"buses":[],"listener":null,"emitters":[]})
}
#[test]
fn native_audio_v2_master_child_spatial_and_missing_bindings() {
    let state = State::admit(None, packet(), Some(resources())).unwrap();
    assert_eq!(state.audio2.as_ref().unwrap().gains["voice:a"], 0.0625);
    let mut master = packet();
    master["voices"][0]["state"]["busId"] = json!("bus:master");
    assert_eq!(
        State::admit(None, master, Some(resources()))
            .unwrap()
            .audio2
            .unwrap()
            .gains["voice:a"],
        0.125
    );
    let mut update = delta();
    let mut row = packet()["listener"].clone();
    row["active"] = json!(false);
    row["state"] = Value::Null;
    update["listener"] = row;
    let next = State::admit(Some(&state), update, None).unwrap();
    assert_eq!(next.audio2.as_ref().unwrap().gains["voice:a"], 0.);
    assert_eq!(
        next.audio2.as_ref().unwrap().diagnostics["voice:a"],
        "NATIVE_AUDIO_SPATIAL_UNAVAILABLE"
    );
    let mut nonspatial = packet();
    nonspatial["source"]["voices"][0]["emitter"] = Value::Null;
    nonspatial["emitters"] = json!([]);
    nonspatial["listener"]["active"] = json!(false);
    assert_eq!(
        State::admit(None, nonspatial, Some(resources()))
            .unwrap()
            .audio2
            .unwrap()
            .gains["voice:a"],
        0.125
    );
}
#[test]
fn native_audio_v2_bad_late_rows_do_not_commit_shared_clock_or_gains() {
    use std::sync::atomic::Ordering;
    let state = State::admit(None, packet(), Some(resources())).unwrap();
    let mut update = delta();
    let mut bus = packet()["buses"][0].clone();
    bus["state"]["volume"] = json!(0.25);
    update["buses"] = json!([bus]);
    let mut emitter = packet()["emitters"][0].clone();
    emitter["state"]["maximumDistance"] = json!(2);
    update["emitters"] = json!([emitter]);
    assert!(State::admit(Some(&state), update.clone(), None).is_err());
    assert_eq!(state.clock.tick.load(Ordering::Acquire), 0);
    assert_eq!(state.clock.revision.load(Ordering::Acquire), 0);
    assert_eq!(state.audio2.as_ref().unwrap().gains["voice:a"], 0.0625);
    update["emitters"] = json!([]);
    let next = State::admit(Some(&state), update.clone(), None).unwrap();
    assert_eq!(next.audio2.as_ref().unwrap().gains["voice:a"], 0.03125);
    assert!(State::admit(Some(&next), update, None).is_err());
    assert_eq!(next.clock.tick.load(Ordering::Acquire), 1);
    let mut mixed = delta();
    mixed["version"] = json!("native-audio-presentation/1");
    mixed["revision"] = json!(2);
    mixed["baseRevision"] = json!(1);
    for field in ["buses", "listener", "emitters"] {
        mixed.as_object_mut().unwrap().remove(field);
    }
    assert!(State::admit(Some(&next), mixed, None).is_err());
}
#[test]
fn native_audio_v2_exact_shapes_membership_and_resource_metadata_reject() {
    let original = packet();
    let mut bad = Vec::new();
    for field in ["source", "voices", "buses", "listener", "emitters"] {
        let mut v = original.clone();
        v.as_object_mut().unwrap().remove(field);
        bad.push(v);
    }
    let mut v = original.clone();
    v["voices"][0].as_object_mut().unwrap().remove("state");
    bad.push(v);
    let mut v = original.clone();
    v["source"]["voices"][0]
        .as_object_mut()
        .unwrap()
        .remove("emitter");
    bad.push(v);
    let mut v = original.clone();
    v["voices"][0]["surprise"] = json!(true);
    bad.push(v);
    let mut v = original.clone();
    v["voices"]
        .as_array_mut()
        .unwrap()
        .push(original["voices"][0].clone());
    bad.push(v);
    let mut v = original.clone();
    v["buses"][1]["id"] = json!("bus:master");
    bad.push(v);
    let mut v = original.clone();
    v["source"]["voices"][0]["key"] = key("listener");
    bad.push(v);
    let mut v = original.clone();
    v["source"]["clips"][0]["decodedBytes"] = json!(4004);
    bad.push(v);
    let mut v = original.clone();
    v["source"]["clips"][0]["sha256"] = json!("b".repeat(64));
    bad.push(v);
    let mut v = original.clone();
    v["listener"]["state"]["position"]["x"] = json!(1e10);
    bad.push(v);
    let mut v = original.clone();
    v["voices"][0]["state"]["anchorTick"] = json!(1);
    bad.push(v);
    let mut v = original.clone();
    v["voices"] = Value::Array(vec![original["voices"][0].clone(); 129]);
    bad.push(v);
    for (index, raw) in bad.into_iter().enumerate() {
        assert!(
            State::admit(None, raw, Some(resources())).is_err(),
            "negative{index}"
        );
    }
    let mut empty = original;
    empty["source"] = Value::Null;
    empty["voices"] = json!([]);
    empty["buses"] = json!([]);
    empty["listener"] = Value::Null;
    empty["emitters"] = json!([]);
    assert!(
        State::admit(None, empty, Some(vec![]))
            .unwrap()
            .voices
            .is_empty()
    );
}

fn projection_input(
    raw: &Value,
) -> (
    std::collections::BTreeMap<
        String,
        std::collections::BTreeMap<String, ai_game_core::ComponentData>,
    >,
    std::collections::BTreeMap<String, Value>,
) {
    let source = &raw["source"];
    let mut components = std::collections::BTreeMap::<
        String,
        std::collections::BTreeMap<String, ai_game_core::ComponentData>,
    >::new();
    for (kind, rows) in [
        ("audio:voice", raw["voices"].as_array().unwrap().clone()),
        ("audio:bus", raw["buses"].as_array().unwrap().clone()),
        ("audio:listener", vec![raw["listener"].clone()]),
        ("audio:emitter", raw["emitters"].as_array().unwrap().clone()),
    ] {
        for row in rows {
            let key = if kind == "audio:voice" || kind == "audio:bus" {
                source[if kind == "audio:voice" {
                    "voices"
                } else {
                    "buses"
                }]
                .as_array()
                .unwrap()
                .iter()
                .find(|b| b["id"] == row["id"])
                .unwrap()["key"]
                    .clone()
            } else {
                row["key"].clone()
            };
            let key: ai_game_core::ComponentKey = serde_json::from_value(key).unwrap();
            components.entry(key.object).or_default().insert(
                key.component,
                ai_game_core::ComponentData {
                    enabled: true,
                    component_type: Some(kind.into()),
                    value: row["state"].clone(),
                },
            );
        }
    }
    let metadata = components
        .keys()
        .map(|id| (id.clone(), json!({"enabled":true,"visible":true})))
        .collect();
    (components, metadata)
}
#[test]
fn native_audio_v2_projection_visits_dirty_keys_and_stages_bad_type() {
    use ai_game_presentation::audio::projection_v2::Projection;
    use std::collections::BTreeSet;
    let p = packet();
    let (mut components, mut metadata) = projection_input(&p);
    let mut projection = Projection::new(&p["source"], &components, &metadata).unwrap();
    let initial = projection.reset("session:audio2", "fixture-audio2", 0);
    State::admit(None, initial.clone(), Some(resources())).unwrap();
    let cold = projection.visited_rows;
    for tick in 1..=600 {
        projection
            .update(&BTreeSet::new(), &components, &metadata)
            .unwrap();
        assert!(
            projection
                .take("session:audio2", "fixture-audio2", tick)
                .is_none()
        );
    }
    assert_eq!(projection.visited_rows, cold);
    let master: ai_game_core::ComponentKey = serde_json::from_value(key("master")).unwrap();
    components
        .get_mut("actor:audio")
        .unwrap()
        .get_mut("instance:master")
        .unwrap()
        .value["volume"] = json!(0.25);
    projection
        .update(&BTreeSet::from([master.clone()]), &components, &metadata)
        .unwrap();
    let update = projection
        .take("session:audio2", "fixture-audio2", 601)
        .unwrap();
    assert_eq!(projection.visited_rows, cold + 1);
    assert_eq!(update["buses"].as_array().unwrap().len(), 1);
    assert_eq!(update["voices"], json!([]));
    assert!(update["listener"].is_null());
    let before = projection.reset("session:audio2", "fixture-audio2", 601);
    components
        .get_mut("actor:audio")
        .unwrap()
        .get_mut("instance:master")
        .unwrap()
        .component_type = Some("wrong:type".into());
    assert!(
        projection
            .update(&BTreeSet::from([master]), &components, &metadata)
            .is_err()
    );
    assert_eq!(
        projection.reset("session:audio2", "fixture-audio2", 601),
        before
    );
    components
        .get_mut("actor:audio")
        .unwrap()
        .get_mut("instance:master")
        .unwrap()
        .component_type = Some("audio:bus".into());
    metadata.get_mut("actor:audio").unwrap()["enabled"] = json!(false);
    let all = projection.objects["actor:audio"].clone();
    projection.update(&all, &components, &metadata).unwrap();
    let disabled = projection.reset("session:audio2", "fixture-audio2", 602);
    assert_eq!(disabled["voices"][0]["active"], false);
    assert!(
        State::admit(None, disabled, Some(resources()))
            .unwrap()
            .audio2
            .unwrap()
            .gains
            .is_empty()
    );
}
