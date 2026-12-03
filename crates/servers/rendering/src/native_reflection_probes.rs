//! Versioned static-scene lighting binding; no live world or device handles.
use ai_game_core::ComponentData;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::BTreeMap;

pub const TYPE: &str = "render:reflection-probes";
pub const VERSION: &str = "native-reflection-probes/1";

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Binding {
    pub version: String,
    pub resource: Value,
    pub intensity: f32,
}
impl Binding {
    pub fn parse(value: &Value) -> Result<Self, String> {
        let binding: Self = serde_json::from_value(value.clone())
            .map_err(|_| "REFLECTION_PROBE_BINDING_INVALID")?;
        if binding.version != VERSION
            || !binding.intensity.is_finite()
            || !(0.0..=4.0).contains(&binding.intensity)
        {
            return Err("REFLECTION_PROBE_BINDING_INVALID".into());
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
    let object = resource
        .as_object()
        .ok_or("REFLECTION_PROBE_RESOURCE_INVALID")?;
    if object.len() != 4
        || resource["kind"] != "reflection-probes"
        || !resource["id"].as_str().is_some_and(semantic)
    {
        return Err("REFLECTION_PROBE_RESOURCE_INVALID".into());
    }
    let path = resource["projectPath"]
        .as_str()
        .ok_or("REFLECTION_PROBE_RESOURCE_INVALID")?;
    if path.len() > 1024
        || !path.ends_with(".reflection-probes.json")
        || path
            .chars()
            .any(|c| c.is_control() || matches!(c, '\\' | ':'))
        || path.split('/').any(|s| matches!(s, "" | "." | ".."))
    {
        return Err("REFLECTION_PROBE_RESOURCE_PATH".into());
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
        "../../../../schemas/native-reflection-probes-component.json"
    ))
    .expect("reflection descriptor");
    let mut actual = value["fields"].clone();
    let fields = actual
        .as_array_mut()
        .ok_or("REFLECTION_PROBE_REGISTRY_INVALID")?;
    let resource = fields
        .iter_mut()
        .find(|f| f["name"] == "resource")
        .ok_or("REFLECTION_PROBE_REGISTRY_INVALID")?;
    let constraints = resource
        .get("constraints")
        .and_then(Value::as_object)
        .ok_or("REFLECTION_PROBE_REGISTRY_INVALID")?;
    if constraints.len() != 1 {
        return Err("REFLECTION_PROBE_REGISTRY_INVALID".into());
    }
    let ids = constraints
        .get("resourceCatalog")
        .and_then(Value::as_array)
        .ok_or("REFLECTION_PROBE_REGISTRY_INVALID")?;
    let mut unique = std::collections::BTreeSet::new();
    if ids.len() > 64
        || ids
            .iter()
            .any(|id| !id.as_str().is_some_and(|s| semantic(s) && unique.insert(s)))
    {
        return Err("REFLECTION_PROBE_REGISTRY_INVALID".into());
    }
    resource.as_object_mut().unwrap().remove("constraints");
    if actual != expected["fields"] {
        return Err("REFLECTION_PROBE_REGISTRY_INVALID".into());
    }
    Ok(())
}

/// Validate disabled declarations too, before object visibility can early-return.
pub fn validate_values(
    values: &BTreeMap<String, ComponentData>,
    catalog: &BTreeMap<String, Value>,
) -> Result<(), String> {
    let mut detached = vec![json!({"kind":"directional"})];
    apply(values.iter(), &mut detached, catalog)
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
            return Err("REFLECTION_PROBE_OWNER_INVALID".into());
        }
        found = true;
        let mut value = component.value.clone();
        if value.as_object().is_none_or(|v| v.len() != 3) {
            return Err("REFLECTION_PROBE_BINDING_INVALID".into());
        }
        let id = value["resource"]
            .as_str()
            .ok_or("REFLECTION_PROBE_RESOURCE_INVALID")?;
        value["resource"] = catalog
            .get(id)
            .ok_or("REFLECTION_PROBE_RESOURCE_MISSING")?
            .clone();
        let binding = Binding::parse(&value)?;
        if component.enabled {
            let owner = lights
                .iter_mut()
                .find(|light| light["kind"] == "directional")
                .ok_or("REFLECTION_PROBE_OWNER_INVALID")?;
            owner["reflectionProbes"] = serde_json::to_value(binding).map_err(|e| e.to_string())?;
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
        if let Some(value) = light.get("reflectionProbes") {
            if binding.is_some() || light["kind"] != "directional" {
                return Err("REFLECTION_PROBE_OWNER_INVALID".into());
            }
            let next = Binding::parse(value)?;
            if !snapshot["payload"]["resources"]
                .as_array()
                .is_some_and(|rows| rows.contains(&next.resource))
            {
                return Err("REFLECTION_PROBE_RESOURCE_VERSION_MISMATCH".into());
            }
            binding = Some(next);
        }
    }
    Ok(binding)
}

