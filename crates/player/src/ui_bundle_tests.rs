#[cfg(test)]
mod tests {
    use ai_game_presentation::ui::bundle::*;
use ai_game_runtime::native_input_schema::{InputDeclarations,InputType};
use serde_json::Value;
use sha2::{Digest,Sha256};
    use serde_json::json;
    fn fixture() -> (Value, InputDeclarations) {
        let text = include_str!("../../../tests/fixtures/r10-ui-source/menu.ui.json");
        (
            json!({"version":"native-ui-bundle/1","entry":"ui:menu","documents":[{"id":"ui:menu","text":text,"sha256":format!("{:x}",Sha256::digest(text.as_bytes())),"bindings":[{"node":"menu:start","action":"input:start"}]}]}),
            [("input:start".into(), InputType::Number)].into(),
        )
    }
    #[test]
    fn validates_content_identity_controls_actions_and_limits() {
        let (value, actions) = fixture();
        validate(&value, &actions).unwrap();
        for (pointer, replacement) in [
            ("/entry", json!("ui:missing")),
            ("/version", json!("native-ui-bundle/999")),
            ("/documents/0/sha256", json!("0".repeat(64))),
            ("/documents/0/bindings/0/node", json!("menu:title")),
            ("/documents/0/bindings/0/action", json!("input:missing")),
            ("/documents/0/text", json!(" ".repeat(4 * 1024 * 1024 + 1))),
        ] {
            let mut bad = value.clone();
            *bad.pointer_mut(pointer).unwrap() = replacement;
            assert!(validate(&bad, &actions).is_err(), "{pointer}");
        }
        let mut bad = value.clone();
        bad["documents"] = json!(vec![value["documents"][0].clone(); 65]);
        assert!(validate(&bad, &actions).is_err());
        let mut bad = value.clone();
        bad["documents"] = json!([value["documents"][0], value["documents"][0]]);
        assert!(validate(&bad, &actions).is_err());
        let mut bad = value.clone();
        bad["documents"][0]["bindings"] = json!([
            value["documents"][0]["bindings"][0],
            value["documents"][0]["bindings"][0]
        ]);
        assert!(validate(&bad, &actions).is_err());
        let mut bad = value.clone();
        bad["documents"][0]["extra"] = json!(true);
        assert!(validate(&bad, &actions).is_err());
        assert!(validate(&value, &[("input:start".into(), InputType::Boolean)].into()).is_err());
    }
    #[test]
    fn dynamic_text_ui_accepts_current_pbr_registry_with_exact_state_bindings() {
        let (native, _) = crate::ui_projection_tests::fixture();
        let mut registry = native["program"]["registry"].clone();
        for version in ["native-registry/3", "native-registry/4"] {
            registry["schemaVersion"] = json!(version);
            validate_source(&native["ui"], &InputDeclarations::new(), Some(&registry)).unwrap();
        }
        registry["uiBindings"][0]["bindings"][0]["maxTextBytes"] = json!(65536);
        assert_eq!(
            validate_source(&native["ui"], &InputDeclarations::new(), Some(&registry)).unwrap_err(),
            "NATIVE_UI_STATE_REGISTRY"
        );
    }
    #[test]
    fn dynamic_text_ui_keeps_version_hash_and_static_mixing_rejections() {
        let (native, _) = crate::ui_projection_tests::fixture();
        let mut registry = native["program"]["registry"].clone();
        for version in ["native-registry/2", "native-registry/5"] {
            registry["schemaVersion"] = json!(version);
            assert_eq!(
                validate_source(&native["ui"], &InputDeclarations::new(), Some(&registry))
                    .unwrap_err(),
                "NATIVE_UI_STATE_REGISTRY"
            );
        }
        registry["schemaVersion"] = json!("native-registry/4");
        let mut damaged = native["ui"].clone();
        damaged["documents"][0]["sha256"] = json!("0".repeat(64));
        assert_eq!(
            validate_source(&damaged, &InputDeclarations::new(), Some(&registry)).unwrap_err(),
            "NATIVE_UI_BUNDLE_HASH"
        );
        let (static_ui, actions) = fixture();
        assert_eq!(
            validate_source(&static_ui, &actions, Some(&registry)).unwrap_err(),
            "NATIVE_UI_STATE_REGISTRY"
        );
    }
    #[test]
    #[ignore = "requires ordinary exported project; set AIGAME_UI_BUNDLE_PROJECT"]
    fn ordinary_export_opens_without_source_checkout() {
        let path = std::env::var_os("AIGAME_UI_BUNDLE_PROJECT").expect("required export path");
        let exported: Value = serde_json::from_slice(&std::fs::read(path).unwrap()).unwrap();
        let native = &exported["runtime"]["native"];
        let mut player =
            crate::ExecutionOwner::open(native, &exported["scene"]).unwrap();
        player.step(&[]).unwrap();
        if let Ok(expected) = std::env::var("AIGAME_UI_EXPECTED_TEXT") {
            let presentation = player.ui.presentation(&player.input_declarations());
            assert_eq!(presentation["state"][0][1]["text"], expected);
            let ui = crate::ui_legacy::Ui::open(&presentation)
                .unwrap()
                .unwrap();
            assert_eq!(ui.report()["state"][0]["text"], expected);
        }
        for version in ["native-player/2", "native-player/3", "native-player/5"] {
            let mut bad = native.clone();
            bad["version"] = json!(version);
            assert!(crate::ExecutionOwner::open(&bad, &exported["scene"]).is_err());
        }
        let mut bad = native.clone();
        bad["ui"]["documents"][0]["sha256"] = json!("0".repeat(64));
        assert!(crate::ExecutionOwner::open(&bad, &exported["scene"]).is_err());
        if native.get("scene_catalog").is_some() {
            let mut bad = native.clone();
            bad["scene_catalog"]["scene:next"]["native"]["ui"]["documents"][0]["sha256"] =
                json!("0".repeat(64));
            assert!(crate::ExecutionOwner::open(&bad, &exported["scene"]).is_err());
        }
    }
}
