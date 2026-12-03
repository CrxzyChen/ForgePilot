//! Selected detached source adapter; no live world storage or GPU ownership.
use ai_game_core::{Affine3D, ComponentData};
use serde_json::{Value, json};
pub const TYPE: &str = "render:directional-light";

pub fn validate_descriptor(descriptor: &Value) -> Result<(), String> {
    let canonical: Value = serde_json::from_str(include_str!(
        "../../../../schemas/native-directional-light-component.json"
    ))
    .map_err(|_| "NATIVE_RENDER_REGISTRY_INVALID")?;
    let fields = descriptor["fields"]
        .as_array()
        .ok_or("NATIVE_RENDER_REGISTRY_INVALID")?;
    let expected = canonical["fields"].as_array().unwrap();
    if descriptor["type"] != TYPE
        || fields.len() != expected.len()
        || expected
            .iter()
            .any(|field| fields.iter().filter(|actual| *actual == field).count() != 1)
    {
        return Err("NATIVE_RENDER_REGISTRY_INVALID: selected directional schema".into());
    }
    Ok(())
}
pub fn convert<'a>(
    id: &str,
    metadata: &Value,
    values: impl IntoIterator<Item = (&'a String, &'a ComponentData)>,
    matrix: Option<&Affine3D>,
) -> Result<Vec<Value>, String> {
    let mut component = None;
    for (key, data) in values {
        if data.component_type.as_deref() == Some(TYPE) {
            if component.replace((key, data)).is_some() {
                return Err("NATIVE_RENDER_LIGHT_UNSUPPORTED: duplicate directional".into());
            }
        }
    }
    let Some((key, data)) = component else {
        return Ok(vec![]);
    };
    if !data.enabled || metadata["visible"] == false || metadata["enabled"] == false {
        return Ok(vec![]);
    }
    let value = &data.value;
    let row = value
        .as_object()
        .ok_or("NATIVE_RENDER_POLICY_INVALID: directional data")?;
    if row.len() != 5
        || row.keys().any(|key| {
            ![
                "color",
                "intensity",
                "ambientIntensity",
                "direction",
                "shadowEnabled",
            ]
            .contains(&key.as_str())
        })
    {
        return Err("NATIVE_RENDER_POLICY_INVALID: directional fields".into());
    }
    let text = value["color"]
        .as_str()
        .ok_or("NATIVE_RENDER_POLICY_INVALID: directional color")?;
    if !matches!(text.len(), 7 | 9)
        || !text.starts_with('#')
        || !text.as_bytes()[1..].iter().all(u8::is_ascii_hexdigit)
        || text.len() == 9
            && !text.as_bytes()[7..]
                .iter()
                .all(|b| *b == b'f' || *b == b'F')
    {
        return Err("NATIVE_RENDER_POLICY_INVALID: opaque directional color".into());
    }
    let intensity = value["intensity"]
        .as_f64()
        .ok_or("NATIVE_RENDER_POLICY_INVALID: directional intensity")?;
    let ambient = value["ambientIntensity"]
        .as_f64()
        .ok_or("NATIVE_RENDER_POLICY_INVALID: directional ambient")?;
    let enabled = value["shadowEnabled"]
        .as_bool()
        .ok_or("NATIVE_RENDER_POLICY_INVALID: shadow boolean")?;
    if !(0.0..=16.0).contains(&intensity) || !(0.0..=1.0).contains(&ambient) {
        return Err("NATIVE_RENDER_POLICY_INVALID: directional scalar".into());
    }
    let vector = value["direction"]
        .as_object()
        .ok_or("NATIVE_RENDER_POLICY_INVALID: directional vector")?;
    if vector.len() != 3 || !["x", "y", "z"].iter().all(|key| vector.contains_key(*key)) {
        return Err("NATIVE_RENDER_POLICY_INVALID: directional coordinates".into());
    }
    let mut local = [0.; 3];
    for (i, key) in ["x", "y", "z"].iter().enumerate() {
        local[i] = value["direction"][key]
            .as_f64()
            .ok_or("NATIVE_RENDER_POLICY_INVALID: directional coordinate")?;
        if !local[i].is_finite() || local[i].abs() > 100. {
            return Err("NATIVE_RENDER_POLICY_INVALID: directional range".into());
        }
    }
    let world = matrix.ok_or("NATIVE_RENDER_POLICY_INVALID: directional affine")?;
    if world
        .iter()
        .any(|v| !v.is_finite() || !(*v as f32).is_finite())
    {
        return Err("NATIVE_RENDER_POLICY_INVALID: directional GPU affine".into());
    }
    let direction = [
        world[0] * local[0] + world[3] * local[1] + world[6] * local[2],
        world[1] * local[0] + world[4] * local[1] + world[7] * local[2],
        world[2] * local[0] + world[5] * local[1] + world[8] * local[2],
    ];
    let length = direction.iter().map(|v| v * v).sum::<f64>().sqrt();
    if !length.is_finite() || length <= 1e-12 {
        return Err("NATIVE_RENDER_POLICY_INVALID: zero transformed direction".into());
    }
    if !ai_game_core::canonical_semantic_id(id) || !ai_game_core::canonical_semantic_id(key) {
        return Err("NATIVE_RENDER_POLICY_INVALID: directional identity".into());
    }
    let mut result = json!({"id":crate::visual::render_id(id,key),"objectId":id,"kind":"directional","direction":direction.map(|v| (v/length*1e12).round()/1e12),"color":crate::visual::color(Some(&value["color"]),[1.;4]),"intensity":intensity,"ambientIntensity":ambient});
    if enabled {
        let center = [world[9], world[10], world[11]];
        if center.iter().any(|v| v.abs() > 1e6) {
            return Err("NATIVE_RENDER_SHADOW_VOLUME_INVALID".into());
        }
        result["shadow"] = json!({"version":1,"center":center,"radius":(100.-0.1)/2.*(1.-2./1024.),"resolution":1024,"bias":0.001});
    }
    Ok(vec![result])
}
pub fn validate_catalog<'a>(rows: impl IntoIterator<Item = &'a Value>) -> Result<(), String> {
    let rows: Vec<_> = rows.into_iter().collect();
    let mut directional = 0;
    let mut ids = std::collections::BTreeSet::new();
    for row in &rows {
        if !row["id"].as_str().is_some_and(|id| ids.insert(id)) {
            return Err("NATIVE_RENDER_POLICY_INVALID: light identity".into());
        }
        match row["kind"].as_str() {
            Some("directional") => directional += 1,
            Some("point") => {}
            _ => return Err("NATIVE_RENDER_POLICY_INVALID: light kind".into()),
        }
    }
    if directional > 1 {
        return Err("NATIVE_RENDER_LIGHT_BUDGET: at most one directional".into());
    }
    crate::native_point_lights::validate_catalog(
        rows.into_iter().filter(|row| row["kind"] == "point"),
    )
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn selected_directional_descriptor_affine_shadow_mapping_and_ranges() {
        let descriptor: Value = serde_json::from_str(include_str!(
            "../../../../schemas/native-directional-light-component.json"
        ))
        .unwrap();
        validate_descriptor(&descriptor).unwrap();
        let mut weakened = descriptor.clone();
        weakened["fields"][3]["constraints"]["nonzeroVector"] = json!(false);
        assert!(validate_descriptor(&weakened).is_err());
        let key = "instance:directional".into();
        let value = json!({"color":"#ffffff","intensity":1,"ambientIntensity":0.22,"direction":{"x":1,"y":-2,"z":1},"shadowEnabled":true});
        let data = ComponentData {
            component_type: Some(TYPE.into()),
            enabled: true,
            value,
        };
        let matrix = [1., 0., 0., 0., 1., 0., 0., 0., 1., 7., 2., 3.];
        let lights = convert("fixture:light", &json!({}), [(&key, &data)], Some(&matrix)).unwrap();
        assert_eq!(lights[0]["shadow"]["center"], json!([7., 2., 3.]));
        assert_eq!(lights[0]["shadow"]["radius"], json!(49.85244140625));
        let settings =
            crate::shadow::ShadowSettings::from_snapshot(&json!({"payload":{"lights":lights}}))
                .unwrap()
                .unwrap();
        let (frame, bias) = settings.derive([0., -1., 0.]).unwrap();
        for (distance, expected) in [(0.1, 0.), (100., 1.)] {
            let y = 2. + (100. + 0.1) / 2. - distance;
            let actual = f64::from(frame[6]) * y + f64::from(frame[14]);
            assert!((actual - expected).abs() < 1e-6);
        }
        assert!((f64::from(bias) - 0.001 / 99.9).abs() < 1e-10);
        for (field, invalid) in [
            ("direction", json!({"x":0,"y":0,"z":0})),
            ("direction", json!({"x":101,"y":0,"z":0})),
            ("intensity", json!(17)),
            ("ambientIntensity", json!(-1)),
            ("shadowEnabled", json!(1)),
            ("color", json!("#ffffff80")),
        ] {
            let mut bad = data.clone();
            bad.value[field] = invalid;
            assert!(convert("fixture:light", &json!({}), [(&key, &bad)], Some(&matrix)).is_err());
        }
        assert!(
            convert(
                "fixture:light",
                &json!({"visible":false}),
                [(&key, &data)],
                Some(&matrix)
            )
            .unwrap()
            .is_empty()
        );
        let mut second = lights[0].clone();
        second["id"] = json!("render:second");
        assert!(validate_catalog([&lights[0], &second]).is_err());
    }
}
