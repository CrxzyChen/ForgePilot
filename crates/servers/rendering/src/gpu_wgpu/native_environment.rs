//! Versioned environment admission using detached DTOs; no live world access.
use ai_game_core::ComponentData;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::BTreeMap;
pub const TYPE: &str = "render:environment";
#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Binding {
    pub version: String,
    pub image: Value,
    pub intensity: f32,
    pub rotation_degrees: f32,
    pub tint: [f32; 3],
}
impl Binding {
    pub fn parse(v: &Value) -> Result<Self, String> {
        let b: Self =
            serde_json::from_value(v.clone()).map_err(|_| "NATIVE_ENVIRONMENT_INVALID")?;
        if b.version != "native-environment/1"
            || !b.intensity.is_finite()
            || !(0. ..=8.).contains(&b.intensity)
            || !b.rotation_degrees.is_finite()
            || b.rotation_degrees.abs() > 360.
            || b.tint
                .iter()
                .any(|v| !v.is_finite() || !(0. ..=1.).contains(v))
        {
            return Err("NATIVE_ENVIRONMENT_INVALID".into());
        }
        crate::native_material_selected::image(&b.image)?;
        let source_hash = b.image["sourceHash"]
            .as_str()
            .ok_or("NATIVE_ENVIRONMENT_HASH_REQUIRED")?;
        crate::static_mesh_gpu::validate_hash(source_hash)?;
        Ok(b)
    }
    pub fn hash(&self) -> &str {
        self.image
            .get("derivedHash")
            .unwrap_or(&self.image["sourceHash"])
            .as_str()
            .unwrap()
    }
    pub fn key(&self) -> String {
        crate::static_texture_source::key(
            self.image["projectPath"].as_str().unwrap(),
            self.hash(),
            wgpu::FilterMode::Linear,
        )
        .expect("admitted image hash")
    }
}
pub fn validate_descriptor(d: &Value) -> Result<(), String> {
    let expected: Value = serde_json::from_str(include_str!(
        "../../../../../schemas/native-environment-component.json"
    ))
    .unwrap();
    if d["fields"] != expected["fields"] {
        return Err("NATIVE_ENVIRONMENT_REGISTRY_INVALID".into());
    }
    Ok(())
}
pub fn apply<'a>(
    values: impl IntoIterator<Item = (&'a String, &'a ComponentData)>,
    lights: &mut [Value],
    catalog: &BTreeMap<String, Value>,
) -> Result<(), String> {
    let values: Vec<_> = values.into_iter().collect();
    let owner = values
        .iter()
        .filter(|(_, c)| {
            c.component_type.as_deref() == Some(crate::native_directional_lights::TYPE)
        })
        .count();
    let mut found = false;
    for (_, c) in values {
        if c.component_type.as_deref() != Some(TYPE) {
            continue;
        }
        if found || owner != 1 {
            return Err("NATIVE_ENVIRONMENT_OWNER_INVALID".into());
        }
        found = true;
        let mut v = c.value.clone();
        if v.as_object().is_none_or(|o| o.len() != 5) {
            return Err("NATIVE_ENVIRONMENT_INVALID".into());
        }
        let image = v["image"]
            .as_str()
            .and_then(|id| catalog.get(id))
            .ok_or("NATIVE_ENVIRONMENT_IMAGE_MISSING")?;
        v["image"] = image.clone();
        if v["tint"].as_object().is_none_or(|o| o.len() != 3) {
            return Err("NATIVE_ENVIRONMENT_INVALID".into());
        }
        v["tint"] = json!([v["tint"]["x"], v["tint"]["y"], v["tint"]["z"]]);
        let b = Binding::parse(&v)?;
        if c.enabled {
            let light = lights
                .iter_mut()
                .find(|l| l["kind"] == "directional")
                .ok_or("NATIVE_ENVIRONMENT_OWNER_INVALID")?;
            light["environment"] = serde_json::to_value(b).unwrap();
        }
    }
    Ok(())
}
pub fn snapshot(snapshot: Option<&Value>) -> Result<Option<Binding>, String> {
    let Some(rows) = snapshot.and_then(|s| s["payload"]["lights"].as_array()) else {
        return Ok(None);
    };
    let mut result = None;
    for row in rows {
        if let Some(v) = row.get("environment") {
            if result.is_some() || row["kind"] != "directional" {
                return Err("NATIVE_ENVIRONMENT_OWNER_INVALID".into());
            }
            let b = Binding::parse(v)?;
            if !snapshot.unwrap()["payload"]["resources"]
                .as_array()
                .is_some_and(|r| r.iter().any(|r| r == &b.image))
            {
                return Err("NATIVE_ENVIRONMENT_RESOURCE_VERSION_MISMATCH".into());
            }
            result = Some(b);
        }
    }
    Ok(result)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn version_resource_and_owner_boundaries() {
        let image = json!({"id":"neutral:sky","kind":"image","projectPath":"assets/sky.png","sourceHash":"a".repeat(64)});
        let value = json!({"version":"native-environment/1","image":image,"intensity":1,"rotationDegrees":0,"tint":[1,1,1]});
        let valid = json!({"payload":{"lights":[{"kind":"directional","environment":value}],"resources":[image]}});
        assert!(snapshot(Some(&valid)).unwrap().is_some());
        let mut unversioned = value.clone();
        unversioned["image"]
            .as_object_mut()
            .unwrap()
            .remove("sourceHash");
        assert!(Binding::parse(&unversioned).is_err());
        for (key, bad) in [
            ("version", json!("/2")),
            ("intensity", json!(9)),
            ("rotationDegrees", json!(361)),
            ("tint", json!([1, 2, 1])),
            ("extra", json!(true)),
        ] {
            let mut v = value.clone();
            v[key] = bad;
            assert!(Binding::parse(&v).is_err());
        }
        let mut changed = valid.clone();
        changed["payload"]["resources"][0]["sourceHash"] = json!("b".repeat(64));
        assert!(snapshot(Some(&changed)).is_err());
        let mut point = valid.clone();
        point["payload"]["lights"][0]["kind"] = json!("point");
        assert!(snapshot(Some(&point)).is_err());
        let mut duplicate = valid.clone();
        duplicate["payload"]["lights"]
            .as_array_mut()
            .unwrap()
            .push(valid["payload"]["lights"][0].clone());
        assert!(snapshot(Some(&duplicate)).is_err());
    }
}
