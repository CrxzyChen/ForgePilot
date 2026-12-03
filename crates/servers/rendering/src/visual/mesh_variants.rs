//! Authored static states. No damage rules, world access or runtime fracturing.
use super::draw::{MeshDraw, RenderItem};
use ai_game_core::ComponentData;
use serde_json::{Value, json};
use std::{collections::BTreeMap, sync::Arc};
pub const TYPE: &str = "render:mesh-variants";
const INVALID: &str = "NATIVE_MESH_VARIANTS_INVALID";
#[derive(Debug, Clone)]
pub struct Lease {
    pub key: String,
    pub path: String,
    pub hash: String,
}
pub fn descriptor(d: &Value) -> Result<(), String> {
    let e: Value = serde_json::from_str(include_str!(
        "../../../../../schemas/native-mesh-variants-component.json"
    ))
    .unwrap();
    if d["fields"] != e["fields"] {
        return Err(INVALID.into());
    }
    Ok(())
}
pub fn apply(
    values: &BTreeMap<String, ComponentData>,
    resources: &BTreeMap<String, Value>,
    draws: &mut [Value],
) -> Result<(), String> {
    let rows: Vec<_> = values
        .values()
        .filter(|c| c.component_type.as_deref() == Some(TYPE))
        .collect();
    if rows.is_empty() {
        return Ok(());
    }
    let meshes: Vec<_> = values
        .values()
        .filter(|c| c.component_type.as_deref() == Some("render:mesh3d"))
        .collect();
    if rows.len() != 1
        || meshes.len() != 1
        || values.values().any(|c| {
            c.component_type.as_deref().is_some_and(|t| {
                matches!(t, "render:mesh-lod" | "render:burst3d" | "render:animation")
                    || t.starts_with("animation:")
            })
        })
    {
        return Err(INVALID.into());
    }
    let v = &rows[0].value;
    let m = &meshes[0].value;
    if v.as_object().is_none_or(|v| v.len() != 4)
        || v["version"] != "native-mesh-variants/1"
        || [
            "animation",
            "morph",
            "boneLod",
            "animationLod",
            "constraints",
            "rootMotion",
        ]
        .iter()
        .any(|k| m.get(*k).is_some())
    {
        return Err(INVALID.into());
    }
    let state = match v["state"].as_str() {
        Some("base") => 0,
        Some("altered") => 1,
        Some("broken") => 2,
        _ => return Err(INVALID.into()),
    };
    let refs: Vec<_> = [&m["mesh"], &v["alteredMesh"], &v["brokenMesh"]]
        .into_iter()
        .map(|id| {
            id.as_str()
                .and_then(|id| resources.get(id))
                .cloned()
                .ok_or_else(|| INVALID.to_string())
        })
        .collect::<Result<_, _>>()?;
    // Validate even disabled mesh owners; no dormant invalid resource branch.
    let asset = &refs[if rows[0].enabled { state } else { 0 }];
    let binding = json!({"version":"native-mesh-variants/1","resources":refs});
    leases(&json!({"primitive":"mesh3d","space":"3d","asset":asset,"meshVariants":binding}))?;
    for draw in draws {
        draw["asset"] = asset.clone();
        draw["meshVariants"] = binding.clone();
    }
    Ok(())
}
pub fn leases(draw: &Value) -> Result<Vec<Lease>, String> {
    let Some(v) = draw.get("meshVariants") else {
        return Ok(vec![]);
    };
    if v.as_object().is_none_or(|v| v.len() != 2)
        || v["version"] != "native-mesh-variants/1"
        || draw["primitive"] != "mesh3d"
        || draw["space"] != "3d"
        || ["animation", "burst", "resourceLod"]
            .iter()
            .any(|k| draw.get(*k).is_some())
    {
        return Err(INVALID.into());
    }
    let refs = v["resources"]
        .as_array()
        .filter(|v| v.len() == 3)
        .ok_or(INVALID)?;
    let catalog = crate::native_resources::catalog_admitted(refs, false, false)?;
    if catalog.len() != 3 || !refs.iter().any(|r| draw.get("asset") == Some(r)) {
        return Err(INVALID.into());
    }
    catalog
        .values()
        .map(|r| {
            let path = r["projectPath"].as_str().ok_or(INVALID)?;
            if r["kind"] != "mesh" || !path.to_ascii_lowercase().ends_with(".glb") {
                return Err(INVALID.into());
            }
            let hash = crate::static_mesh_gpu::artifact_hash(Some(r))?.ok_or(INVALID)?;
            Ok(Lease {
                key: crate::static_mesh_gpu::versioned_key(path, &hash)?,
                path: path.into(),
                hash,
            })
        })
        .collect()
}
pub fn dependencies(draw: &Arc<MeshDraw>, output: &mut Vec<RenderItem>) {
    for lease in &draw.variant_meshes {
        if lease.key == draw.cache_key {
            continue;
        }
        let mut resource = (**draw).clone();
        resource.variant_meshes.clear();
        resource.semantic_id = None;
        resource.cache_key = lease.key.clone();
        resource.project_path = Some(lease.path.clone());
        resource.expected_hash = Some(lease.hash.clone());
        output.push(RenderItem::MeshResource(Arc::new(resource)));
    }
}
