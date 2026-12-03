//! Versioned static-scene lighting binding; no live world or device handles.
use ai_game_core::ComponentData;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;

pub const TYPE: &str = "render:light-probes";
pub const VERSION: &str = "native-light-probes/1";

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Binding {
    pub version: String,
    pub resource: Value,
    pub intensity: f32,
}
impl Binding {
    pub fn parse(value: &Value) -> Result<Self, String> {
        let binding: Self =
            serde_json::from_value(value.clone()).map_err(|_| "LIGHT_PROBE_BINDING_INVALID")?;
        if binding.version != VERSION
            || !binding.intensity.is_finite()
            || !(0.0..=4.0).contains(&binding.intensity)
        {
            return Err("LIGHT_PROBE_BINDING_INVALID".into());
        }
        validate_reference(&binding.resource)?;
        Ok(binding)
    }
    pub fn key(&self) -> String {
        format!(
            "{}:{}",
            self.resource["projectPath"].as_str().unwrap(),
            self.resource["sourceHash"].as_str().unwrap()
        )
    }
}

pub fn validate_reference(resource: &Value) -> Result<(), String> {
    let object = resource.as_object().ok_or("LIGHT_PROBE_RESOURCE_INVALID")?;
    if object.len() != 4
        || resource["kind"] != "light-probes"
        || !resource["id"].as_str().is_some_and(semantic)
    {
        return Err("LIGHT_PROBE_RESOURCE_INVALID".into());
    }
    let path = resource["projectPath"]
        .as_str()
        .ok_or("LIGHT_PROBE_RESOURCE_INVALID")?;
    if path.len() > 1024
        || !path.ends_with(".light-probes.json")
        || path
            .chars()
            .any(|c| c.is_control() || matches!(c, '\\' | ':'))
        || path.split('/').any(|s| matches!(s, "" | "." | ".."))
    {
        return Err("LIGHT_PROBE_RESOURCE_PATH".into());
    }
    crate::static_mesh_gpu::validate_hash(
        resource["sourceHash"]
            .as_str()
            .ok_or("RESOURCE_HASH_INVALID")?,
    )
}

fn semantic(id: &str) -> bool {
    let Some((namespace, local)) = id.split_once(':') else {
        return false;
    };
    id.len() <= 256
        && namespace
            .as_bytes()
            .first()
            .is_some_and(u8::is_ascii_lowercase)
        && namespace
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b"_-".contains(&b))
        && local
            .as_bytes()
            .first()
            .is_some_and(|b| b.is_ascii_lowercase() || b.is_ascii_digit())
        && local
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b"_./-".contains(&b))
}

pub fn descriptor(value: &Value) -> Result<(), String> {
    let expected: Value = serde_json::from_str(include_str!(
        "../../../../schemas/native-light-probes-component.json"
    ))
    .expect("built-in light-probe descriptor");
    if value["fields"] != expected["fields"] {
        return Err("LIGHT_PROBE_REGISTRY_INVALID".into());
    }
    Ok(())
}

