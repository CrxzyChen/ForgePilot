//! Registered node meshes captured for device-free script validation.
use crate::animation_resource::AnimationResource;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeMap, BTreeSet},
    path::Path,
};
pub fn capture(
    root: &Path,
    source: &AnimationResource,
    total: &mut usize,
) -> Result<(Value, String), String> {
    let manifest_bytes =
        crate::animation_snapshot::read(root, "assets/asset-manifest.json", 4 * 1024 * 1024)?;
    *total += manifest_bytes.len();
    if *total > 64 * 1024 * 1024 {
        return Err("Node capture byte budget".into());
    }
    let manifest: Value = serde_json::from_slice(&manifest_bytes).map_err(|e| e.to_string())?;
    let assets = manifest["assets"].as_array().ok_or("Missing node assets")?;
    let mut ids = BTreeSet::new();
    if manifest["schemaVersion"] != "1.0.0"
        || assets
            .iter()
            .any(|a| a["id"].as_str().is_none_or(|id| !ids.insert(id)))
    {
        return Err("Invalid node manifest".into());
    }
    let mut models: BTreeMap<String, (String, Value)> = BTreeMap::new();
    let mut result = serde_json::Map::new();
    for binding in source.node_meshes() {
        let asset = assets
            .iter()
            .find(|a| a["id"] == binding.mesh_resource_id)
            .ok_or("Missing node mesh asset")?;
        let origin = &asset["source"];
        if asset["kind"] != "mesh" || asset["status"] != "ready" || origin["type"] != "model-recipe"
        {
            return Err("Invalid node mesh registration".into());
        }
        let path = origin["path"].as_str().ok_or("Missing node model path")?;
        let hash = origin["sourceHash"]
            .as_str()
            .ok_or("Missing node model hash")?;
        if !path.starts_with("models/") || !path.ends_with(".model.json") {
            return Err("Invalid node model path".into());
        }
        if !models.contains_key(path) {
            let bytes = crate::animation_snapshot::read_verified(root, path, hash, 16_000_000)?;
            *total += bytes.len();
            if *total > 64 * 1024 * 1024 {
                return Err("Node capture byte budget".into());
            }
            models.insert(
                path.into(),
                (
                    hash.into(),
                    serde_json::from_slice(&bytes).map_err(|e| e.to_string())?,
                ),
            );
        }
        let (actual_hash, model) = &models[path];
        if actual_hash != hash || model["modelId"] != origin["modelId"] {
            return Err("Node model identity/revision mismatch".into());
        }
        let parts = model["parts"]
            .as_array()
            .ok_or("Missing node model parts")?;
        let selected: Vec<_> = parts
            .iter()
            .filter(|p| p["id"] == binding.mesh_part_id)
            .collect();
        if selected.len() != 1 || selected[0]["geometry"]["kind"] != "controlMesh" {
            return Err("Invalid node model part".into());
        }
        let vertices = selected[0]["geometry"]["mesh"]["vertices"]
            .as_array()
            .ok_or("Missing node vertices")?;
        let ids: BTreeSet<_> = vertices
            .iter()
            .map(|v| v["id"].as_str().ok_or("Invalid node vertex"))
            .collect::<Result<_, _>>()?;
        if ids.len() != vertices.len()
            || ids != binding.vertex_ids.iter().map(String::as_str).collect()
        {
            return Err("Node vertex inventory mismatch".into());
        }
        result.insert(binding.id.clone(),json!({"resourceId":binding.mesh_resource_id,"partId":binding.mesh_part_id,"sourcePath":path,"sourceHash":hash}));
    }
    Ok((
        Value::Object(result),
        format!("{:x}", Sha256::digest(&manifest_bytes)),
    ))
}

#[cfg(test)]
mod tests {
    #[test]
    #[ignore = "requires shared node capture fixture"]
    fn shared_catalog() {
        let path = std::path::PathBuf::from(std::env::var("AIGAME_NODE_CAPTURE_FIXTURE").unwrap());
        let data: serde_json::Value =
            serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
        let root = std::path::Path::new(data["root"].as_str().unwrap());
        let mut request = data["request"].clone();
        crate::animation_resource::attach_script_resources(root, &mut request).unwrap();
        assert_eq!(request["animationSources"], data["resources"]);
        request["scene"]["objects"][0]["components"][1]["data"]["mesh"] = "mesh:wrong".into();
        assert!(crate::animation_resource::attach_script_resources(root, &mut request).is_err());
        let source = data["resources"]
            .as_object()
            .unwrap()
            .values()
            .next()
            .unwrap();
        let model = source["nodeMeshes"]
            .as_object()
            .unwrap()
            .values()
            .next()
            .unwrap();
        let model_path = root.join(model["sourcePath"].as_str().unwrap());
        let bytes = std::fs::read(&model_path).unwrap();
        let mut stale = bytes.clone();
        stale.push(b'\n');
        std::fs::write(&model_path, &stale).unwrap();
        let result =
            crate::animation_resource::attach_script_resources(root, &mut data["request"].clone());
        std::fs::write(model_path, bytes).unwrap();
        assert!(result.is_err());
        std::fs::write(path.parent().unwrap().join("native-capture-result.json"),r#"{"passed":true,"catalogMatches":true,"wrongMeshRejected":true,"staleModelRejected":true}"#).unwrap();
    }
}