pub use crate::native_light_probes::signature;

pub fn lighting_signature(snapshot: &Value) -> Result<String, String> {
    let mut lights = snapshot["payload"]["lights"]
        .as_array()
        .cloned()
        .unwrap_or_default();
    for light in &mut lights {
        let object = light
            .as_object_mut()
            .ok_or("REFLECTION_PROBE_LIGHTING_INVALID")?;
        object.remove("reflectionProbes");
        if object.contains_key("sky")
            || object.contains_key("dayNight")
            || object.contains_key("weather")
            || object.contains_key("burst")
        {
            return Err("REFLECTION_PROBE_DYNAMIC_LIGHTING_UNSUPPORTED".into());
        }
    }
    lights.sort_by(|a, b| a["id"].as_str().cmp(&b["id"].as_str()));
    let clear = crate::visual::snapshot::snapshot_3d_clear(snapshot);
    Ok(signature(
        &json!({"version":"reflection-probes-static-lighting/1","lights":lights,
            "backgroundLinearRgba":[clear.r, clear.g, clear.b, clear.a]}),
    ))
}

/// Enforce opt-in before other cold consumers inspect the shared resource list.
/// All source objects, including disabled components, participate in admission.
pub fn admit_source(source: &Value) -> Result<bool, String> {
    let selected = source.pointer("/rendering/localReflections");
    if selected.is_some_and(|v| v != VERSION)
        || (selected.is_some()
            && !matches!(
                source["version"].as_str(),
                Some("native-player/15" | "native-player/16")
            ))
    {
        return Err("REFLECTION_PROBE_SELECTION_INVALID".into());
    }
    let resources = source["resources"]
        .as_array()
        .map(Vec::as_slice)
        .unwrap_or(&[]);
    let rows = source["program"]["components"]
        .as_array()
        .map(Vec::as_slice)
        .unwrap_or(&[]);
    let descriptors = source["program"]["registry"]["components"]
        .as_array()
        .map(Vec::as_slice)
        .unwrap_or(&[]);
    let has_binding = rows.iter().any(|r| r[1]["component_type"] == TYPE);
    let declarations = descriptors
        .iter()
        .filter(|d| d["type"] == TYPE)
        .collect::<Vec<_>>();
    let mut catalog = BTreeMap::new();
    for r in resources
        .iter()
        .filter(|r| r["kind"] == "reflection-probes")
    {
        validate_reference(r)?;
        if catalog
            .insert(r["id"].as_str().unwrap().to_owned(), r.clone())
            .is_some()
        {
            return Err("REFLECTION_PROBE_RESOURCE_INVALID".into());
        }
    }
    if selected.is_none() && (has_binding || !catalog.is_empty() || !declarations.is_empty()) {
        return Err("REFLECTION_PROBE_SELECTION_REQUIRED".into());
    }
    if declarations.len() > 1 || (has_binding && declarations.len() != 1) || catalog.len() > 64 {
        return Err("REFLECTION_PROBE_REGISTRY_INVALID".into());
    }
    let expected = json!(catalog.keys().collect::<Vec<_>>());
    for d in declarations {
        descriptor(d)?;
        let field = d["fields"]
            .as_array()
            .unwrap()
            .iter()
            .find(|f| f["name"] == "resource")
            .unwrap();
        if field["constraints"]["resourceCatalog"] != expected {
            return Err("REFLECTION_PROBE_REGISTRY_INVALID".into());
        }
    }
    if has_binding
        && rows.iter().any(|r| {
            matches!(
                r[1]["component_type"].as_str(),
                Some(
                    crate::native_day_night::TYPE
                        | crate::native_day_night::NIGHT
                        | crate::native_weather::TYPE
                )
            )
        })
    {
        return Err("REFLECTION_PROBE_DYNAMIC_LIGHTING_UNSUPPORTED".into());
    }
    let mut found = false;
    for row in rows.iter().filter(|r| r[1]["component_type"] == TYPE) {
        if found
            || rows
                .iter()
                .filter(|r| {
                    r[0]["object"] == row[0]["object"]
                        && r[1]["component_type"] == crate::native_directional_lights::TYPE
                })
                .count()
                != 1
        {
            return Err("REFLECTION_PROBE_OWNER_INVALID".into());
        }
        found = true;
        let mut value = row[1]["value"].clone();
        let id = value["resource"]
            .as_str()
            .ok_or("REFLECTION_PROBE_RESOURCE_INVALID")?;
        let resource = catalog
            .get(id)
            .ok_or("REFLECTION_PROBE_RESOURCE_MISSING")?
            .clone();
        if !value.is_object() {
            return Err("REFLECTION_PROBE_BINDING_INVALID".into());
        }
        value["resource"] = resource;
        Binding::parse(&value)?;
    }
    Ok(selected.is_some())
}

