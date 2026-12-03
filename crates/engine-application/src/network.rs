//! Selected session composition. Protocol state lives in Networking; authority in Runtime.
use ai_game_core::network::Definition;
pub use ai_game_networking::Configuration;
use serde_json::Value;
pub(crate) struct Owner {
    pub session: ai_game_networking::Session,
    pub started: std::time::Instant,
}
pub fn admit(value: &Value) -> Result<Option<Definition>, String> {
    let Some(source) = value.get("network") else {
        return Ok(None);
    };
    if !matches!(
        value["version"].as_str(),
        Some("native-player/15" | "native-player/16")
    ) {
        return Err("NETWORK_PLAYER_VERSION".into());
    }
    if source.to_string().len() > 8192 {
        return Err("NETWORK_DEFINITION_LIMIT".into());
    }
    let definition: Definition =
        serde_json::from_value(source.clone()).map_err(|_| "NETWORK_DEFINITION")?;
    definition.validate()?;
    let systems = value
        .pointer("/program/systems")
        .and_then(Value::as_array)
        .ok_or("NETWORK_SYSTEM")?;
    for id in [&definition.authority_system, &definition.client_system] {
        if !systems.iter().any(|s| s["id"].as_str() == Some(id)) {
            return Err("NETWORK_SYSTEM".into());
        }
    }
    let features = value
        .pointer("/capabilities/features")
        .and_then(Value::as_array)
        .ok_or("NETWORK_CAPABILITY_REQUIRED")?;
    if !features.iter().any(|f| {
        f["id"] == "server:network-session" && f["contract"] == 1 && f["fallback"] == "reject"
    }) {
        return Err("NETWORK_CAPABILITY_REQUIRED".into());
    }
    if let Some(catalog) = value.get("scene_catalog").and_then(Value::as_object) {
        for source in catalog.values() {
            if source["native"].get("network") != Some(source_network(value)?) {
                return Err("NETWORK_PROJECT_CONFLICT".into());
            }
            if source["native"].get("scene_catalog").is_some() {
                return Err("NETWORK_NESTED_CATALOG".into());
            }
            admit(&source["native"])?;
        }
    }
    Ok(Some(definition))
}
fn source_network(value: &Value) -> Result<&Value, String> {
    value
        .get("network")
        .ok_or_else(|| "NETWORK_DEFINITION".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    fn source() -> Value {
        json!({"version":"native-player/15","network":{"version":"network-session/1","authority_system":"game:net","client_system":"game:net","fields":[{"id":"state:x","kind":"number","initial":0}],"intents":[{"id":"intent:x","kind":"number","initial":0}]},"program":{"systems":[{"id":"game:net"}]},"capabilities":{"features":[{"id":"server:network-session","contract":1,"fallback":"reject"}]}})
    }
    #[test]
    fn network_admission_rejects_forged_versions_fields_and_missing_selection() {
        let good = source();
        assert!(admit(&good).unwrap().is_some());
        assert!(
            admit(&json!({"version":"native-player/2"}))
                .unwrap()
                .is_none()
        );
        for (path, value) in [
            ("/version", json!("native-player/14")),
            ("/network", Value::Null),
            ("/network/authority_system", json!("game:missing")),
            ("/network/version", json!("network-session/2")),
            ("/network/fields/0/id", json!("bad.namespace:x")),
            ("/network/fields/0/initial", json!("wrong")),
            ("/network/fields", json!([])),
            ("/capabilities/features/0/fallback", json!("disable")),
        ] {
            let mut bad = good.clone();
            *bad.pointer_mut(path).unwrap() = value;
            assert!(admit(&bad).is_err(), "{path}");
        }
        let mut bad = good.clone();
        bad["network"]["fields"][0]["kind"] = json!("text");
        bad["network"]["fields"][0]["initial"] = json!("汉".repeat(50));
        assert!(admit(&bad).is_err());
        let mut bad = good.clone();
        bad["network"]["token"] = json!("forged");
        assert!(admit(&bad).is_err());
        let mut catalog = good.clone();
        catalog["scene_catalog"] = json!({"scene:next":{"native":good}});
        assert!(admit(&catalog).is_ok());
        catalog["scene_catalog"]["scene:next"]["native"]["network"]["fields"][0]["initial"] =
            json!(1);
        assert!(admit(&catalog).is_err());
    }
    #[test]
    fn network_requires_an_available_platform_port() {
        let cpu = crate::capabilities::Installed::new(None).unwrap();
        let definition = ai_game_networking::capability_declaration();
        assert_eq!(definition.requires, &[("platform:network-tcp", 1)]);
        let requirements=crate::capabilities::parse(&json!({"version":"engine-capability-requirements/1","features":[{"id":"server:network-session","contract":1,"fallback":"reject"}]})).unwrap();
        assert!(
            cpu.admit(&requirements, "source")
                .unwrap_err()
                .starts_with("ENGINE_CAPABILITY_UNAVAILABLE")
        );
    }

    #[test]
    fn network_only_envelope_is_independent_of_ui_and_audio_selection() {
        let value = source();
        let program:ai_game_runtime::admission::NativeProgram=serde_json::from_value(json!({"op":"open","input_actions":{},"project_revision":"test","registry":{},"objects":[],"components":[],"modules":[],"systems":[],"seed":1})).unwrap();
        let audio = crate::source::audio::Admission::prepare(&value).unwrap();
        crate::source::ui::admit(&value, &program, &audio).unwrap();
        let mut absent = value.clone();
        absent.as_object_mut().unwrap().remove("network");
        assert_eq!(
            crate::source::ui::admit(&absent, &program, &audio),
            Err("NATIVE_UI_BUNDLE_MISSING".into())
        );
        let mut forged = value;
        forged["network"] = Value::Null;
        assert_eq!(
            crate::source::ui::admit(&forged, &program, &audio),
            Err("NETWORK_DEFINITION".into())
        );
    }
}
