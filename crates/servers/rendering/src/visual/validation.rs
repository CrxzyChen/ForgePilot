//! Domain-owned implementation extracted from the former application root.
use crate::content::image::decode_sprite_image;
use crate::{static_mesh_gpu, static_texture_source};
use serde_json::Value;
use std::collections::BTreeSet;
use std::path::Path;
pub fn validate_snapshot_images(snapshot: &Value, asset_root: &Path) -> Result<usize, String> {
    let mut versions = BTreeSet::new();
    for drawable in snapshot
        .pointer("/payload/drawables")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
    {
        let image = matches!(
            drawable.get("primitive").and_then(Value::as_str),
            Some("sprite2d" | "ui-image")
        );
        for asset in [
            if image { drawable.get("asset") } else { None },
            drawable.get("texture"),
        ]
        .into_iter()
        .flatten()
        {
            if let Some(path) = asset.get("projectPath").and_then(Value::as_str) {
                versions.insert((
                    path.to_owned(),
                    static_mesh_gpu::artifact_hash(Some(asset))?,
                ));
            }
        }
    }
    for (path, hash) in &versions {
        let source = static_texture_source::read(path, asset_root, hash.as_deref())?;
        decode_sprite_image(&source, &asset_root.join(path))?;
    }
    Ok(versions.len())
}

pub fn validate_snapshot_meshes(snapshot: &Value, asset_root: &Path) -> Result<usize, String> {
    let mut versions = BTreeSet::new();
    for drawable in snapshot
        .pointer("/payload/drawables")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
    {
        if drawable.get("primitive").and_then(Value::as_str) != Some("mesh3d") {
            continue;
        }
        if let Some(path) = drawable
            .pointer("/asset/projectPath")
            .and_then(Value::as_str)
        {
            versions.insert((
                path.to_owned(),
                static_mesh_gpu::artifact_hash(drawable.get("asset"))?,
            ));
        }
    }
    for (path, hash) in &versions {
        static_mesh_gpu::read_model(path, asset_root, hash.as_deref()).map_err(|error| {
            let animated_hash_failure = error.contains("RESOURCE_CONTENT_HASH_MISMATCH")
                && snapshot
                    .pointer("/payload/drawables")
                    .and_then(Value::as_array)
                    .is_some_and(|drawables| {
                        drawables.iter().any(|drawable| {
                            drawable.get("primitive").and_then(Value::as_str) == Some("mesh3d")
                                && drawable
                                    .get("animation")
                                    .is_some_and(|value| !value.is_null())
                                && drawable
                                    .pointer("/asset/projectPath")
                                    .and_then(Value::as_str)
                                    == Some(path.as_str())
                                && static_mesh_gpu::artifact_hash(drawable.get("asset"))
                                    .is_ok_and(|value| value == *hash)
                        })
                    });
            if animated_hash_failure {
                format!("{error} (Published animation mesh changed; refresh runtime snapshot)")
            } else {
                error
            }
        })?;
    }
    Ok(versions.len())
}

pub fn validate_snapshot_resource_references(snapshot: &Value) -> Result<(), String> {
    for drawable in snapshot
        .pointer("/payload/drawables")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
    {
        if let Some(issue) = drawable
            .get("resourceIssue")
            .filter(|issue| !issue.is_null())
        {
            return Err(format!(
                "RUNTIME_RESOURCE_REFERENCE_INVALID: object={} issue={issue}",
                drawable.get("objectId").unwrap_or(&Value::Null)
            ));
        }
    }
    Ok(())
}
