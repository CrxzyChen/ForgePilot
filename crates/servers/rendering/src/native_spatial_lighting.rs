//! Versioned camera companion; only detached committed data crosses this adapter.
use ai_game_core::ComponentData;
use serde_json::Value;
pub const TYPE: &str = "render:spatial-lighting";
pub fn validate_descriptor(d: &Value) -> Result<(), String> {
    let expected: Value = serde_json::from_str(include_str!(
        "../../../../schemas/native-spatial-lighting-component.json"
    ))
    .unwrap();
    if d["fields"] != expected["fields"] {
        return Err("NATIVE_SPATIAL_LIGHTING_REGISTRY_INVALID".into());
    }
    Ok(())
}
pub fn settings(v: &Value) -> Result<[f32; 4], String> {
    if v.as_object().is_none_or(|o| o.len() != 4) || v["version"] != "native-spatial-lighting/1" {
        return Err("NATIVE_SPATIAL_LIGHTING_INVALID".into());
    }
    let mut out = [0., 0., 0., 1.];
    for (i, (key, lo, hi)) in [
        ("radius", 0.1, 8.),
        ("occlusionStrength", 0., 1.),
        ("indirectStrength", 0., 1.),
    ]
    .into_iter()
    .enumerate()
    {
        out[i] = v[key]
            .as_f64()
            .filter(|n| n.is_finite() && (lo..=hi).contains(n))
            .ok_or("NATIVE_SPATIAL_LIGHTING_INVALID")? as f32;
    }
    if out[1] == 0. && out[2] == 0. {
        out[3] = 0.;
    }
    Ok(out)
}
pub fn apply<'a>(
    values: impl IntoIterator<Item = (&'a String, &'a ComponentData)>,
    cameras: &mut [Value],
) -> Result<(), String> {
    let values: Vec<_> = values.into_iter().collect();
    let camera_count = values
        .iter()
        .filter(|(_, c)| c.component_type.as_deref() == Some("render:camera3d"))
        .count();
    let mut found = false;
    for (_, c) in values {
        if c.component_type.as_deref() != Some(TYPE) {
            continue;
        }
        if found || camera_count != 1 {
            return Err("NATIVE_SPATIAL_LIGHTING_CAMERA_REQUIRED".into());
        }
        found = true;
        settings(&c.value)?;
        if c.enabled {
            if cameras.len() != 1 {
                return Err("NATIVE_SPATIAL_LIGHTING_CAMERA_REQUIRED".into());
            }
            cameras[0]["spatialLighting"] = c.value.clone();
        }
    }
    Ok(())
}
pub fn snapshot(snapshot: Option<&Value>) -> Result<[f32; 4], String> {
    let Some(cameras) = snapshot.and_then(|s| s["payload"]["cameras"].as_array()) else {
        return Ok([0.; 4]);
    };
    for camera in cameras {
        if let Some(v) = camera.get("spatialLighting") {
            if camera["space"] != "3d" {
                return Err("NATIVE_SPATIAL_LIGHTING_CAMERA_REQUIRED".into());
            }
            settings(v)?;
        }
    }
    let camera = cameras
        .iter()
        .find(|c| c["space"] == "3d" && c["primary"] == true)
        .or_else(|| cameras.iter().find(|c| c["space"] == "3d"));
    camera
        .and_then(|c| c.get("spatialLighting"))
        .map(settings)
        .unwrap_or(Ok([0.; 4]))
}
#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn version_bounds_and_camera_selection() {
        let v = json!({"version":"native-spatial-lighting/1","radius":2,"occlusionStrength":0.8,"indirectStrength":0.4});
        assert_eq!(settings(&v).unwrap(), [2., 0.8, 0.4, 1.]);
        for (key, value) in [
            ("version", json!("/2")),
            ("radius", json!(9)),
            ("radius", json!(0)),
            ("occlusionStrength", json!(-1)),
            ("indirectStrength", json!(2)),
            ("extra", json!(0)),
        ] {
            let mut bad = v.clone();
            bad[key] = value;
            assert!(settings(&bad).is_err());
        }
        let mut s =
            json!({"payload":{"cameras":[{"space":"3d","primary":true,"spatialLighting":v}]}});
        assert_eq!(snapshot(Some(&s)).unwrap()[3], 1.);
        s["payload"]["cameras"][0]["space"] = json!("2d");
        assert!(snapshot(Some(&s)).is_err());
        assert_eq!(snapshot(None).unwrap(), [0.; 4]);
    }
}
