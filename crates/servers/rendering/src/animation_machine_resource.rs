//! Jointly admitted source, definition and resumable machine instance.
#![allow(dead_code)]
use crate::animation_hierarchy::Pose;
use crate::animation_machine::{Machine, step_machine};
use crate::animation_resource::AnimationResource;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{collections::BTreeMap, path::Path, sync::Arc};
pub struct MachineResource {
    source: Arc<AnimationResource>,
    machine: Machine,
    state: Value,
    source_hash: String,
    machine_hash: String,
}
impl MachineResource {
    /// Node bindings contain the complete checkpoint without a duplicate playback.
    pub fn read_node(root: &Path, binding: &Value) -> Result<Self, String> {
        Self::read_node_inner(root, binding, None)
    }
    pub fn read_node_cached(
        root: &Path,
        binding: &Value,
        frame: &mut crate::animation_frame_batch::FramePoseCache,
        cache: &mut ai_game_resources::source_cache::SourceCache<
            crate::content::animation_resource::AnimationResource,
        >,
    ) -> Result<Self, String> {
        Self::read_node_inner(root, binding, Some((frame, cache)))
    }
    fn read_node_inner(
        root: &Path,
        binding: &Value,
        cache: Option<(
            &mut crate::animation_frame_batch::FramePoseCache,
            &mut ai_game_resources::source_cache::SourceCache<
                crate::content::animation_resource::AnimationResource,
            >,
        )>,
    ) -> Result<Self, String> {
        let fields = binding.as_object().ok_or("Invalid node machine binding")?;
        if binding["schemaVersion"] != "1.7.0"
            || binding["descriptorPath"] != Value::Null
            || fields.len() != 5
            || ![
                "schemaVersion",
                "descriptorPath",
                "sourcePath",
                "meshBindingId",
                "machine",
            ]
            .iter()
            .all(|k| fields.contains_key(*k))
        {
            return Err("Invalid node machine binding fields".into());
        }
        let m = &binding["machine"];
        if m.as_object().is_none_or(|v| {
            v.len() != 4
                || !["path", "sourceHash", "machineHash", "state"]
                    .iter()
                    .all(|k| v.contains_key(*k))
        }) {
            return Err("Invalid node machine resource fields".into());
        }
        let checkpoint =
            json!({"sourceHash":m["sourceHash"],"machineHash":m["machineHash"],"state":m["state"]});
        Self::read_inner(
            root,
            binding["sourcePath"]
                .as_str()
                .ok_or("Missing node source")?,
            m["sourceHash"].as_str().ok_or("Missing node source hash")?,
            m["path"].as_str().ok_or("Missing node machine path")?,
            m["machineHash"]
                .as_str()
                .ok_or("Missing node machine hash")?,
            &serde_json::to_vec(&checkpoint).map_err(|e| e.to_string())?,
            cache,
        )
    }
    pub fn read(
        root: &Path,
        source_path: &str,
        source_hash: &str,
        machine_path: &str,
        machine_hash: &str,
        checkpoint: &[u8],
    ) -> Result<Self, String> {
        Self::read_inner(
            root,
            source_path,
            source_hash,
            machine_path,
            machine_hash,
            checkpoint,
            None,
        )
    }
    fn read_inner(
        root: &Path,
        source_path: &str,
        source_hash: &str,
        machine_path: &str,
        machine_hash: &str,
        checkpoint: &[u8],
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
        let machine = Machine::read(root, machine_path, machine_hash, &source.clip_ids())?;
        let state =
            machine.restore_checkpoint(checkpoint, machine_hash, source_hash, |value, tick| {
                source.sample_playback(value, tick).map(|_| ())
            })?;
        Ok(Self {
            source,
            machine,
            state,
            source_hash: source_hash.into(),
            machine_hash: machine_hash.into(),
        })
    }
    pub fn advance(&mut self, tick: u64, parameters: &Value) -> Result<(), String> {
        let next = step_machine(&self.machine, &self.state, tick, parameters)?;
        // Reject invalid sampling before committing any runtime state.
        self.source.sample_machine(&next)?;
        self.state = next;
        Ok(())
    }
    pub fn sample(&self) -> Result<BTreeMap<String, Pose>, String> {
        self.source.sample_machine(&self.state)
    }
    pub fn evaluate(
        &self,
        skin_id: &str,
        mesh_id: &str,
        part: &crate::static_glb::StaticPart,
    ) -> Result<crate::animation_mesh::BoundMesh, String> {
        self.source
            .bind_poses(&self.sample()?, skin_id, mesh_id, part)
    }
    pub fn checkpoint(&self) -> Value {
        json!({"sourceHash":self.source_hash,"machineHash":self.machine_hash,"state":self.state})
    }
    pub fn script_definition(&self) -> Result<Value, String> {
        serde_json::to_value(&self.machine).map_err(|error| error.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    #[ignore = "requires published mesh machine fixture"]
    fn binds_published_machine_mesh() {
        let data: Value = serde_json::from_slice(
            &std::fs::read(std::env::var("AIGAME_MACHINE_MESH_FIXTURE").unwrap()).unwrap(),
        )
        .unwrap();
        let root = Path::new(data["root"].as_str().unwrap());
        let model = crate::static_glb::decode(
            &std::fs::read(root.join(data["meshPath"].as_str().unwrap())).unwrap(),
        )
        .unwrap();
        for case in data["cases"].as_array().unwrap() {
            let bytes = serde_json::to_vec(&case["checkpoint"]).unwrap();
            if !case["previousCheckpoint"].is_null() {
                let mut advanced = MachineResource::read(
                    root,
                    data["sourcePath"].as_str().unwrap(),
                    data["sourceHash"].as_str().unwrap(),
                    data["machinePath"].as_str().unwrap(),
                    data["machineHash"].as_str().unwrap(),
                    &serde_json::to_vec(&case["previousCheckpoint"]).unwrap(),
                )
                .unwrap();
                advanced
                    .advance(
                        case["checkpoint"]["state"]["tick"].as_u64().unwrap(),
                        &case["parameters"],
                    )
                    .unwrap();
                assert_eq!(advanced.checkpoint(), case["checkpoint"]);
            }
            let resource = MachineResource::read(
                root,
                data["sourcePath"].as_str().unwrap(),
                data["sourceHash"].as_str().unwrap(),
                data["machinePath"].as_str().unwrap(),
                data["machineHash"].as_str().unwrap(),
                &bytes,
            )
            .unwrap();
            let part = model
                .parts
                .iter()
                .find(|p| {
                    p.vertex_mapping
                        .as_ref()
                        .is_some_and(|m| m.source_part_id == data["partId"].as_str().unwrap())
                })
                .unwrap();
            let bound = resource
                .evaluate(
                    data["skinId"].as_str().unwrap(),
                    data["meshId"].as_str().unwrap(),
                    part,
                )
                .unwrap();
            assert_eq!(bound.vertices.len(), part.vertices.len());
            for (id, matrix) in bound.bone_ids.iter().zip(&bound.palette) {
                for (i, v) in matrix.iter().enumerate() {
                    assert!(
                        (f64::from(*v) - case["palette"][id][i].as_f64().unwrap()).abs() < 2e-6
                    );
                }
            }
            assert!(
                resource
                    .evaluate(data["skinId"].as_str().unwrap(), "mesh:wrong", part)
                    .is_err()
            );
        }
    }
}
