//! Independent selected source and detached consumer validation. No live storage.

use ai_game_core::ComponentData;
use serde::Deserialize;
use serde_json::{Value, json};
use std::collections::BTreeMap;
pub const TYPE: &str = "render:material";
#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Parameters {
    pub mode: String,
    pub alpha: String,
    pub cutoff: f32,
    pub metallic: f32,
    pub roughness: f32,
    #[serde(rename = "doubleSided")]
    pub double_sided: bool,
    #[serde(default, rename = "normalTexture")]
    pub normal_texture: Option<Value>,
    #[serde(default, rename = "metallicRoughnessTexture")]
    pub metallic_roughness_texture: Option<Value>,
}
pub fn image(value: &Value) -> Result<(), String> {
    let row = value
        .as_object()
        .ok_or("NATIVE_RENDER_MATERIAL_INVALID: image")?;
    let required = ["id", "kind", "sourceHash", "projectPath"];
    if required.iter().any(|key| !row.contains_key(*key))
        || row.keys().any(|key| {
            !matches!(
                key.as_str(),
                "id" | "kind" | "sourceHash" | "projectPath" | "derivedHash" | "variant"
            )
        })
        || row["kind"] != "image"
    {
        return Err("NATIVE_RENDER_MATERIAL_INVALID: image fields".into());
    }
    let id = row["id"]
        .as_str()
        .ok_or("NATIVE_RENDER_MATERIAL_INVALID: image id")?;
    if id.len() > 256 || !ai_game_core::semantic_id(id) {
        return Err("NATIVE_RENDER_MATERIAL_INVALID: image id".into());
    }
    for field in ["sourceHash", "derivedHash"] {
        if let Some(hash) = row.get(field) {
            crate::static_mesh_gpu::validate_hash(hash.as_str().ok_or("RESOURCE_HASH_INVALID")?)?;
        }
    }
    if let Some(variant) = row.get("variant") {
        if !variant.as_str().is_some_and(|s| s.len() <= 256) {
            return Err("NATIVE_RENDER_MATERIAL_INVALID: variant".into());
        }
    }
    let path = row["projectPath"]
        .as_str()
        .ok_or("NATIVE_RENDER_MATERIAL_INVALID: image path")?;
    let extension = std::path::Path::new(path)
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    if path.len() > 1024
        || path.starts_with('/')
        || path
            .chars()
            .any(|c| c == '\\' || c == ':' || c.is_control())
        || path.split('/').any(|p| matches!(p, "" | "." | ".."))
        || !matches!(extension.as_str(), "png" | "jpg" | "jpeg")
    {
        return Err("NATIVE_RENDER_MATERIAL_INVALID: image path".into());
    }
    Ok(())
}
pub fn parameters(value: &Value) -> Result<Parameters, String> {
    for field in ["normalTexture", "metallicRoughnessTexture"] {
        if let Some(reference) = value.get(field) {
            image(reference)?;
        }
    }
    let params: Parameters = serde_json::from_value(value.clone())
        .map_err(|_| "NATIVE_RENDER_MATERIAL_INVALID: binding")?;
    if !matches!(params.mode.as_str(), "pbr" | "toon")
        || !matches!(params.alpha.as_str(), "opaque" | "mask")
        || [params.cutoff, params.metallic, params.roughness]
            .iter()
            .any(|v| !v.is_finite() || !(0.0..=1.0).contains(v))
    {
        return Err("NATIVE_RENDER_MATERIAL_INVALID: parameters".into());
    }
    Ok(params)
}
impl Parameters {
    pub fn apply(&self, gpu: &mut crate::gpu_wgpu::drawing::GpuMesh3D) {
        gpu.alpha_cutoff = if self.alpha == "mask" {
            self.cutoff
        } else {
            -1.
        };
        gpu.toon = if self.mode == "toon" {
            [0.5, 0.05, 3.]
        } else {
            [-1., 0., 3.]
        };
        gpu.toon_shadow = [0.2; 3];
        gpu.material_factors[1] = if self.mode == "toon" {
            -1.
        } else {
            self.metallic
        };
        gpu.material_factors[2] = self.roughness;
        if self.normal_texture.is_some() {
            gpu.material_factors[0] = 1.;
        }
    }
}
pub fn validate_descriptor(
    registry: &Value,
    resources: &BTreeMap<String, Value>,
) -> Result<(), String> {
    let descriptors = registry["components"]
        .as_array()
        .ok_or("NATIVE_RENDER_REGISTRY_INVALID")?;
    let canonical: Value = serde_json::from_str(include_str!(
        "../../../../schemas/native-material-component.json"
    ))
    .map_err(|_| "NATIVE_RENDER_REGISTRY_INVALID")?;
    let images: Vec<Value> = resources
        .iter()
        .filter(|(_, v)| v["kind"] == "image")
        .map(|(id, _)| json!(id))
        .collect();
    if images.len() > 64 {
        return Err("NATIVE_RENDER_MATERIAL_INVALID: image budget".into());
    }
    for descriptor in descriptors.iter().filter(|d| d["type"] == TYPE) {
        let fields = descriptor["fields"]
            .as_array()
            .ok_or("NATIVE_RENDER_REGISTRY_INVALID")?;
        let mut expected = canonical["fields"].as_array().unwrap().clone();
        for field in &mut expected {
            if matches!(
                field["name"].as_str(),
                Some("texture" | "normalTexture" | "metallicRoughnessTexture")
            ) {
                field["constraints"] = json!({"resourceCatalog":images});
            }
        }
        if fields.len() != expected.len()
            || expected
                .iter()
                .any(|field| fields.iter().filter(|actual| *actual == field).count() != 1)
        {
            return Err("NATIVE_RENDER_REGISTRY_INVALID: selected material schema".into());
        }
    }
    Ok(())
}
pub fn apply<'a>(
    values: impl IntoIterator<Item = (&'a String, &'a ComponentData)>,
    drawables: &mut [Value],
    resources: &BTreeMap<String, Value>,
) -> Result<(), String> {
    let mut found = None;
    for (_, component) in values {
        if component.component_type.as_deref() == Some(TYPE) {
            if found.replace(component).is_some() {
                return Err("NATIVE_RENDER_MATERIAL_INVALID: duplicate component".into());
            }
        }
    }
    let Some(component) = found else {
        return Ok(());
    };
    let data = component
        .value
        .as_object()
        .ok_or("NATIVE_RENDER_MATERIAL_INVALID: source")?;
    let names = [
        "color",
        "roughness",
        "texture",
        "mode",
        "alpha",
        "cutoff",
        "metallic",
        "doubleSided",
        "normalTexture",
        "metallicRoughnessTexture",
    ];
    if data.len() != names.len() || data.keys().any(|name| !names.contains(&name.as_str())) {
        return Err("NATIVE_RENDER_MATERIAL_INVALID: ten source fields".into());
    }
    for field in ["texture", "normalTexture", "metallicRoughnessTexture"] {
        let id = data[field]
            .as_str()
            .ok_or("NATIVE_RENDER_MATERIAL_INVALID: slot")?;
        if !id.is_empty() {
            let image = resources
                .get(id)
                .filter(|r| r["kind"] == "image")
                .ok_or("NATIVE_RENDER_MATERIAL_INVALID: undeclared image")?;
            crate::static_mesh_gpu::artifact_hash(Some(image))?;
            crate::native_material_selected::image(image)?;
        }
    }
    let mut binding = json!({"mode":data["mode"],"alpha":data["alpha"],"cutoff":data["cutoff"],"metallic":data["metallic"],"roughness":data["roughness"],"doubleSided":data["doubleSided"]});
    for field in ["normalTexture", "metallicRoughnessTexture"] {
        let id = data[field].as_str().unwrap();
        if !id.is_empty() {
            binding[field] = resources[id].clone();
        }
    }
    parameters(&binding)?;
    let color = data["color"]
        .as_str()
        .ok_or("NATIVE_RENDER_MATERIAL_INVALID: color")?;
    if !matches!(color.len(), 7 | 9)
        || !color.starts_with('#')
        || !color.as_bytes()[1..].iter().all(u8::is_ascii_hexdigit)
        || color.len() == 9 && !color[7..].eq_ignore_ascii_case("ff")
    {
        return Err("NATIVE_RENDER_MATERIAL_INVALID: opaque color".into());
    }
    if component.enabled {
        for draw in drawables {
            if (binding["alpha"] == "mask"
                || binding.get("normalTexture").is_some()
                || binding.get("metallicRoughnessTexture").is_some())
                && !draw
                    .pointer("/asset/projectPath")
                    .and_then(Value::as_str)
                    .is_some_and(|p| p.to_ascii_lowercase().ends_with(".glb"))
            {
                return Err("NATIVE_RENDER_MATERIAL_MASK_UNAVAILABLE".into());
            }
            draw["materialBinding"] = binding.clone();
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn selected_data_image_references_are_closed_hash_pinned_and_enable_normal_scale() {
        let reference = json!({"id":"image:normal","kind":"image","sourceHash":"a".repeat(64),"projectPath":"assets/normal.png"});
        image(&reference).unwrap();
        let binding = json!({"mode":"pbr","alpha":"opaque","cutoff":0.5,"metallic":0.7,"roughness":0.5,"doubleSided":false,"normalTexture":reference,"metallicRoughnessTexture":reference});
        let params = parameters(&binding).unwrap();
        let mut gpu = crate::gpu_wgpu::drawing::GpuMesh3D::zeroed();
        params.apply(&mut gpu);
        assert_eq!(gpu.material_factors, [1., 0.7, 0.5]);
        for (field, value) in [
            ("kind", json!("mesh")),
            ("sourceHash", json!("broken")),
            ("derivedHash", Value::Null),
            ("projectPath", json!("../escape.png")),
            ("projectPath", json!("C:/escape.png")),
            ("projectPath", json!("assets/normal.svg")),
            ("id", json!("pointer")),
            ("driver", json!(1)),
        ] {
            let mut bad = reference.clone();
            bad[field] = value;
            assert!(image(&bad).is_err(), "{field}");
        }
        for value in [Value::Null, json!("image:normal"), json!({})] {
            let mut bad = binding.clone();
            bad["normalTexture"] = value;
            assert!(parameters(&bad).is_err());
        }
        let mut empty = binding.clone();
        empty.as_object_mut().unwrap().remove("normalTexture");
        empty
            .as_object_mut()
            .unwrap()
            .remove("metallicRoughnessTexture");
        let mut fallback = crate::gpu_wgpu::drawing::GpuMesh3D::zeroed();
        fallback.material_factors[0] = 0.8;
        parameters(&empty).unwrap().apply(&mut fallback);
        assert_eq!(fallback.material_factors[0], 0.8);
    }
    #[test]
    fn selected_material_scalar_descriptor_and_private_gpu_values_are_strict() {
        let binding = json!({"mode":"toon","alpha":"opaque","cutoff":0.5,"metallic":0.3,"roughness":0.7,"doubleSided":true});
        let params = parameters(&binding).unwrap();
        assert!(params.double_sided);
        assert_eq!(params.mode, "toon");
        let mut gpu = crate::gpu_wgpu::drawing::GpuMesh3D::zeroed();
        params.apply(&mut gpu);
        assert_eq!(gpu.toon, [0.5, 0.05, 3.]);
        assert_eq!(gpu.alpha_cutoff, -1.);
        assert_eq!(gpu.material_factors, [0., -1., 0.7]);
        for (field, invalid) in [
            ("mode", json!("fallback")),
            ("alpha", json!("blend")),
            ("metallic", json!(2)),
            ("roughness", json!(-1)),
            ("cutoff", json!(1e300)),
            ("doubleSided", json!(1)),
            ("normalTexture", json!({})),
        ] {
            let mut bad = binding.clone();
            bad[field] = invalid;
            assert!(parameters(&bad).is_err(), "{field}");
        }
        let canonical: Value = serde_json::from_str(include_str!(
            "../../../../schemas/native-material-component.json"
        ))
        .unwrap();
        let mut descriptor = canonical.clone();
        for field in descriptor["fields"].as_array_mut().unwrap() {
            if matches!(
                field["name"].as_str(),
                Some("texture" | "normalTexture" | "metallicRoughnessTexture")
            ) {
                field["constraints"] = json!({"resourceCatalog":[]});
            }
        }
        let mut registry = json!({"components":[descriptor]});
        validate_descriptor(&registry, &BTreeMap::new()).unwrap();
        registry["components"][0]["fields"][1]["constraints"]["maximum"] = json!(2);
        assert!(validate_descriptor(&registry, &BTreeMap::new()).is_err());
    }
    use bytemuck::Zeroable;
}
