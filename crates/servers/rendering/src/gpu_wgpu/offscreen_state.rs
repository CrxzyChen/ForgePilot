//! Only existing transform-derived fields may vary inside one admitted editor
//! scene. Resource, material, object topology and effect changes require a new
//! source admission; a transient state cannot smuggle in additional resources.
use serde_json::Value;

fn fixed_fields(snapshot: &Value) -> Result<Value, String> {
    let mut fixed = snapshot.clone();
    let payload = fixed
        .get_mut("payload")
        .and_then(Value::as_object_mut)
        .ok_or("SCENE_PREVIEW_STATE_PAYLOAD")?;
    for (name, fields) in [
        ("drawables", &["transform3d", "worldMatrix"][..]),
        ("cameras", &["transform3d", "worldMatrix"][..]),
        ("lights", &["position", "direction"][..]),
    ] {
        let values = payload
            .get_mut(name)
            .and_then(Value::as_array_mut)
            .ok_or("SCENE_PREVIEW_STATE_COLLECTION")?;
        for item in values {
            let item = item.as_object_mut().ok_or("SCENE_PREVIEW_STATE_ITEM")?;
            for field in fields {
                item.remove(*field);
            }
        }
    }
    Ok(fixed)
}

pub(super) struct Admission(Value);
impl Admission {
    pub(super) fn new(snapshot: &Value) -> Result<Self, String> {
        Ok(Self(fixed_fields(snapshot)?))
    }
    pub(super) fn validate(&self, snapshot: &Value) -> Result<(), String> {
        if fixed_fields(snapshot)? != self.0 {
            return Err("SCENE_PREVIEW_STATE_REQUIRES_SOURCE_ADMISSION".into());
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn transient_state_preserves_admitted_topology_resources_and_materials() {
        let source = json!({"tick":0,"payload":{"resources":[{"id":"test:mesh","hash":"fixed"}],
            "cameras":[{"id":"test:camera","transform3d":{"position":[0,0,10]},"near":0.1}],
            "lights":[{"id":"test:light","position":[0,3,0],"color":[1,1,1]}],
            "drawables":[{"id":"test:draw","objectId":"test:object","transform3d":{"position":[0,0,0]},"asset":"test:mesh","tint":[1,1,1]}]}});
        let admission = Admission::new(&source).unwrap();
        let mut moved = source.clone();
        moved["payload"]["drawables"][0]["transform3d"]["position"] = json!([1, 2, 3]);
        moved["payload"]["lights"][0]["position"] = json!([4, 5, 6]);
        admission.validate(&moved).unwrap();
        for pointer in [
            "/tick",
            "/payload/drawables/0/objectId",
            "/payload/drawables/0/tint",
            "/payload/resources/0/hash",
            "/payload/cameras/0/near",
            "/payload/lights/0/color",
        ] {
            let mut bad = moved.clone();
            *bad.pointer_mut(pointer).unwrap() = json!("changed");
            assert!(admission.validate(&bad).is_err(), "{pointer}");
        }
        let mut appended = source.clone();
        appended["payload"]["drawables"]
            .as_array_mut()
            .unwrap()
            .push(json!({"id":"test:extra"}));
        assert!(admission.validate(&appended).is_err());
        assert!(admission.validate(&json!({"payload":{}})).is_err());
    }
}