pub fn apply<'a>(
    values: impl IntoIterator<Item = (&'a String, &'a ComponentData)>,
    lights: &mut [Value],
    catalog: &BTreeMap<String, Value>,
) -> Result<(), String> {
    let values: Vec<_> = values.into_iter().collect();
    let owners = values
        .iter()
        .filter(|(_, c)| {
            c.component_type.as_deref() == Some(crate::native_directional_lights::TYPE)
        })
        .count();
    let mut found = false;
    for (_, component) in values {
        if component.component_type.as_deref() != Some(TYPE) {
            continue;
        }
        if found || owners != 1 {
            return Err("LIGHT_PROBE_OWNER_INVALID".into());
        }
        found = true;
        let mut value = component.value.clone();
        if value.as_object().is_none_or(|v| v.len() != 3) {
            return Err("LIGHT_PROBE_BINDING_INVALID".into());
        }
        let id = value["resource"]
            .as_str()
            .ok_or("LIGHT_PROBE_RESOURCE_INVALID")?;
        value["resource"] = catalog
            .get(id)
            .ok_or("LIGHT_PROBE_RESOURCE_MISSING")?
            .clone();
        let binding = Binding::parse(&value)?;
        if component.enabled {
            let owner = lights
                .iter_mut()
                .find(|light| light["kind"] == "directional")
                .ok_or("LIGHT_PROBE_OWNER_INVALID")?;
            owner["lightProbes"] = serde_json::to_value(binding).map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

pub fn snapshot(snapshot: Option<&Value>) -> Result<Option<Binding>, String> {
    let Some(snapshot) = snapshot else {
        return Ok(None);
    };
    let mut binding = None;
    for light in snapshot["payload"]["lights"]
        .as_array()
        .into_iter()
        .flatten()
    {
        if let Some(value) = light.get("lightProbes") {
            if binding.is_some() || light["kind"] != "directional" {
                return Err("LIGHT_PROBE_OWNER_INVALID".into());
            }
            let next = Binding::parse(value)?;
            if !snapshot["payload"]["resources"]
                .as_array()
                .is_some_and(|rows| rows.contains(&next.resource))
            {
                return Err("LIGHT_PROBE_RESOURCE_VERSION_MISMATCH".into());
            }
            binding = Some(next);
        }
    }
    Ok(binding)
}

/// One native canonicalization serves baking and live validation. JSON transport
/// may spell the same exact number as 2 or 2.0; both use the same f64 form within
/// the exact integer range. Larger integers retain all their bits. Strings and
/// every source field retain their distinct identity.
pub fn signature(value: &Value) -> String {
    fn canonical(value: &Value) -> Value {
        match value {
            Value::Object(map) => Value::Object(
                map.iter()
                    .map(|(key, value)| (key.clone(), canonical(value)))
                    .collect::<BTreeMap<_, _>>()
                    .into_iter()
                    .collect(),
            ),
            Value::Array(values) => Value::Array(values.iter().map(canonical).collect()),
            Value::Number(number) => {
                const EXACT_INTEGER: u64 = 1_u64 << 53;
                let numeric = if let Some(integer) = number.as_u64() {
                    if integer > EXACT_INTEGER {
                        return value.clone();
                    }
                    Some(integer as f64)
                } else if let Some(integer) = number.as_i64() {
                    if integer < -(EXACT_INTEGER as i64) {
                        return value.clone();
                    }
                    Some(integer as f64)
                } else {
                    number.as_f64()
                };
                numeric
                    .and_then(|v| serde_json::Number::from_f64(if v == 0. { 0. } else { v }))
                    .map(Value::Number)
                    .unwrap_or_else(|| value.clone())
            }
            _ => value.clone(),
        }
    }
    format!(
        "{:x}",
        Sha256::digest(serde_json::to_vec(&canonical(value)).expect("JSON value"))
    )
}

pub fn lighting_signature(snapshot: &Value) -> Result<String, String> {
    let mut lights = snapshot["payload"]["lights"]
        .as_array()
        .cloned()
        .unwrap_or_default();
    for light in &mut lights {
        let object = light
            .as_object_mut()
            .ok_or("LIGHT_PROBE_LIGHTING_INVALID")?;
        object.remove("lightProbes");
        object.remove("reflectionProbes");
        if object.contains_key("sky")
            || object.contains_key("dayNight")
            || object.contains_key("weather")
            || object.contains_key("burst")
        {
            return Err("LIGHT_PROBE_DYNAMIC_LIGHTING_UNSUPPORTED".into());
        }
    }
    lights.sort_by(|a, b| a["id"].as_str().cmp(&b["id"].as_str()));
    Ok(signature(
        &json!({"version":"light-probes-static-lighting/1","lights":lights}),
    ))
}

/// Enforce opt-in before other cold consumers inspect the shared resource list.
/// All source objects, including disabled components, participate in admission.
pub fn admit_source(source: &Value) -> Result<bool, String> {
    let selected = source.pointer("/rendering/lightProbes");
    if selected.is_some_and(|v| v != VERSION)
        || (selected.is_some()
            && !matches!(
                source["version"].as_str(),
                Some("native-player/15" | "native-player/16")
            ))
    {
        return Err("LIGHT_PROBE_SELECTION_INVALID".into());
    }
    let has_resource = source["resources"]
        .as_array()
        .into_iter()
        .flatten()
        .any(|r| r["kind"] == "light-probes");
    let components = source["program"]["components"]
        .as_array()
        .into_iter()
        .flatten()
        .map(|row| &row[1])
        .collect::<Vec<_>>();
    let has_binding = components.iter().any(|c| c["component_type"] == TYPE);
    if selected.is_none() && (has_resource || has_binding) {
        return Err("LIGHT_PROBE_SELECTION_REQUIRED".into());
    }
    if has_binding
        && components.iter().any(|c| {
            matches!(
                c["component_type"].as_str(),
                Some(
                    crate::native_day_night::TYPE
                        | crate::native_day_night::NIGHT
                        | crate::native_weather::TYPE
                )
            )
        })
    {
        return Err("LIGHT_PROBE_DYNAMIC_LIGHTING_UNSUPPORTED".into());
    }
    Ok(selected.is_some())
}

#[cfg(test)]
mod tests {
    use super::*;
    fn reference() -> Value {
        json!({"id":"fixture:probes","kind":"light-probes","projectPath":"lighting/room.light-probes.json","sourceHash":"a".repeat(64)})
    }
    #[test]
    fn binding_requires_exact_resource_identity_and_owner() {
        let binding = json!({"version":VERSION,"resource":reference(),"intensity":1});
        let source = json!({"payload":{"lights":[{"kind":"directional","lightProbes":binding}],"resources":[reference()]}});
        assert!(snapshot(Some(&source)).unwrap().is_some());
        let mut changed = source.clone();
        changed["payload"]["resources"][0]["sourceHash"] = json!("b".repeat(64));
        assert!(snapshot(Some(&changed)).is_err());
        let mut wrong_owner = source.clone();
        wrong_owner["payload"]["lights"][0]["kind"] = json!("point");
        assert!(snapshot(Some(&wrong_owner)).is_err());
        for (field, value) in [
            ("version", json!("/2")),
            ("intensity", json!(5)),
            ("extra", json!(0)),
        ] {
            let mut invalid = binding.clone();
            invalid[field] = value;
            assert!(Binding::parse(&invalid).is_err());
        }
        for path in [
            "../room.light-probes.json",
            "lighting/room.json",
            "D:/room.light-probes.json",
        ] {
            let mut invalid = reference();
            invalid["projectPath"] = json!(path);
            assert!(validate_reference(&invalid).is_err());
        }
    }
    #[test]
    fn source_lighting_signature_excludes_only_binding_and_tick() {
        let plain = json!({"tick":1,"payload":{"lights":[{"id":"light:sun","kind":"directional","intensity":1}]}});
        let mut changed = plain.clone();
        changed["tick"] = json!(2);
        changed["payload"]["lights"][0]["lightProbes"] = json!({"intensity":2});
        assert_eq!(
            lighting_signature(&plain).unwrap(),
            lighting_signature(&changed).unwrap()
        );
        changed["payload"]["lights"][0]["intensity"] = json!(2);
        assert_ne!(
            lighting_signature(&plain).unwrap(),
            lighting_signature(&changed).unwrap()
        );
        changed["payload"]["lights"][0]["weather"] = json!({});
        assert!(lighting_signature(&changed).is_err());
    }
    #[test]
    fn selection_cannot_hide_disabled_or_dynamic_source() {
        let component = json!([{"object":"object:sun","component":"component:probes"},{"enabled":false,"component_type":TYPE,"value":{}}]);
        let mut source = json!({"version":"native-player/15","rendering":{"version":"native-scene-render/1"},"resources":[reference()],"program":{"components":[component]}});
        assert_eq!(
            admit_source(&source),
            Err("LIGHT_PROBE_SELECTION_REQUIRED".into())
        );
        source["rendering"]["lightProbes"] = json!(VERSION);
        assert!(admit_source(&source).unwrap());
        source["program"]["components"].as_array_mut().unwrap().push(json!([{}, {"enabled":false,"component_type":crate::native_day_night::TYPE,"value":{}}]));
        assert_eq!(
            admit_source(&source),
            Err("LIGHT_PROBE_DYNAMIC_LIGHTING_UNSUPPORTED".into())
        );
        source["version"] = json!("native-player/11");
        assert_eq!(
            admit_source(&source),
            Err("LIGHT_PROBE_SELECTION_INVALID".into())
        );
        assert!(crate::native_resources::catalog_admitted(&[reference()], true, true).is_err());
        assert!(
            crate::native_resources::catalog_selected(&[reference()], true, true, true, false)
                .is_ok()
        );
    }
    #[test]
    fn source_signature_normalizes_exact_json_numbers_without_merging_large_integers() {
        let native =
            json!({"nested":{"matrix":[1.0,0.0,-0.0,2.0],"roughness":0.75},"id":"object:room"});
        let transported =
            json!({"id":"object:room","nested":{"roughness":0.75,"matrix":[1,0,0,2]}});
        assert_eq!(signature(&native), signature(&transported));
        for integer in [-9_007_199_254_740_992_i64, -1, 0, 1, 9_007_199_254_740_992] {
            assert_eq!(
                signature(&json!(integer)),
                signature(&json!(integer as f64))
            );
        }
        assert_eq!(signature(&json!(-0.0)), signature(&json!(0_u64)));
        for (a, b) in [
            (
                json!(9_007_199_254_740_992_u64),
                json!(9_007_199_254_740_993_u64),
            ),
            (
                json!(-9_007_199_254_740_992_i64),
                json!(-9_007_199_254_740_993_i64),
            ),
            (json!(u64::MAX), json!(u64::MAX - 1)),
            (json!(i64::MIN), json!(i64::MIN + 1)),
            (json!("2"), json!(2)),
            (json!([1, 2]), json!([2, 1])),
            (json!(1.25), json!(1.2500000000000002)),
        ] {
            assert_ne!(signature(&a), signature(&b));
        }
        let rounded_large = json!(9_007_199_254_740_993_u64 as f64);
        assert_ne!(
            signature(&json!(9_007_199_254_740_993_u64)),
            signature(&rounded_large)
        );

        let native_light = json!({"payload":{"lights":[{"id":"light:sun","kind":"directional","intensity":2.0,"color":[1.0,0.5,0.0,1.0],"shadow":{"center":[-0.0,0.0,0.0],"radius":5.0,"resolution":1024,"bias":0.001}}]}});
        let transported_light = json!({"payload":{"lights":[{"shadow":{"bias":0.001,"resolution":1024,"radius":5,"center":[0,0,0]},"color":[1,0.5,0,1],"intensity":2,"kind":"directional","id":"light:sun"}]}});
        assert_eq!(
            lighting_signature(&native_light),
            lighting_signature(&transported_light)
        );
        let mut changed = transported_light.clone();
        changed["payload"]["lights"][0]["shadow"]["radius"] = json!(6);
        assert_ne!(
            lighting_signature(&native_light),
            lighting_signature(&changed)
        );
        changed = transported_light;
        changed["payload"]["lights"][0]["intensity"] = json!(2.001);
        assert_ne!(
            lighting_signature(&native_light),
            lighting_signature(&changed)
        );
    }
}