pub fn static_contributor(row: &Value) -> Result<(), String> {
    if row["primitive"] != "mesh3d"
        || row["visible"] == false
        || row["enabled"] == false
        || [
            "animation",
            "morph",
            "constraints",
            "terrain",
            "burst",
            "spriteSurface",
            "water",
            "waterInteraction",
            "meshVariants",
            "lod",
            "animationLod",
            "boneLod",
            "rootMotion",
        ]
        .iter()
        .any(|k| row.get(*k).is_some())
    {
        return Err("REFLECTION_PROBE_CONTRIBUTOR_UNSUPPORTED".into());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    fn reference() -> Value {
        json!({"id":"fixture:reflection","kind":"reflection-probes","projectPath":"lighting/room.reflection-probes.json","sourceHash":"a".repeat(64)})
    }
    #[test]
    fn selected_catalog_and_disabled_binding_keep_exact_source_admission() {
        let mut descriptor: Value = serde_json::from_str(include_str!(
            "../../../../schemas/native-reflection-probes-component.json"
        ))
        .unwrap();
        descriptor["fields"][1]["constraints"] = json!({"resourceCatalog":["fixture:reflection"]});
        let mut source = json!({"version":"native-player/15","rendering":{"version":"native-scene-render/1","localReflections":VERSION},"resources":[reference()],"program":{"registry":{"components":[descriptor]},"components":[
            [{"object":"object:sun","component":"component:sun"},{"enabled":false,"component_type":crate::native_directional_lights::TYPE,"value":{}}],
            [{"object":"object:sun","component":"component:reflection"},{"enabled":false,"component_type":TYPE,"value":{"version":VERSION,"resource":"fixture:reflection","intensity":1}}]
        ]}});
        assert!(admit_source(&source).unwrap());
        let original = source.clone();
        source["rendering"]
            .as_object_mut()
            .unwrap()
            .remove("localReflections");
        assert_eq!(
            admit_source(&source).unwrap_err(),
            "REFLECTION_PROBE_SELECTION_REQUIRED"
        );
        source = original.clone();
        source["program"]["components"][1][1]["value"]["intensity"] = json!(5);
        assert_eq!(
            admit_source(&source).unwrap_err(),
            "REFLECTION_PROBE_BINDING_INVALID"
        );
        source = original.clone();
        source["program"]["registry"]["components"][0]["fields"][1]["constraints"] =
            json!({"resourceCatalog":[]});
        assert_eq!(
            admit_source(&source).unwrap_err(),
            "REFLECTION_PROBE_REGISTRY_INVALID"
        );
        source = original.clone();
        source["program"]["registry"]["components"][0]["fields"][1]["constraints"] =
            json!({"wrong":[]});
        assert_eq!(
            admit_source(&source).unwrap_err(),
            "REFLECTION_PROBE_REGISTRY_INVALID"
        );
        source = original.clone();
        source["program"]["components"][1][0]["object"] = json!("object:wrong");
        assert_eq!(
            admit_source(&source).unwrap_err(),
            "REFLECTION_PROBE_OWNER_INVALID"
        );
        source = original;
        source["resources"][0]["derivedHash"] = json!("b".repeat(64));
        assert_eq!(
            admit_source(&source).unwrap_err(),
            "REFLECTION_PROBE_RESOURCE_INVALID"
        );
    }
    #[test]
    fn reflection_signature_keeps_indirect_light_dependency_without_circular_binding() {
        let mut snapshot = json!({"payload":{"lights":[{"kind":"directional","id":"light:sun","intensity":1,"lightProbes":{"version":crate::native_light_probes::VERSION,"resource":{"id":"lighting:gi","kind":"light-probes","projectPath":"gi.light-probes.json","sourceHash":"b".repeat(64)},"intensity":1}}]}});
        let diffuse = crate::native_light_probes::lighting_signature(&snapshot).unwrap();
        let reflection = lighting_signature(&snapshot).unwrap();
        snapshot["payload"]["lights"][0]["reflectionProbes"] =
            json!({"version":VERSION,"resource":reference(),"intensity":2});
        assert_eq!(
            crate::native_light_probes::lighting_signature(&snapshot).unwrap(),
            diffuse
        );
        assert_eq!(lighting_signature(&snapshot).unwrap(), reflection);
        snapshot["payload"]["lights"][0]["lightProbes"]["intensity"] = json!(2);
        assert_eq!(
            crate::native_light_probes::lighting_signature(&snapshot).unwrap(),
            diffuse
        );
        assert_ne!(lighting_signature(&snapshot).unwrap(), reflection);
        snapshot["payload"]["lights"][0]["weather"] = json!({});
        assert_eq!(
            lighting_signature(&snapshot).unwrap_err(),
            "REFLECTION_PROBE_DYNAMIC_LIGHTING_UNSUPPORTED"
        );
    }
    #[test]
    fn reflection_signature_binds_effective_background_but_not_display_exposure() {
        let mut source = json!({"payload":{"lights":[],"cameras":[
            {"id":"camera:secondary","space":"3d","primary":false,"clearColor":[0.8,0.1,0.1,1.]},
            {"id":"camera:main","space":"3d","primary":true,"clearColor":[0.1,0.2,0.3,1.]}
        ]}});
        let first = lighting_signature(&source).unwrap();
        source["payload"]["cameras"][0]["clearColor"] = json!([0.2, 0.8, 0.1, 1.]);
        assert_eq!(lighting_signature(&source).unwrap(), first);
        source["payload"]["cameras"][1]["clearColor"] = json!([0.3, 0.2, 0.1, 1.]);
        let changed = lighting_signature(&source).unwrap();
        assert_ne!(changed, first);
        source["payload"]["cameras"][1]["imaging"] =
            json!({"version":"native-camera-imaging/1","exposureEV":2.,"toneMapping":"reinhard"});
        assert_eq!(lighting_signature(&source).unwrap(), changed);
        source["payload"]["cameras"][1]["imaging"] = json!({"version":"native-camera-imaging/2","toneMapping":"linear","autoExposure":{
            "version":"native-camera-exposure/1","minEV":-4.,"maxEV":4.,"compensationEV":1.,"keyValue":0.18,
            "brightenHalfLifeSeconds":0.8,"darkenHalfLifeSeconds":0.3,"lowPercentile":0.02,"highPercentile":0.98
        },"zones":[]});
        assert_eq!(lighting_signature(&source).unwrap(), changed);
        source["payload"]["cameras"] = json!([]);
        let implicit = lighting_signature(&source).unwrap();
        source["payload"]["cameras"] = json!([{"id":"camera:default","space":"3d","primary":true,"clearColor":[0.03,0.05,0.075,1.]}]);
        assert_eq!(lighting_signature(&source).unwrap(), implicit);
    }
}
