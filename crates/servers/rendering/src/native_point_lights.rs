//! Selected source-component adapter. Only detached committed runtime DTOs.
use ai_game_core::{Affine3D, ComponentData};
use serde::Deserialize;
use serde_json::{Value, json};
use std::collections::BTreeSet;

pub const TYPE: &str = "render:point-light";
#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Selection {
    version: String,
    #[serde(default)]
    light_probes: Option<String>,
    #[serde(default)]
    local_reflections: Option<String>,
    #[serde(default)]
    camera_exposure: Option<String>,
}
pub fn present_selection<'de, D: serde::Deserializer<'de>>(
    deserializer: D,
) -> Result<Option<Selection>, D::Error> {
    Selection::deserialize(deserializer).map(Some)
}
pub fn validate_selection(
    selection: Option<&Selection>,
    bundle: &str,
    registry: &Value,
) -> Result<bool, String> {
    let selected = matches!(
        bundle,
        "native-player/11" | "native-player/13" | "native-player/15"
    );
    if selected != selection.is_some()
        || selection.is_some_and(|s| s.version != "native-scene-render/1")
    {
        return Err("NATIVE_RENDER_SELECTION_INVALID".into());
    }
    if !selected {
        return Ok(false);
    }
    let probes = selection.and_then(|s| s.light_probes.as_deref());
    if probes.is_some_and(|v| v != crate::native_light_probes::VERSION)
        || (probes.is_some() && bundle != "native-player/15")
    {
        return Err("LIGHT_PROBE_SELECTION_INVALID".into());
    }
    for (name, value, version) in [
        (
            "REFLECTION_PROBE",
            selection.and_then(|s| s.local_reflections.as_deref()),
            "native-reflection-probes/1",
        ),
        (
            "CAMERA_EXPOSURE",
            selection.and_then(|s| s.camera_exposure.as_deref()),
            "native-camera-exposure/1",
        ),
    ] {
        if value.is_some_and(|v| v != version) || (value.is_some() && bundle != "native-player/15")
        {
            return Err(format!("{name}_SELECTION_INVALID"));
        }
    }
    if registry["schemaVersion"] != "native-registry/4" {
        return Err("NATIVE_RENDER_REGISTRY_INVALID".into());
    }
    let descriptors = registry["components"]
        .as_array()
        .ok_or("NATIVE_RENDER_REGISTRY_INVALID")?;
    for d in descriptors {
        if d["type"] == crate::native_reflection_probes::TYPE {
            if selection
                .and_then(|s| s.local_reflections.as_ref())
                .is_none()
            {
                return Err("REFLECTION_PROBE_SELECTION_REQUIRED".into());
            }
            crate::native_reflection_probes::descriptor(d)?;
        }
        if matches!(
            d["type"].as_str(),
            Some("render:camera-exposure" | "render:exposure-zone")
        ) {
            if selection.and_then(|s| s.camera_exposure.as_ref()).is_none() {
                return Err("CAMERA_EXPOSURE_SELECTION_REQUIRED".into());
            }
            crate::native_camera_exposure::descriptor(d)?;
        }

        if d["type"] == crate::native_light_probes::TYPE {
            if probes.is_none() {
                return Err("LIGHT_PROBE_SELECTION_REQUIRED".into());
            }
            crate::native_light_probes::descriptor(d)?;
        }
        if d["type"] == crate::native_weather::TYPE {
            if bundle != "native-player/15" {
                return Err("NATIVE_WEATHER_PLAYER_VERSION_REQUIRED".into());
            }
            crate::native_weather::descriptor(d)?;
        }
        if matches!(
            d["type"].as_str(),
            Some(crate::native_day_night::TYPE | crate::native_day_night::NIGHT)
        ) {
            if bundle != "native-player/15" {
                return Err("NATIVE_DAY_NIGHT_PLAYER_VERSION_REQUIRED".into());
            }
            crate::native_day_night::descriptor(d)?;
        }
        if d["type"] == ai_game_core::terrain::TYPE {
            if bundle != "native-player/15" {
                return Err("TERRAIN_PLAYER_VERSION_REQUIRED".into());
            }
            crate::visual::terrain::descriptor(d)?;
        }
        if matches!(
            d["type"].as_str(),
            Some(crate::visual::mesh_variants::TYPE | crate::visual::water_interaction::TYPE)
        ) {
            if bundle != "native-player/15" {
                return Err("NATIVE_SCENE_INTERACTION_PLAYER_VERSION_REQUIRED".into());
            }
            if d["type"] == crate::visual::mesh_variants::TYPE {
                crate::visual::mesh_variants::descriptor(d)?;
            } else {
                crate::visual::water_interaction::descriptor(d)?;
            }
        }
    }
    for d in descriptors
        .iter()
        .filter(|d| d["type"] == crate::visual::particle_medium::TYPE)
    {
        if bundle != "native-player/15" {
            return Err("NATIVE_PARTICLE_MEDIUM_PLAYER_VERSION_REQUIRED".into());
        }
        crate::visual::particle_medium::validate_descriptor(d)?;
    }
    for d in descriptors
        .iter()
        .filter(|d| d["type"] == crate::native_environment::TYPE)
    {
        if bundle != "native-player/15" {
            return Err("NATIVE_ENVIRONMENT_PLAYER_VERSION_REQUIRED".into());
        }
        crate::native_environment::validate_descriptor(d)?;
    }
    for descriptor in descriptors
        .iter()
        .filter(|d| d["type"] == crate::native_shapes_selected::TYPE)
    {
        crate::native_shapes_selected::validate_descriptor(descriptor)?;
    }
    for descriptor in descriptors
        .iter()
        .filter(|d| d["type"] == "render:camera3d")
    {
        crate::native_camera3d_selected::validate_descriptor(descriptor)?;
    }
    for d in descriptors
        .iter()
        .filter(|d| d["type"] == crate::native_environment_visibility::TYPE)
    {
        crate::native_environment_visibility::validate_descriptor(d)?;
    }
    for d in descriptors
        .iter()
        .filter(|d| d["type"] == crate::native_spatial_lighting::TYPE)
    {
        crate::native_spatial_lighting::validate_descriptor(d)?;
    }
    for descriptor in descriptors
        .iter()
        .filter(|d| d["type"] == crate::native_camera_imaging::TYPE)
    {
        crate::native_camera_imaging::validate_descriptor(descriptor)?;
    }
    for descriptor in descriptors
        .iter()
        .filter(|d| d["type"] == crate::native_directional_lights::TYPE)
    {
        crate::native_directional_lights::validate_descriptor(descriptor)?;
    }
    for descriptor in descriptors
        .iter()
        .filter(|d| d["type"] == crate::visual::burst::TYPE)
    {
        crate::visual::burst::validate_descriptor(descriptor)?;
    }
    for descriptor in descriptors.iter().filter(|d| d["type"] == TYPE) {
        let fields = descriptor["fields"]
            .as_array()
            .ok_or("NATIVE_RENDER_REGISTRY_INVALID")?;
        let expected = [
            json!({"name":"color","type":"color","default":"#ffffff","constraints":{"opaqueColor":true}}),
            json!({"name":"intensity","type":"number","default":1,"constraints":{"minimum":0,"maximum":16,"gpuFinite":true}}),
            json!({"name":"radius","type":"number","default":10,"constraints":{"maximum":100,"positiveNormal":true}}),
        ];
        if fields.len() != expected.len()
            || expected.iter().any(|e| {
                fields
                    .iter()
                    .filter(|f| f["name"] == e["name"] && *f == e)
                    .count()
                    != 1
            })
        {
            return Err("NATIVE_RENDER_REGISTRY_INVALID: selected point schema".into());
        }
    }
    Ok(true)
}
pub fn convert<'a>(
    id: &str,
    metadata: &Value,
    values: impl IntoIterator<Item = (&'a String, &'a ComponentData)>,
    matrix: Option<&Affine3D>,
) -> Result<Vec<Value>, String> {
    let mut selected = None;
    for (key, data) in values {
        if data.component_type.as_deref() == Some(TYPE) && data.enabled {
            if selected.replace((key, &data.value)).is_some() {
                return Err("NATIVE_RENDER_LIGHT_UNSUPPORTED: duplicate point".into());
            }
        }
    }
    let Some((key, value)) = selected else {
        return Ok(vec![]);
    };
    if metadata["enabled"] == false || metadata["visible"] == false {
        return Ok(vec![]);
    }
    let object = value
        .as_object()
        .ok_or("NATIVE_RENDER_POLICY_INVALID: point data")?;
    if object.len() != 3
        || object
            .keys()
            .any(|k| !["color", "intensity", "radius"].contains(&k.as_str()))
    {
        return Err("NATIVE_RENDER_POLICY_INVALID: point fields".into());
    }
    let text = value["color"]
        .as_str()
        .ok_or("NATIVE_RENDER_POLICY_INVALID: point color")?;
    if !matches!(text.len(), 7 | 9)
        || !text.starts_with('#')
        || !text.as_bytes()[1..].iter().all(u8::is_ascii_hexdigit)
        || text.len() == 9
            && !text.as_bytes()[7..]
                .iter()
                .all(|b| *b == b'f' || *b == b'F')
    {
        return Err("NATIVE_RENDER_POLICY_INVALID: opaque point color".into());
    }
    let radius = value["radius"]
        .as_f64()
        .ok_or("NATIVE_RENDER_POLICY_INVALID: radius")?;
    let intensity = value["intensity"]
        .as_f64()
        .ok_or("NATIVE_RENDER_POLICY_INVALID: intensity")?;
    let world = matrix.ok_or("NATIVE_RENDER_POLICY_INVALID: point transform")?;
    if world
        .iter()
        .any(|v| !v.is_finite() || !(*v as f32).is_finite())
        || !radius.is_finite()
        || radius <= 0.
        || radius > 100.
        || !(radius as f32).is_normal()
        || !intensity.is_finite()
        || !(0. ..=16.).contains(&intensity)
    {
        return Err("NATIVE_RENDER_POLICY_INVALID: point GPU values".into());
    }
    if !ai_game_core::canonical_semantic_id(id) || !ai_game_core::canonical_semantic_id(key) {
        return Err("NATIVE_RENDER_POLICY_INVALID: semantic point identity".into());
    }
    Ok(vec![
        json!({"id":super::visual::render_id(id,key),"objectId":id,"kind":"point","position":[world[9],world[10],world[11]],
        "radius":radius,"color":super::visual::color(Some(&value["color"]),[1.;4]),"intensity":intensity,"ambientIntensity":0}),
    ])
}
pub fn validate_catalog<'a>(rows: impl IntoIterator<Item = &'a Value>) -> Result<(), String> {
    let mut count = 0;
    let mut ids = BTreeSet::new();
    for row in rows {
        count += 1;
        if row["kind"] != "point" || !row["id"].as_str().is_some_and(|id| ids.insert(id)) {
            return Err("NATIVE_RENDER_POLICY_INVALID: point catalog".into());
        }
        if count > 4 {
            return Err("NATIVE_RENDER_LIGHT_BUDGET: at most4 points".into());
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn selected_point_component_affine_color_and_gpu_ranges_are_checked() {
        let identity = [1., 0., 0., 0., 1., 0., 0., 0., 1., 7., 2., 3.];
        let key = "instance:point".to_owned();
        let data = ComponentData {
            enabled: true,
            component_type: Some(TYPE.into()),
            value: json!({"color":"#1a2b3cFF","radius":20,"intensity":4}),
        };
        let values = convert(
            "fixture:point",
            &json!({"visible":true}),
            [(&key, &data)],
            Some(&identity),
        )
        .unwrap();
        assert_eq!(values[0]["position"], json!([7., 2., 3.]));
        assert_eq!(values[0]["ambientIntensity"], 0);
        assert_eq!(
            values[0]["color"],
            json!([0.101960784314, 0.16862745098, 0.235294117647, 1.])
        );
        for value in [
            json!({"color":"#ffffff80","radius":20,"intensity":4}),
            json!({"color":"#ffffff","radius":1e-40,"intensity":4}),
            json!({"color":"#ffffff","radius":20,"intensity":17}),
            json!({"color":"#ffffff","radius":20,"intensity":4,"gpuHandle":1}),
        ] {
            let bad = ComponentData {
                value,
                ..data.clone()
            };
            assert!(convert("fixture:point", &json!({}), [(&key, &bad)], Some(&identity)).is_err());
        }
        assert!(convert("fixture:point", &json!({}), [(&key, &data)], None).is_err());
        assert!(
            convert(
                "fixture:point",
                &json!({"visible":false}),
                [(&key, &data)],
                Some(&identity)
            )
            .unwrap()
            .is_empty()
        );
        assert!(
            convert(
                "fixture:point",
                &json!({}),
                [(&key, &data), (&key, &data)],
                Some(&identity)
            )
            .is_err()
        );
        validate_catalog(values.iter()).unwrap();
        assert!(validate_catalog([&values[0]; 5]).is_err());
    }
    #[test]
    fn selected_point_registry_cannot_omit_gpu_constraints_or_use_old_bundle_selection() {
        let selection = Selection {
            version: "native-scene-render/1".into(),
            light_probes: None,
            local_reflections: None,
            camera_exposure: None,
        };
        let registry = json!({"schemaVersion":"native-registry/4","components":[]});
        assert!(validate_selection(Some(&selection), "native-player/11", &registry).unwrap());
        assert!(validate_selection(None, "native-player/9", &registry).is_ok());
        assert!(validate_selection(Some(&selection), "native-player/9", &registry).is_err());
        assert!(validate_selection(None, "native-player/11", &registry).is_err());
        assert!(
            validate_selection(
                Some(&selection),
                "native-player/11",
                &json!({"schemaVersion":"native-registry/2"})
            )
            .is_err()
        );
        assert!(validate_selection(Some(&selection),"native-player/11",&json!({"schemaVersion":"native-registry/4","components":[{"type":TYPE,"fields":[]}]})).is_err());
    }
}
