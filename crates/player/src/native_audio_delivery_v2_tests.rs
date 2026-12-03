use crate::ai_game_audio::state::State;
use crate::ExecutionOwner;
use serde_json::{Value, json};
use std::collections::BTreeSet;

pub(crate) fn fixture() -> (Value, Value) {
    let reference: Value = serde_json::from_str(include_str!(
        "../../../fixtures/engine/runtime/audio2-player-reference.json"
    ))
    .unwrap();
    let mut program: Value = serde_json::from_str(include_str!(
        "../../../fixtures/engine/runtime/audio-control-source.json"
    ))
    .unwrap();
    program["audio"] = reference["source"].clone();
    program["components"] = reference["components"].clone();
    program["components"].as_array_mut().unwrap().push(json!([
        {"object":"actor:camera","component":"instance:camera"},
        {"component_type":"render:camera2d","enabled":true,"value":{"zoom":1,"primary":true,"clearColor":"#000000"}}
    ]));
    let objects: BTreeSet<_> = program["components"]
        .as_array()
        .unwrap()
        .iter()
        .map(|c| c[0]["object"].as_str().unwrap().to_owned())
        .collect();
    program["objects"] = json!(objects);
    program["systems"][0]["writable"] = json!([]);
    program["registry"] = json!({"schemaVersion":"native-registry/4", "prefabs":{}, "components":[
        {"type":"render:camera2d","label":"Camera","fields":[
            {"name":"zoom","type":"number","default":1},{"name":"primary","type":"boolean","default":true},
            {"name":"clearColor","type":"color","default":"#000000"}]},
        serde_json::from_str::<Value>(include_str!("../../../schemas/native-audio-voice-component.json")).unwrap(),
        serde_json::from_str::<Value>(include_str!("../../../schemas/native-audio-bus-component.json")).unwrap(),
        serde_json::from_str::<Value>(include_str!("../../../schemas/native-audio-listener-component.json")).unwrap(),
        serde_json::from_str::<Value>(include_str!("../../../schemas/native-audio-emitter-component.json")).unwrap(),
    ]});
    let scene = json!({"id":"scene:audio","space":"2d","objects":objects.iter().map(|id| {
        let components: Vec<_> = program["components"].as_array().unwrap().iter()
            .filter(|pair| pair[0]["object"] == *id)
            .map(|pair| json!({"id":pair[0]["component"],"type":pair[1]["component_type"],
                "enabled":pair[1].get("enabled").cloned().unwrap_or(json!(true)),"data":pair[1]["value"]})).collect();
        json!({"id":id,"name":id,"parentId":null,"order":0,"enabled":true,"visible":true,"components":components})
    }).collect::<Vec<_>>()});
    (
        json!({"version":"native-player/15","program":program,"resources":reference["resources"],"rendering":{"version":"native-scene-render/1"}}),
        scene,
    )
}

#[test]
fn public_player15_audio_source_and_cold_admission_do_not_run_inactive_modules() {
    let (value, scene) = fixture();
    ExecutionOwner::open(&value, &scene).unwrap();
    let mut inactive = value.clone();
    inactive["program"]["modules"][0]["code"] = json!("throw Error('inactive must not execute')");
    admit(&inactive).unwrap();
    let mut catalog = value.clone();
    catalog["version"] = json!("native-player/16");
    catalog["scene_catalog"] = json!({"scene:next":{"native":inactive,"scene":scene}});
    ExecutionOwner::open(&catalog, &scene).unwrap();
    catalog["scene_catalog"]["scene:next"]["native"]["program"]["components"][0][1]["enabled"] =
        json!(false);
    assert!(
        ExecutionOwner::open(&catalog, &scene)
            .err()
            .unwrap()
            .contains("SDK_AUDIO_STATE_INVALID")
    );
    for version in ["native-player/5", "native-player/9", "native-player/13"] {
        let mut old = value.clone();
        old["version"] = json!(version);
        assert!(
            ExecutionOwner::open(&old, &scene)
                .err()
                .unwrap()
                .contains("NATIVE_AUDIO_V2_UNAVAILABLE")
        );
    }
}

#[test]
fn public_audio2_missing_extra_bindings_source_and_resources_reject_independently() {
    let (value, _) = fixture();
    for field in ["listener", "clips", "voices", "buses"] {
        let mut bad = value.clone();
        bad["program"]["audio"]
            .as_object_mut()
            .unwrap()
            .remove(field);
        assert!(admit(&bad).is_err());
    }
    for mutation in 0..6 {
        let mut bad = value.clone();
        match mutation {
            0 => {
                bad["resources"].as_array_mut().unwrap().pop();
            }
            1 => bad["resources"][0]["sourceHash"] = json!("0".repeat(64)),
            2 => {
                bad["program"]["components"]
                    .as_array_mut()
                    .unwrap()
                    .remove(0);
            }
            3 => {
                bad["program"]["audio"]["voices"][0]["emitter"] =
                    json!({"object":"missing:object","component":"missing:emitter"})
            }
            4 => bad["program"]["audio"]["clips"][0]["frames"] = json!(0),
            _ => {
                bad["program"].as_object_mut().unwrap().remove("audio");
                bad["resources"] = json!([]);
            }
        }
        assert!(admit(&bad).is_err(), "mutation {mutation}");
    }
}

#[test]
fn r16_empty_audio_projection_replaces_source_without_changing_output_family() {
    let (value, _) = fixture();
    let mut components = std::collections::BTreeMap::new();
    for pair in value["program"]["components"].as_array().unwrap() {
        let key: ai_game_core::ComponentKey = serde_json::from_value(pair[0].clone()).unwrap();
        components
            .entry(key.object)
            .or_insert_with(std::collections::BTreeMap::new)
            .insert(
                key.component,
                serde_json::from_value(pair[1].clone()).unwrap(),
            );
    }
    let source = ai_game_presentation::audio::projection::AudioProjection::r16(
        Some(&value["program"]["audio"]),
        &components,
        &Default::default(),
    )
    .unwrap();
    let resources = serde_json::from_value(value["resources"].clone()).unwrap();
    let state = State::admit(
        None,
        source.reset("session:first", "first", 0).unwrap(),
        Some(resources),
    )
    .unwrap();
    let mut empty = ai_game_presentation::audio::projection::AudioProjection::r16(
        None,
        &Default::default(),
        &Default::default(),
    )
    .unwrap();
    let packet = empty.reset("session:ui", "ui", 0).unwrap();
    assert_eq!(packet["version"], "native-audio-presentation/2");
    assert!(packet["source"].is_null());
    let next = State::admit(Some(&state), packet, Some(vec![])).unwrap();
    assert!(next.voices.is_empty() && next.clips.is_empty() && next.resources.is_empty());
    assert!(empty.take("session:ui", "ui", 10).is_none());
    let resources = serde_json::from_value(value["resources"].clone()).unwrap();
    let restored = State::admit(
        Some(&next),
        source.reset("session:next", "next", 0).unwrap(),
        Some(resources),
    )
    .unwrap();
    assert_eq!(restored.voices.len(), 32);
}

fn admit(value: &Value) -> Result<bool, String> {
    let source = ai_game_application::source::audio::Admission::prepare(value)?;
    let program = serde::Deserialize::deserialize(&value["program"])
        .map_err(|e| format!("NATIVE_PLAYER_PROGRAM_INVALID: {e}"))?;
    source.validate(value, &program)
}
