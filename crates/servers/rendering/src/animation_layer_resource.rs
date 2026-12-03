//! Revision-paired layer stack/source resource shared by native sampling and drawing.
#![allow(dead_code)]
use crate::animation_hierarchy::Pose;
use crate::animation_layer_stack::Stack;
use crate::animation_pose_layers::Target;
use crate::animation_resource::AnimationResource;
use sha2::{Digest, Sha256};
use std::{collections::BTreeMap, path::Path, sync::Arc};

pub struct LayerResource {
    source: Arc<AnimationResource>,
    stack: Stack,
    definition: serde_json::Value,
}

#[cfg(test)]
#[path = "gpu_wgpu/tests/animation_layer_resource.rs"]
mod tests;
impl LayerResource {
    pub fn script_definition(&self) -> serde_json::Value {
        self.definition.clone()
    }
    pub fn read(
        root: &Path,
        source_path: &str,
        source_hash: &str,
        stack_path: &str,
        stack_hash: &str,
    ) -> Result<Self, String> {
        Self::read_inner(root, source_path, source_hash, stack_path, stack_hash, None)
    }
    pub fn read_cached(
        root: &Path,
        source_path: &str,
        source_hash: &str,
        stack_path: &str,
        stack_hash: &str,
        frame: &mut crate::animation_frame_batch::FramePoseCache,
        cache: &mut ai_game_resources::source_cache::SourceCache<
            crate::content::animation_resource::AnimationResource,
        >,
    ) -> Result<Self, String> {
        Self::read_inner(
            root,
            source_path,
            source_hash,
            stack_path,
            stack_hash,
            Some((frame, cache)),
        )
    }
    fn read_inner(
        root: &Path,
        source_path: &str,
        source_hash: &str,
        stack_path: &str,
        stack_hash: &str,
        cache: Option<(
            &mut crate::animation_frame_batch::FramePoseCache,
            &mut ai_game_resources::source_cache::SourceCache<
                crate::content::animation_resource::AnimationResource,
            >,
        )>,
    ) -> Result<Self, String> {
        let bytes = AnimationResource::read_bytes(root, source_path)?;
        if format!("{:x}", Sha256::digest(&bytes)) != source_hash {
            return Err("Animation source revision changed".into());
        }
        let source = match cache {
            Some((frame, cache)) => frame.resident_source(&bytes, cache)?,
            None => Arc::new(AnimationResource::parse(&bytes)?),
        };
        let leaf = stack_path
            .strip_prefix("animations/layers/")
            .and_then(|path| path.strip_suffix(".layers.json"))
            .ok_or("Invalid layer stack path")?;
        if stack_path.len() > 240
            || leaf.is_empty()
            || !leaf.as_bytes()[0].is_ascii_alphanumeric()
            || !leaf
                .bytes()
                .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || b"_-".contains(&c))
        {
            return Err("Invalid layer stack path".into());
        }
        // Join the same bounded dependency inventory verified before frame submission.
        let bytes = crate::animation_snapshot::read(root, stack_path, 4 * 1024 * 1024)
            .map_err(|error| format!("{error} (layer stack limit: 4 MiB)"))?;
        if format!("{:x}", Sha256::digest(&bytes)) != stack_hash {
            return Err("Layer stack revision changed".into());
        }
        let value: serde_json::Value = serde_json::from_slice(&bytes).map_err(|e| e.to_string())?;
        for layer in value["layers"]
            .as_array()
            .ok_or("Missing layer collection")?
        {
            if layer.get("mask").is_none() {
                return Err("Missing layer mask".into());
            }
        }
        let stack = serde_json::from_value(value.clone()).map_err(|e| e.to_string())?;
        Ok(Self {
            source,
            stack,
            definition: value,
        })
    }
    pub fn sample(
        &self,
        tick: u64,
        parameters: &BTreeMap<String, f64>,
    ) -> Result<Vec<Target>, String> {
        let rest = self.source.rest_targets();
        self.stack.sample(parameters, &rest, |value| {
            let poses = self.source.sample_playback(value, tick)?;
            rest.iter()
                .map(|target| {
                    Ok(Target {
                        id: target.id.clone(),
                        kind: target.kind.clone(),
                        pose: poses.get(&target.id).ok_or("Missing layer target")?.clone(),
                    })
                })
                .collect()
        })
    }
    pub fn sample_instance(&self, state: &[u8]) -> Result<Vec<Target>, String> {
        crate::animation_layer_instance::sample(&self.source, &self.definition, state)
    }
    pub fn evaluate_instance(
        &self,
        state: &[u8],
        skin_id: &str,
        mesh_id: &str,
        part: &crate::static_glb::StaticPart,
    ) -> Result<crate::animation_mesh::BoundMesh, String> {
        let poses = self
            .sample_instance(state)?
            .into_iter()
            .map(|target| (target.id, target.pose))
            .collect();
        self.source.bind_poses(&poses, skin_id, mesh_id, part)
    }
    pub fn evaluate(
        &self,
        tick: u64,
        parameters: &BTreeMap<String, f64>,
        skin_id: &str,
        mesh_id: &str,
        part: &crate::static_glb::StaticPart,
    ) -> Result<crate::animation_mesh::BoundMesh, String> {
        let poses: BTreeMap<String, Pose> = self
            .sample(tick, parameters)?
            .into_iter()
            .map(|target| (target.id, target.pose))
            .collect();
        self.source.bind_poses(&poses, skin_id, mesh_id, part)
    }
}
