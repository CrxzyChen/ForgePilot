//! Detached, versioned world environment visibility authoring data.
use ai_game_core::ComponentData;
use serde_json::Value;
pub const TYPE: &str = "render:environment-visibility";
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Settings {
    pub center: [f32; 3],
    pub radius: f32,
    pub resolution: u32,
    pub strength: f32,
}
pub fn validate_descriptor(d: &Value) -> Result<(), String> {
    let expected: Value = serde_json::from_str(include_str!(
        "../../../../schemas/native-environment-visibility-component.json"
    ))
    .unwrap();
    if d["fields"] != expected["fields"] {
        return Err("NATIVE_ENVIRONMENT_VISIBILITY_REGISTRY_INVALID".into());
    }
    Ok(())
}
pub fn settings(v: &Value) -> Result<Settings, String> {
    if v.as_object().is_none_or(|o| o.len() != 7)
        || v["version"] != "native-environment-visibility/1"
    {
        return Err("NATIVE_ENVIRONMENT_VISIBILITY_INVALID".into());
    }
    let number = |name: &str, lo: f64, hi: f64| -> Result<f32, String> {
        v[name]
            .as_f64()
            .filter(|n| n.is_finite() && (lo..=hi).contains(n))
            .map(|n| n as f32)
            .ok_or_else(|| "NATIVE_ENVIRONMENT_VISIBILITY_INVALID".into())
    };
    let resolution = v["resolution"]
        .as_u64()
        .filter(|n| [256, 512, 1024].contains(n))
        .ok_or("NATIVE_ENVIRONMENT_VISIBILITY_INVALID")? as u32;
    Ok(Settings {
        center: [
            number("centerX", -100000., 100000.)?,
            number("centerY", -100000., 100000.)?,
            number("centerZ", -100000., 100000.)?,
        ],
        radius: number("radius", 4., 128.)?,
        resolution,
        strength: number("strength", 0., 1.)?,
    })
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
            return Err("NATIVE_ENVIRONMENT_VISIBILITY_CAMERA_REQUIRED".into());
        }
        found = true;
        settings(&c.value)?;
        if c.enabled {
            if cameras.len() != 1 {
                return Err("NATIVE_ENVIRONMENT_VISIBILITY_CAMERA_REQUIRED".into());
            }
            cameras[0]["environmentVisibility"] = c.value.clone();
        }
    }
    Ok(())
}
pub fn snapshot(snapshot: Option<&Value>) -> Result<Option<Settings>, String> {
    let Some(cameras) = snapshot.and_then(|s| s["payload"]["cameras"].as_array()) else {
        return Ok(None);
    };
    for camera in cameras {
        if let Some(v) = camera.get("environmentVisibility") {
            if camera["space"] != "3d" {
                return Err("NATIVE_ENVIRONMENT_VISIBILITY_CAMERA_REQUIRED".into());
            }
            settings(v)?;
        }
    }
    let camera = cameras
        .iter()
        .find(|c| c["space"] == "3d" && c["primary"] == true)
        .or_else(|| cameras.iter().find(|c| c["space"] == "3d"));
    camera
        .and_then(|c| c.get("environmentVisibility"))
        .map(settings)
        .transpose()
}
