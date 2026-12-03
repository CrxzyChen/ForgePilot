use serde::Deserialize;
use std::sync::Arc;
use ai_game_application::source::*;
use ai_game_runtime::{admission::NativeProgram,persistence::RestorePoint};
use serde_json::{Value,json};
use std::time::Duration;
#[cfg(test)]
#[path = "native_player_preparation_test.rs"]
mod retained_tests;

#[cfg(test)]
#[test]
fn replacement_prepared_source_and_checkpoint_are_detached_send_values() {
    fn detached<T: Send + 'static>() {}
    detached::<PreparedSource>();
    detached::<RestorePoint>();
    fn immutable<T: Send + Sync + 'static>() {}
    immutable::<AdmittedSource>();
}

#[cfg(test)]
mod admission_tests {
    use super::*;
    #[test]
    fn metadata_borrows_components_but_preserves_complete_conflict_checks() {
        let (source, mut scene) = crate::application_execution_tests::tests::fixture();
        scene["objects"][0]["editorMetadata"] = json!({"group":"neutral"});
        let program = NativeProgram::deserialize(&source["program"]).unwrap();
        let before = scene.clone();
        let metadata = scene_metadata(&program, &scene).unwrap();
        for object in scene["objects"].as_array().unwrap() {
            let mut expected = object.clone();
            expected.as_object_mut().unwrap().remove("components");
            assert_eq!(metadata[object["id"].as_str().unwrap()], expected);
        }
        assert_eq!(scene, before);
        for mutation in ["value", "type", "enabled", "duplicate", "missing"] {
            let mut bad = scene.clone();
            let rows = bad["objects"][0]["components"].as_array_mut().unwrap();
            match mutation {
                "value" => rows[0]["data"] = Value::Null,
                "type" => rows[0]["type"] = json!("fixture:other"),
                "enabled" => rows[0]["enabled"] = json!(!rows[0]["enabled"].as_bool().unwrap()),
                "duplicate" => rows.push(rows[0].clone()),
                _ => {
                    rows.remove(0);
                }
            }
            let error = scene_metadata(&program, &bad).unwrap_err();
            assert!(
                error == "NATIVE_PLAYER_SCENE_PROGRAM_CONFLICT"
                    || error == "NATIVE_PLAYER_SCENE_INVALID: duplicate component",
                "{mutation}: {error}"
            );
        }
    }
    #[test]
    fn shared_typed_audio_admission_preserves_source_for_full_runtime_open() {
        let (source, scene) = crate::audio::admission_tests::tests::fixture();
        let before = source.clone();
        let prepared = prepare_open(&source, &scene).unwrap();
        let program = prepared.program.expect("cold prepared program");
        program.validate_audio_admission().unwrap();
        program.open(Duration::from_secs(1)).unwrap();
        assert_eq!(source, before);
        let mut unknown = source.clone();
        unknown["unexpected"] = json!(true);
        assert!(
            prepare_open(&unknown, &scene)
                .err()
                .unwrap()
                .starts_with("NATIVE_PLAYER_PROGRAM_INVALID")
        );
        let mut bad = source.clone();
        bad["program"]["components"][0][1]["enabled"] = json!(false);
        assert!(
            prepare_open(&bad, &scene)
                .err()
                .unwrap()
                .contains("SDK_AUDIO_STATE_INVALID")
        );
    }
}
