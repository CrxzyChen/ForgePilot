//! Explicit imaging companion. Camera ownership stays in committed scene data.
use ai_game_core::ComponentData;
use serde_json::{Value, json};
pub const TYPE: &str = "render:camera-imaging";
pub fn validate_descriptor(d: &Value) -> Result<(), String> {
    let expected: Value = serde_json::from_str(include_str!(
        "../../../../schemas/native-camera-imaging-component.json"
    ))
    .unwrap();
    if d["fields"] != expected["fields"] {
        return Err("NATIVE_CAMERA_IMAGING_REGISTRY_INVALID".into());
    }
    Ok(())
}
pub fn settings(v: &Value) -> Result<[f32; 4], String> {
    let o = v.as_object().ok_or("NATIVE_CAMERA_IMAGING_INVALID")?;
    let ev = v["exposureEV"]
        .as_f64()
        .filter(|n| n.is_finite() && (-8. ..=8.).contains(n))
        .ok_or("NATIVE_CAMERA_IMAGING_INVALID")?;
    let mode = match v["toneMapping"].as_str() {
        Some("linear") => 0.,
        Some("reinhard") => 1.,
        _ => return Err("NATIVE_CAMERA_IMAGING_INVALID".into()),
    };
    if o.len() != 3 || v["version"] != "native-camera-imaging/1" {
        return Err("NATIVE_CAMERA_IMAGING_INVALID".into());
    }
    Ok([2f32.powf(ev as f32), mode, 0., 0.])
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
        if found {
            return Err("NATIVE_CAMERA_IMAGING_DUPLICATE".into());
        }
        found = true;
        if camera_count != 1 {
            return Err("NATIVE_CAMERA_IMAGING_CAMERA_REQUIRED".into());
        }
        let mut v = c.value.clone();
        if v.as_object().is_none_or(|o| o.len() != 2) {
            return Err("NATIVE_CAMERA_IMAGING_INVALID".into());
        }
        v["version"] = json!("native-camera-imaging/1");
        settings(&v)?;
        if c.enabled {
            if cameras.len() != 1 {
                return Err("NATIVE_CAMERA_IMAGING_CAMERA_REQUIRED".into());
            }
            cameras[0]["imaging"] = v;
        }
    }
    Ok(())
}
pub fn snapshot(snapshot: Option<&Value>) -> Result<[f32; 4], String> {
    let Some(cameras) = snapshot.and_then(|s| s["payload"]["cameras"].as_array()) else {
        return Ok([1., 0., 0., 0.]);
    };
    for camera in cameras {
        if let Some(v) = camera.get("imaging") {
            if camera["space"] != "3d" {
                return Err("NATIVE_CAMERA_IMAGING_CAMERA_REQUIRED".into());
            }
            if v["version"] == "native-camera-imaging/2" {
                crate::native_camera_exposure::Imaging::parse(v)?;
            } else {
                settings(v)?;
            }
        }
    }
    let camera = cameras
        .iter()
        .find(|c| c["space"] == "3d" && c["primary"] == true)
        .or_else(|| cameras.iter().find(|c| c["space"] == "3d"));
    camera
        .and_then(|c| c.get("imaging"))
        .map(|v| {
            if v["version"] == "native-camera-imaging/2" {
                let auto = crate::native_camera_exposure::Imaging::parse(v)?;
                Ok([
                    1.,
                    if auto.tone_mapping == "reinhard" {
                        1.
                    } else {
                        0.
                    },
                    1.,
                    0.,
                ])
            } else {
                settings(v)
            }
        })
        .unwrap_or(Ok([1., 0., 0., 0.]))
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn exact_version_and_bounds() {
        let v =
            json!({"version":"native-camera-imaging/1","exposureEV":1,"toneMapping":"reinhard"});
        assert_eq!(settings(&v).unwrap(), [2., 1., 0., 0.]);
        for (key, value) in [
            ("version", json!("/2")),
            ("exposureEV", json!(9)),
            ("toneMapping", json!("aces")),
            ("unknown", json!(0)),
        ] {
            let mut bad = v.clone();
            bad[key] = value;
            assert!(settings(&bad).is_err());
        }
    }
}
