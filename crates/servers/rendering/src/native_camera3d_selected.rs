//! Explicit selected camera profile, using detached runtime component DTOs.
use ai_game_core::ComponentData;
use serde_json::{Value, json};

pub fn validate_descriptor(descriptor: &Value) -> Result<(), String> {
    let expected = json!([
     {"name":"fieldOfView","type":"number","default":60,"constraints":{"minimum":1,"maximum":179,"gpuFinite":true}},
     {"name":"primary","type":"boolean","default":true},
     {"name":"near","type":"number","default":0.1,"constraints":{"maximum":100,"positiveNormal":true}},
     {"name":"far","type":"number","default":100,"constraints":{"maximum":1000,"positiveNormal":true}},
     {"name":"clearColor","type":"color","default":"#08121f","constraints":{"opaqueColor":true}},
     {"name":"projection","type":"string","default":"perspective","constraints":{"enum":["perspective","orthographic"]}},
     {"name":"orthographicHeight","type":"number","default":30,"constraints":{"minimum":0.1,"maximum":100000,"positiveNormal":true}}
    ]);
    let fields = descriptor["fields"]
        .as_array()
        .ok_or("NATIVE_RENDER_REGISTRY_INVALID: camera")?;
    let expected = expected.as_array().unwrap();
    if fields.len() != expected.len()
        || expected.iter().any(|e| {
            fields
                .iter()
                .filter(|f| f["name"] == e["name"] && *f == e)
                .count()
                != 1
        })
    {
        return Err("NATIVE_RENDER_REGISTRY_INVALID: selected camera schema".into());
    }
    Ok(())
}
pub fn apply<'a>(
    values: impl IntoIterator<Item = (&'a String, &'a ComponentData)>,
    cameras: &mut [Value],
) -> Result<(), String> {
    for (_, data) in values {
        if data.component_type.as_deref() != Some("render:camera3d") || !data.enabled {
            continue;
        }
        let v = &data.value;
        let fields = [
            "fieldOfView",
            "primary",
            "near",
            "far",
            "clearColor",
            "projection",
            "orthographicHeight",
        ];
        let object = v
            .as_object()
            .ok_or("NATIVE_RENDER_CAMERA_INVALID: camera fields")?;
        if object.len() != 7 || object.keys().any(|k| !fields.contains(&k.as_str())) {
            return Err("NATIVE_RENDER_CAMERA_INVALID: camera fields".into());
        }
        let number = |key: &str| {
            v[key]
                .as_f64()
                .filter(|n| n.is_finite() && (*n as f32).is_finite())
                .ok_or_else(|| "NATIVE_RENDER_CAMERA_INVALID: camera numeric field".to_string())
        };
        let fov = number("fieldOfView")?;
        let near = number("near")?;
        let far = number("far")?;
        let height = number("orthographicHeight")?;
        let clear = v["clearColor"].as_str().unwrap_or("");
        if !(1. ..=179.).contains(&fov)
            || near <= 0.
            || near > 100.
            || !(near as f32).is_normal()
            || far <= near
            || far > 1000.
            || far as f32 <= near as f32
            || !(0.1..=100000.).contains(&height)
            || v["primary"].as_bool().is_none()
            || !matches!(
                v["projection"].as_str(),
                Some("perspective" | "orthographic")
            )
            || !matches!(clear.len(), 7 | 9)
            || !clear.starts_with('#')
            || !clear.as_bytes()[1..].iter().all(u8::is_ascii_hexdigit)
            || clear.len() == 9
                && !clear.as_bytes()[7..]
                    .iter()
                    .all(|b| *b == b'f' || *b == b'F')
        {
            return Err("NATIVE_RENDER_CAMERA_INVALID: projection".into());
        }
        let camera = cameras
            .first_mut()
            .ok_or("NATIVE_RENDER_CAMERA_INVALID: camera projection missing")?;
        if v["projection"] == "orthographic" {
            camera.as_object_mut().unwrap().remove("verticalFovRadians");
            camera["orthographicHeight"] = json!(height);
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn selected_camera_rejects_invalid_dormant_fields_and_emits_unambiguous_projection() {
        let key = "instance:camera".to_owned();
        let mut data = ComponentData {
            enabled: true,
            component_type: Some("render:camera3d".into()),
            value: json!({"fieldOfView":60,"primary":true,"near":0.1,"far":100,"clearColor":"#000000","projection":"orthographic","orthographicHeight":30}),
        };
        let mut cameras = vec![json!({"verticalFovRadians":1.047197551197})];
        apply([(&key, &data)], &mut cameras).unwrap();
        assert_eq!(cameras[0]["orthographicHeight"].as_f64(), Some(30.));
        assert!(cameras[0].get("verticalFovRadians").is_none());
        for (field, value) in [
            ("projection", json!("panorama")),
            ("orthographicHeight", json!(0)),
            ("near", json!(100)),
            ("clearColor", json!("#00000080")),
            ("fieldOfView", json!(180)),
        ] {
            let mut bad = data.clone();
            bad.value[field] = value;
            assert!(apply([(&key, &bad)], &mut cameras).is_err());
        }
        data.value["projection"] = json!("perspective");
        data.value["orthographicHeight"] = json!(1e100);
        assert!(apply([(&key, &data)], &mut cameras).is_err());
    }
}
