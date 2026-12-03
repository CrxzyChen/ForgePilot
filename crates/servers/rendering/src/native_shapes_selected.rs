//! Selected rectangles: detached values and engine-owned schema only.
use serde_json::Value;

pub const TYPE: &str = "render:shape2d";
pub fn validate_descriptor(descriptor: &Value) -> Result<(), String> {
    let expected: Value = serde_json::from_str(include_str!(
        "../../../../schemas/native-shape2d-component.json"
    ))
    .map_err(|e| e.to_string())?;
    let fields = descriptor["fields"]
        .as_array()
        .ok_or("NATIVE_RENDER_REGISTRY_INVALID: shape")?;
    let expected = expected["fields"].as_array().unwrap();
    if fields.len() != 4
        || expected
            .iter()
            .any(|e| fields.iter().filter(|f| *f == e).count() != 1)
    {
        return Err("NATIVE_RENDER_REGISTRY_INVALID: selected shape schema".into());
    }
    Ok(())
}
pub fn validate_value(value: &Value) -> Result<(), String> {
    let invalid = || "NATIVE_RENDER_SHAPE_INVALID".to_owned();
    let data = value.as_object().ok_or_else(invalid)?;
    let size = value["size"].as_object().ok_or_else(invalid)?;
    if data.len() != 4
        || data
            .keys()
            .any(|k| !["shape", "size", "color", "layer"].contains(&k.as_str()))
        || value["shape"] != "rectangle"
        || size.len() != 2
        || size.keys().any(|k| k != "x" && k != "y")
    {
        return Err(invalid());
    }
    for axis in ["x", "y"] {
        let n = size[axis].as_f64().ok_or_else(invalid)?;
        if !n.is_finite() || !(n as f32).is_finite() || !(0.001..=100000.).contains(&n) {
            return Err(invalid());
        }
    }
    let layer = value["layer"].as_f64().ok_or_else(invalid)?;
    let color = value["color"].as_str().ok_or_else(invalid)?;
    if !layer.is_finite()
        || !(layer as f32).is_finite()
        || layer.abs() > 1000000.
        || !matches!(color.len(), 7 | 9)
        || !color.starts_with('#')
        || !color.as_bytes()[1..].iter().all(u8::is_ascii_hexdigit)
    {
        return Err(invalid());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn selected_rectangle_schema_cannot_advertise_unknown_or_weakened_shapes() {
        let descriptor: Value = serde_json::from_str(include_str!(
            "../../../../schemas/native-shape2d-component.json"
        ))
        .unwrap();
        validate_descriptor(&descriptor).unwrap();
        for constraints in [
            Value::Null,
            json!({"enum":["rectangle","circle"]}),
            json!({"enum":[]}),
        ] {
            let mut bad = descriptor.clone();
            bad["fields"][0]["constraints"] = constraints;
            assert!(validate_descriptor(&bad).is_err());
        }
        let mut bad = descriptor.clone();
        bad["fields"][1]["constraints"]["minimum"] = json!(0);
        assert!(validate_descriptor(&bad).is_err());
    }
    #[test]
    fn selected_rectangle_values_reject_fake_geometry_and_gpu_overflow() {
        let valid = json!({"shape":"rectangle","size":{"x":0.001,"y":100000},"color":"#80808080","layer":-1000000});
        validate_value(&valid).unwrap();
        for (path, value) in [
            ("/shape", json!("circle")),
            ("/shape", json!("capsule")),
            ("/size/x", json!(0)),
            ("/size/y", json!(1e40)),
            ("/layer", json!(1000001)),
            ("/color", json!("white")),
        ] {
            let mut bad = valid.clone();
            *bad.pointer_mut(path).unwrap() = value;
            assert!(validate_value(&bad).is_err());
        }
        let mut bad = valid.clone();
        bad["size"]["z"] = json!(1);
        assert!(validate_value(&bad).is_err());
        let mut bad = valid;
        bad.as_object_mut().unwrap().remove("shape");
        assert!(validate_value(&bad).is_err());
    }
}
