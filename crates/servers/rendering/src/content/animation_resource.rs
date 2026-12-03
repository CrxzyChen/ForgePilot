//! Bounded native animation source loading and source-to-mesh evaluation.
#![allow(dead_code)]
use crate::animation_hierarchy::{Binding, Node, skin_palette, world_matrices};
use crate::animation_instance::{Clip, Instance, sample_instance};
use crate::animation_mesh::{BoundMesh, VertexWeights, bind_mesh};
use crate::static_glb::StaticPart;
use serde::Deserialize;
use std::{
    collections::{BTreeMap, BTreeSet},
    path::{Component, Path},
};
/// Untrusted source envelope safety. Project residency is enforced separately after decoding.
pub const SOURCE_SAFETY_BYTES: usize = 64 * 1024 * 1024;
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Skeleton {
    id: String,
    bones: Vec<Node>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Skin {
    id: String,
    skeleton_id: String,
    mesh_resource_id: String,
    mesh_part_id: String,
    binding_mode: Option<String>,
    bind_matrix: [f64; 16],
    bindings: Vec<Binding>,
    vertices: Vec<VertexWeights>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AnimationResource {
    schema_version: String,
    animation_id: String,
    ticks_per_second: u64,
    nodes: Vec<Node>,
    skeletons: Vec<Skeleton>,
    skins: Vec<Skin>,
    #[serde(default, deserialize_with = "present_meshes")]
    meshes: Option<Option<Vec<crate::animation_node_mesh::MeshBinding>>>,
    clips: Vec<Clip>,
}
// Distinguish omitted meshes from explicit null without a second generic JSON tree.
fn present_meshes<'de, D: serde::Deserializer<'de>>(
    de: D,
) -> Result<Option<Option<Vec<crate::animation_node_mesh::MeshBinding>>>, D::Error> {
    Option::<Vec<crate::animation_node_mesh::MeshBinding>>::deserialize(de).map(Some)
}
pub struct BatchPoseSample {
    pub instance_id: String,
    pub clip_id: String,
    pub source_tick: f64,
    pub poses: BTreeMap<String, crate::animation_hierarchy::Pose>,
}
pub struct BatchPoseResult {
    pub samples: Vec<BatchPoseSample>,
    pub unique_samples: usize,
}
impl AnimationResource {
    /// Actual immutable owned capacities. No encoded-byte multiplier or vertex-count estimate.
    pub fn allocation_bytes(&self) -> usize {
        fn nodes(rows: &Vec<Node>) -> usize {
            rows.capacity() * std::mem::size_of::<Node>()
                + rows
                    .iter()
                    .map(|n| n.id.capacity() + n.parent_id.as_ref().map_or(0, String::capacity))
                    .sum::<usize>()
        }
        let mut bytes = std::mem::size_of::<Self>()
            + 2 * std::mem::size_of::<usize>()
            + self.schema_version.capacity()
            + self.animation_id.capacity()
            + nodes(&self.nodes)
            + self.skeletons.capacity() * std::mem::size_of::<Skeleton>()
            + self.skins.capacity() * std::mem::size_of::<Skin>()
            + self.clips.capacity() * std::mem::size_of::<Clip>()
            + self.clips.iter().map(Clip::heap_bytes).sum::<usize>();
        for skeleton in &self.skeletons {
            bytes += skeleton.id.capacity() + nodes(&skeleton.bones);
        }
        for skin in &self.skins {
            bytes += skin.id.capacity()
                + skin.skeleton_id.capacity()
                + skin.mesh_resource_id.capacity()
                + skin.mesh_part_id.capacity()
                + skin.binding_mode.as_ref().map_or(0, String::capacity)
                + skin.bindings.capacity() * std::mem::size_of::<Binding>()
                + skin.bindings.iter().map(Binding::heap_bytes).sum::<usize>()
                + skin.vertices.capacity() * std::mem::size_of::<VertexWeights>()
                + skin
                    .vertices
                    .iter()
                    .map(VertexWeights::heap_bytes)
                    .sum::<usize>();
        }
        if let Some(Some(meshes)) = &self.meshes {
            bytes +=
                meshes.capacity() * std::mem::size_of::<crate::animation_node_mesh::MeshBinding>();
            for mesh in meshes {
                bytes += mesh.id.capacity()
                    + mesh.node_id.capacity()
                    + mesh.mesh_resource_id.capacity()
                    + mesh.mesh_part_id.capacity()
                    + mesh.vertex_ids.capacity() * std::mem::size_of::<String>()
                    + mesh.vertex_ids.iter().map(String::capacity).sum::<usize>();
            }
        }
        bytes
    }
    /// Cold semantic influence packing for committed controller poses; no clip sampling.
    pub fn controller_vertices(
        &self,
        skin_id: &str,
        mesh_id: &str,
        part: &StaticPart,
    ) -> Result<BoundMesh, String> {
        let skin = self
            .skins
            .iter()
            .find(|s| s.id == skin_id && s.mesh_resource_id == mesh_id)
            .ok_or("NATIVE_CONTROLLER_PLAYER_RESOURCE_SKIN_INVALID")?;
        let skeleton = self
            .skeletons
            .iter()
            .find(|s| s.id == skin.skeleton_id)
            .ok_or("NATIVE_CONTROLLER_PLAYER_RESOURCE_SKIN_INVALID")?;
        let identity = [
            1., 0., 0., 0., 0., 1., 0., 0., 0., 0., 1., 0., 0., 0., 0., 1.,
        ];
        let matrices = skeleton
            .bones
            .iter()
            .map(|b| (b.id.clone(), identity))
            .collect();
        bind_mesh(part, &skin.mesh_part_id, &skin.vertices, &matrices)
    }
    /// Per-call reuse only; never dispatch instance side effects or retain borrowed output.
    pub fn sample_playback_batch(
        &self,
        values: &[serde_json::Value],
        tick: u64,
    ) -> Result<BatchPoseResult, String> {
        let pose_count =
            self.nodes.len() + self.skeletons.iter().map(|s| s.bones.len()).sum::<usize>();
        if values.len() > 4096 || pose_count.saturating_mul(values.len()) > 1_000_000 {
            return Err("ANIMATION_BATCH_BUDGET: instance/pose budget exceeded".into());
        }
        if tick > 9_007_199_254_740_991 {
            return Err("ANIMATION_BATCH_TICK: unsafe tick".into());
        }
        let mut ids = BTreeSet::new();
        let mut requests = Vec::with_capacity(values.len());
        for value in values {
            let state: Instance =
                serde_json::from_value(value.clone()).map_err(|e| e.to_string())?;
            if !ids.insert(state.instance_id.clone()) {
                return Err("ANIMATION_BATCH_ID: duplicate instance".into());
            }
            let clip = self
                .clips
                .iter()
                .find(|c| c.id == state.clip_id)
                .ok_or("ANIMATION_BATCH_SOURCE: unknown clip")?;
            let absolute = crate::animation_instance::instance_position(
                &self.animation_id,
                self.ticks_per_second,
                &state,
                clip,
                tick,
            )?;
            let time = if state.looping {
                absolute % clip.duration_ticks
            } else {
                absolute.min(clip.duration_ticks)
            };
            let time = if time == 0.0 { 0.0 } else { time };
            requests.push((state.instance_id, clip, time));
        }
        let bones: Vec<_> = self
            .skeletons
            .iter()
            .flat_map(|s| s.bones.iter().cloned())
            .collect();
        let mut cache = BTreeMap::new();
        let mut samples = Vec::with_capacity(requests.len());
        for (instance_id, clip, time) in requests {
            let key = (clip.id.clone(), time.to_bits());
            if !cache.contains_key(&key) {
                let (_, poses) =
                    crate::animation_instance::sample_clip_at(clip, &self.nodes, &bones, time)?;
                cache.insert(key.clone(), poses);
            }
            samples.push(BatchPoseSample {
                instance_id,
                clip_id: clip.id.clone(),
                source_tick: time,
                poses: cache[&key].clone(),
            });
        }
        Ok(BatchPoseResult {
            unique_samples: cache.len(),
            samples,
        })
    }
    pub fn node_meshes(&self) -> &[crate::animation_node_mesh::MeshBinding] {
        self.meshes
            .as_ref()
            .and_then(Option::as_deref)
            .unwrap_or(&[])
    }
    pub fn node_mesh(
        &self,
        id: &str,
        mesh_id: &str,
    ) -> Result<&crate::animation_node_mesh::MeshBinding, String> {
        self.node_meshes()
            .iter()
            .find(|m| m.id == id && m.mesh_resource_id == mesh_id)
            .ok_or_else(|| "Unknown node mesh binding".into())
    }
    pub fn morph_clips(&self) -> &[Clip] {
        &self.clips
    }
    pub fn morph_clock(&self, state: &Instance, tick: u64) -> Result<f64, String> {
        let clip = self
            .clips
            .iter()
            .find(|c| c.id == state.clip_id)
            .ok_or("Unknown morph clip")?;
        let absolute = crate::animation_instance::instance_position(
            &self.animation_id,
            self.ticks_per_second,
            state,
            clip,
            tick,
        )?;
        Ok(if state.looping {
            absolute % clip.duration_ticks
        } else {
            absolute.min(clip.duration_ticks)
        })
    }
    pub fn constraint_bones(&self, id: &str) -> Result<&[Node], String> {
        self.skeletons
            .iter()
            .find(|s| s.id == id)
            .map(|s| s.bones.as_slice())
            .ok_or_else(|| "Unknown constraint skeleton".into())
    }
    pub fn root_motion_rest(
        &self,
        target: &crate::animation_root_motion::Target,
    ) -> Result<crate::animation_root_motion::Delta, String> {
        let root = if target.kind == "node" {
            self.nodes.iter().find(|n| n.id == target.id)
        } else if target.kind == "bone" {
            self.skeletons
                .iter()
                .flat_map(|s| s.bones.iter())
                .find(|n| n.id == target.id)
        } else {
            None
        };
        let root = root.ok_or("Missing root motion rest pose")?;
        Ok(crate::animation_root_motion::Delta {
            translation: root.pose.translation,
            rotation: root.pose.rotation,
        })
    }
    pub fn consume_root_motion(
        &self,
        playback: &serde_json::Value,
        target: &crate::animation_root_motion::Target,
        actor: crate::animation_root_motion::Delta,
        from: u64,
        to: u64,
    ) -> Result<
        (
            crate::animation_root_motion::Delta,
            BTreeMap<String, crate::animation_hierarchy::Pose>,
        ),
        String,
    > {
        let state: Instance =
            serde_json::from_value(playback.clone()).map_err(|e| e.to_string())?;
        let clip = self
            .clips
            .iter()
            .find(|c| c.id == state.clip_id)
            .ok_or("Root motion clip missing")?;
        let bones: Vec<Node> = self
            .skeletons
            .iter()
            .flat_map(|s| s.bones.iter().cloned())
            .collect();
        crate::animation_root_motion::consume(
            &self.animation_id,
            self.ticks_per_second,
            &state,
            clip,
            &self.nodes,
            &bones,
            target,
            actor,
            from,
            to,
        )
    }

    pub fn root_motion(
        &self,
        playback: &serde_json::Value,
        target: &crate::animation_root_motion::Target,
        from: u64,
        to: u64,
    ) -> Result<crate::animation_root_motion::Delta, String> {
        let state: Instance =
            serde_json::from_value(playback.clone()).map_err(|e| e.to_string())?;
        let clip = self
            .clips
            .iter()
            .find(|c| c.id == state.clip_id)
            .ok_or("Root motion clip missing")?;
        let bones: Vec<Node> = self
            .skeletons
            .iter()
            .flat_map(|s| s.bones.iter().cloned())
            .collect();
        crate::animation_root_motion::sample(
            &self.animation_id,
            self.ticks_per_second,
            &state,
            clip,
            &self.nodes,
            &bones,
            target,
            from,
            to,
        )
    }

    pub fn event_script_metadata(&self) -> serde_json::Value {
        serde_json::json!({"animationId":self.animation_id,"ticksPerSecond":self.ticks_per_second,"clips":self.clips.iter().map(|c|serde_json::json!({"id":c.id,"durationTicks":c.duration_ticks})).collect::<Vec<_>>()})
    }

    pub fn event_set(&self, bytes: &[u8]) -> Result<crate::animation_events::EventSet, String> {
        crate::animation_events::EventSet::parse(bytes, &self.clips)
    }
    pub fn collect_events(
        &self,
        set: &crate::animation_events::EventSet,
        playback: &serde_json::Value,
        from: u64,
        to: u64,
    ) -> Result<Vec<crate::animation_events::Occurrence>, String> {
        let state: crate::animation_instance::Instance =
            serde_json::from_value(playback.clone()).map_err(|e| e.to_string())?;
        set.collect(
            &self.animation_id,
            self.ticks_per_second,
            &state,
            &self.clips,
            from,
            to,
        )
    }
    pub fn socket_skin_space(
        &self,
        skin_id: &str,
        mesh_id: &str,
    ) -> Result<(String, glam::DMat4), String> {
        let skin = self
            .skins
            .iter()
            .find(|s| s.id == skin_id && s.mesh_resource_id == mesh_id)
            .ok_or("Socket skin does not match mesh")?;
        Ok((
            skin.skeleton_id.clone(),
            crate::animation_hierarchy::affine(&skin.bind_matrix)?.inverse(),
        ))
    }
    pub fn socket_skeletons(&self) -> Vec<crate::animation_sockets::Skeleton> {
        self.skeletons
            .iter()
            .map(|s| crate::animation_sockets::Skeleton {
                id: s.id.clone(),
                bones: s.bones.clone(),
            })
            .collect()
    }
    pub fn rest_targets(&self) -> Vec<crate::animation_pose_layers::Target> {
        self.nodes
            .iter()
            .map(|node| crate::animation_pose_layers::Target {
                id: node.id.clone(),
                kind: "node".into(),
                pose: node.pose.clone(),
            })
            .chain(
                self.skeletons
                    .iter()
                    .flat_map(|skeleton| skeleton.bones.iter())
                    .map(|bone| crate::animation_pose_layers::Target {
                        id: bone.id.clone(),
                        kind: "bone".into(),
                        pose: bone.pose.clone(),
                    }),
            )
            .collect()
    }
    pub fn animation_id(&self) -> &str {
        &self.animation_id
    }
    pub fn skin_part_id(&self, id: &str) -> Result<&str, String> {
        self.skins
            .iter()
            .find(|skin| skin.id == id)
            .map(|skin| skin.mesh_part_id.as_str())
            .ok_or_else(|| "Unknown animation skin".into())
    }
    pub fn validate_selected_playback(
        &self,
        state: &Instance,
        skin_id: &str,
        mesh_id: &str,
        tick: u64,
    ) -> Result<(), String> {
        if !self
            .skins
            .iter()
            .any(|skin| skin.id == skin_id && skin.mesh_resource_id == mesh_id)
        {
            return Err("Animation skin targets a different mesh".into());
        }
        self.morph_clock(state, tick)?;
        Ok(())
    }
    pub fn read(root: &Path, path: &str) -> Result<Self, String> {
        let bytes = Self::read_bytes(root, path)?;
        Self::parse(&bytes)
    }
    pub fn read_bytes(root: &Path, path: &str) -> Result<Vec<u8>, String> {
        if !path.starts_with("animations/")
            || !path.ends_with(".animation.json")
            || path.len() > 512
            || path.contains('\\')
            || !path
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"_./-".contains(&b))
            || Path::new(path)
                .components()
                .any(|p| !matches!(p, Component::Normal(_)))
        {
            return Err("Invalid project animation path".into());
        }
        crate::animation_snapshot::read(root, path, SOURCE_SAFETY_BYTES)
    }
    pub fn parse(bytes: &[u8]) -> Result<Self, String> {
        if bytes.len() > SOURCE_SAFETY_BYTES {
            return Err("Animation source byte budget exceeded".into());
        }
        let typed_cost = crate::render_timeline::sum_scope("animation.source-typed");
        let value: Self =
            serde_json::from_slice(bytes).map_err(|e| format!("Invalid animation source: {e}"))?;
        drop(typed_cost);
        Self::validate(value)
    }
    fn validate(value: Self) -> Result<Self, String> {
        let _validation_cost = crate::render_timeline::sum_scope("animation.source-validation");
        if (value.schema_version == "1.3.0" && !matches!(value.meshes, Some(Some(_))))
            || (value.schema_version != "1.3.0" && value.meshes.is_some())
        {
            return Err("Mesh bindings require source 1.3".into());
        }
        if !matches!(
            value.schema_version.as_str(),
            "1.0.0" | "1.1.0" | "1.2.0" | "1.3.0"
        ) || !(1..=48000).contains(&value.ticks_per_second)
            || value.nodes.len() > 4096
            || value.skeletons.len() > 128
            || value.skins.len() > 128
            || value.clips.len() > 1024
        {
            return Err("Unsupported animation version or resource budget".into());
        }
        let mut ids = BTreeSet::new();
        for id in std::iter::once(&value.animation_id)
            .chain(value.nodes.iter().map(|v| &v.id))
            .chain(value.skeletons.iter().map(|v| &v.id))
            .chain(
                value
                    .skeletons
                    .iter()
                    .flat_map(|s| s.bones.iter().map(|b| &b.id)),
            )
            .chain(value.skins.iter().map(|v| &v.id))
            .chain(value.node_meshes().iter().map(|v| &v.id))
            .chain(value.clips.iter().map(|v| &v.id))
        {
            if id.len() > 160 || !id.contains(':') || !ids.insert(id) {
                return Err("Invalid or duplicate animation identity".into());
            }
        }
        world_matrices(&value.nodes, &BTreeMap::new())?;
        for clip in &value.clips {
            if !clip.duration_ticks.is_finite()
                || clip.duration_ticks <= 0.0
                || clip.duration_ticks > 1e9
            {
                return Err("Invalid animation clip duration".into());
            }
            if !matches!(value.schema_version.as_str(), "1.2.0" | "1.3.0") && clip.tracks.is_empty()
            {
                return Err("Empty pose tracks require animation source 1.2".into());
            }
        }
        for skeleton in &value.skeletons {
            world_matrices(&skeleton.bones, &BTreeMap::new())?;
        }
        for skin in &value.skins {
            if !value.skeletons.iter().any(|s| s.id == skin.skeleton_id)
                || (value.schema_version == "1.0.0" && skin.binding_mode.is_some())
                || (value.schema_version != "1.0.0" && skin.binding_mode.is_none())
                || skin
                    .binding_mode
                    .as_deref()
                    .is_some_and(|v| !matches!(v, "rest-pose" | "mesh-to-joint"))
            {
                return Err("Invalid skin binding reference or version".into());
            }
        }
        let meshes = value.node_meshes();
        if meshes.len() > 256
            || meshes.iter().map(|m| m.vertex_ids.len()).sum::<usize>()
                + value.skins.iter().map(|s| s.vertices.len()).sum::<usize>()
                > 1_000_000
        {
            return Err("Mesh binding budget".into());
        }
        let mut parts: BTreeSet<_> = value
            .skins
            .iter()
            .map(|s| (&s.mesh_resource_id, &s.mesh_part_id))
            .collect();
        for mesh in meshes {
            mesh.validate()?;
            if !value.nodes.iter().any(|n| n.id == mesh.node_id)
                || !parts.insert((&mesh.mesh_resource_id, &mesh.mesh_part_id))
            {
                return Err("Unknown mesh node or duplicate bound part".into());
            }
        }
        Ok(value)
    }
    pub fn sample_mesh_transform(
        &self,
        binding_id: &str,
        mesh_id: &str,
        part_id: &str,
        playback: &serde_json::Value,
        tick: u64,
    ) -> Result<[f64; 16], String> {
        self.mesh_pose_transform(
            binding_id,
            mesh_id,
            part_id,
            &self.sample_playback(playback, tick)?,
        )
    }
    pub fn mesh_pose_transform(
        &self,
        binding_id: &str,
        mesh_id: &str,
        part_id: &str,
        poses: &BTreeMap<String, crate::animation_hierarchy::Pose>,
    ) -> Result<[f64; 16], String> {
        let mesh = self
            .node_meshes()
            .iter()
            .find(|m| {
                m.id == binding_id && m.mesh_resource_id == mesh_id && m.mesh_part_id == part_id
            })
            .ok_or("Unknown unskinned mesh binding")?;
        let world = world_matrices(&self.nodes, poses)?;
        let transform = world.get(&mesh.node_id).ok_or("Unknown mesh node")?
            * crate::animation_hierarchy::affine(&mesh.bind_matrix)?;
        if !transform.is_finite() {
            return Err("Mesh transform overflow".into());
        }
        Ok(transform.to_cols_array())
    }
    pub fn clip_ids(&self) -> Vec<&str> {
        self.clips.iter().map(|c| c.id.as_str()).collect()
    }
    pub fn sample_playback(
        &self,
        value: &serde_json::Value,
        tick: u64,
    ) -> Result<BTreeMap<String, crate::animation_hierarchy::Pose>, String> {
        let parse_cost = crate::render_timeline::sum_scope("animation.sample-state-parse");
        let instance: Instance =
            serde_json::from_value(value.clone()).map_err(|e| e.to_string())?;
        drop(parse_cost);
        self.sample_typed(&instance, tick)
    }
    pub fn sample_typed(
        &self,
        instance: &Instance,
        tick: u64,
    ) -> Result<BTreeMap<String, crate::animation_hierarchy::Pose>, String> {
        let clip = self
            .clips
            .iter()
            .find(|c| c.id == instance.clip_id)
            .ok_or("Unknown animation clip")?;
        let bones: Vec<_> = self
            .skeletons
            .iter()
            .flat_map(|s| s.bones.iter().cloned())
            .collect();
        sample_instance(
            &self.animation_id,
            self.ticks_per_second,
            instance,
            clip,
            &self.nodes,
            &bones,
            tick,
        )
        .map(|(_, poses)| poses)
    }
    pub fn sample_machine(
        &self,
        state: &serde_json::Value,
    ) -> Result<BTreeMap<String, crate::animation_hierarchy::Pose>, String> {
        let tick = state["tick"].as_u64().ok_or("Missing machine tick")?;
        if state["transition"].is_null() {
            return self.sample_playback(&state["playback"], tick);
        }
        let blend: crate::animation_instance::Crossfade =
            serde_json::from_value(state["transition"]["blend"].clone())
                .map_err(|e| e.to_string())?;
        let bones: Vec<_> = self
            .skeletons
            .iter()
            .flat_map(|s| s.bones.iter().cloned())
            .collect();
        crate::animation_instance::sample_crossfade(
            &self.animation_id,
            self.ticks_per_second,
            &blend,
            &self.clips,
            &self.nodes,
            &bones,
            tick,
        )
        .map(|(_, poses)| poses)
    }
    pub fn evaluate(
        &self,
        state: &Instance,
        skin_id: &str,
        mesh_id: &str,
        part: &StaticPart,
        tick: u64,
    ) -> Result<BoundMesh, String> {
        let skin = self
            .skins
            .iter()
            .find(|s| s.id == skin_id)
            .ok_or("Unknown animation skin")?;
        if skin.mesh_resource_id != mesh_id {
            return Err("Animation skin targets a different mesh".into());
        }
        let clip = self
            .clips
            .iter()
            .find(|c| c.id == state.clip_id)
            .ok_or("Unknown animation clip")?;
        let all_bones: Vec<_> = self
            .skeletons
            .iter()
            .flat_map(|s| s.bones.iter().cloned())
            .collect();
        let (_, poses) = sample_instance(
            &self.animation_id,
            self.ticks_per_second,
            state,
            clip,
            &self.nodes,
            &all_bones,
            tick,
        )?;
        self.bind_poses(&poses, skin_id, mesh_id, part)
    }
    pub fn bind_poses(
        &self,
        poses: &BTreeMap<String, crate::animation_hierarchy::Pose>,
        skin_id: &str,
        mesh_id: &str,
        part: &StaticPart,
    ) -> Result<BoundMesh, String> {
        self.bind_poses_inner(poses, skin_id, mesh_id, part, None)
    }
    pub fn bind_poses_cached(
        &self,
        poses: &BTreeMap<String, crate::animation_hierarchy::Pose>,
        skin_id: &str,
        mesh_id: &str,
        part: &StaticPart,
        cache: &mut crate::animation_frame_hierarchy::FrameHierarchyCache,
    ) -> Result<BoundMesh, String> {
        self.bind_poses_inner(poses, skin_id, mesh_id, part, Some(cache))
    }
    fn bind_poses_inner(
        &self,
        poses: &BTreeMap<String, crate::animation_hierarchy::Pose>,
        skin_id: &str,
        mesh_id: &str,
        part: &StaticPart,
        cache: Option<&mut crate::animation_frame_hierarchy::FrameHierarchyCache>,
    ) -> Result<BoundMesh, String> {
        let palette = self.pose_palette(poses, skin_id, mesh_id, cache)?;
        let skin = self
            .skins
            .iter()
            .find(|s| s.id == skin_id)
            .ok_or("Unknown animation skin")?;
        bind_mesh(part, &skin.mesh_part_id, &skin.vertices, &palette)
    }
    pub fn pack_skin(
        &self,
        skin_id: &str,
        mesh_id: &str,
        part: &StaticPart,
        matrices: &BTreeMap<String, [f64; 16]>,
    ) -> Result<crate::animation_mesh::PackedSkin, String> {
        let skin = self
            .skins
            .iter()
            .find(|s| s.id == skin_id)
            .ok_or("Unknown animation skin")?;
        if skin.mesh_resource_id != mesh_id {
            return Err("Animation skin targets a different mesh".into());
        }
        crate::animation_mesh::pack_mesh(part, &skin.mesh_part_id, &skin.vertices, matrices)
    }
    pub fn selected_pose_palette(
        source: &std::sync::Arc<crate::animation_selected_resources::Source>,
        poses: &std::sync::Arc<BTreeMap<String, crate::animation_hierarchy::Pose>>,
        skin_id: &str,
        mesh_id: &str,
        cache: &mut crate::animation_frame_hierarchy::FrameHierarchyCache,
    ) -> Result<BTreeMap<String, [f64; 16]>, String> {
        let resource = source.resource();
        let skin = resource
            .skins
            .iter()
            .find(|s| s.id == skin_id)
            .ok_or("Unknown animation skin")?;
        if skin.mesh_resource_id != mesh_id {
            return Err("Animation skin targets a different mesh".into());
        }
        let hierarchy = crate::render_timeline::sum_scope("animation.palette-hierarchy");
        let world = cache.selected_world(source, &skin.skeleton_id, poses)?;
        drop(hierarchy);
        let _compose = crate::render_timeline::sum_scope("animation.palette-compose");
        skin_palette(
            &world,
            &skin.bind_matrix,
            &skin.bindings,
            skin.binding_mode.as_deref().unwrap_or("rest-pose"),
        )
    }
    pub fn pose_palette(
        &self,
        poses: &BTreeMap<String, crate::animation_hierarchy::Pose>,
        skin_id: &str,
        mesh_id: &str,
        cache: Option<&mut crate::animation_frame_hierarchy::FrameHierarchyCache>,
    ) -> Result<BTreeMap<String, [f64; 16]>, String> {
        let skin = self
            .skins
            .iter()
            .find(|s| s.id == skin_id)
            .ok_or("Unknown animation skin")?;
        if skin.mesh_resource_id != mesh_id {
            return Err("Animation skin targets a different mesh".into());
        }
        let skeleton = self
            .skeletons
            .iter()
            .find(|s| s.id == skin.skeleton_id)
            .ok_or("Missing skeleton")?;
        let selection_cost = crate::render_timeline::sum_scope("animation.palette-bone-selection");
        let selected = skeleton
            .bones
            .iter()
            .map(|b| {
                Ok((
                    b.id.clone(),
                    poses.get(&b.id).ok_or("Missing sampled bone")?.clone(),
                ))
            })
            .collect::<Result<BTreeMap<_, _>, String>>()?;
        drop(selection_cost);
        let hierarchy_cost = crate::render_timeline::sum_scope("animation.palette-hierarchy");
        let world = match cache {
            Some(cache) => cache.world(&skeleton.bones, &selected)?,
            None => std::sync::Arc::new(world_matrices(&skeleton.bones, &selected)?),
        };
        drop(hierarchy_cost);
        let _compose_cost = crate::render_timeline::sum_scope("animation.palette-compose");
        skin_palette(
            &world,
            &skin.bind_matrix,
            &skin.bindings,
            skin.binding_mode.as_deref().unwrap_or("rest-pose"),
        )
    }
}

/// Resolve metadata from authored sources for all scenes reachable by the script host.
pub fn attach_script_resources(root: &Path, request: &mut serde_json::Value) -> Result<(), String> {
    use serde_json::{Value, json};
    use sha2::{Digest, Sha256};
    let mut documents = vec![&request["scene"]];
    for key in ["scenes", "prefabs"] {
        if let Some(library) = request[key].as_object() {
            documents.extend(library.values());
        }
    }
    let mut resources = serde_json::Map::new();
    let mut machines = serde_json::Map::new();
    let mut layers = serde_json::Map::new();
    let mut retargets = serde_json::Map::new();
    let mut total = 0usize;
    for document in documents {
        for object in document["objects"].as_array().into_iter().flatten() {
            for component in object["components"].as_array().into_iter().flatten() {
                if component["type"] != "render:mesh3d" {
                    continue;
                }
                let Some(binding) = component.pointer("/data/animation") else {
                    continue;
                };
                let target_path = binding["sourcePath"]
                    .as_str()
                    .ok_or("Invalid animation source path")?;
                let path = if binding["schemaVersion"] == "1.4.0" {
                    let bytes = AnimationResource::read_bytes(root, target_path)?;
                    let target = AnimationResource::parse(&bytes)?;
                    let retarget = crate::animation_retarget_resource::RetargetResource::read(
                        root,
                        &target,
                        &bytes,
                        &binding["retarget"],
                    )?;
                    retarget.sample(
                        &target,
                        binding["skinId"].as_str().ok_or("Missing retarget skin")?,
                        component["data"]["mesh"]
                            .as_str()
                            .ok_or("Missing retarget mesh")?,
                        &binding["state"],
                        binding["state"]["anchorTick"]
                            .as_u64()
                            .ok_or("Missing retarget anchor")?,
                    )?;
                    let key = binding["retarget"]["profilePath"]
                        .as_str()
                        .ok_or("Missing retarget profile")?;
                    let metadata = retarget.script_metadata(target_path);
                    if let Some(prior) = retargets.get(key) {
                        if prior != &metadata {
                            return Err("Conflicting retarget script resource".into());
                        }
                    } else {
                        if retargets.len() >= 128 {
                            return Err("Retarget resource count exceeded".into());
                        }
                        total += serde_json::to_vec(&metadata)
                            .map_err(|e| e.to_string())?
                            .len();
                        if total > 64 * 1024 * 1024 {
                            return Err("Retarget script byte budget exceeded".into());
                        }
                        retargets.insert(key.to_owned(), metadata);
                    }
                    binding["retarget"]["sourcePath"]
                        .as_str()
                        .ok_or("Missing retarget donor")?
                } else {
                    target_path
                };
                if !resources.contains_key(path) {
                    if resources.len() >= 128 {
                        return Err("Animation source count budget exceeded".into());
                    }
                    let bytes = AnimationResource::read_bytes(root, path)?;
                    total += bytes.len();
                    if total > 64 * 1024 * 1024 {
                        return Err("Animation source total byte budget exceeded".into());
                    }
                    let source = AnimationResource::parse(&bytes)?;
                    resources.insert(
                        path.to_owned(),
                        json!({
                            "animationId": source.animation_id,
                            "ticksPerSecond": source.ticks_per_second,
                            "clipIds": source.clips.iter().map(|clip| &clip.id).collect::<Vec<_>>(),
                            "sourceHash": format!("{:x}", Sha256::digest(&bytes)),
                        }),
                    );
                    if !source.node_meshes().is_empty() {
                        let (meshes, manifest_hash) =
                            crate::animation_node_capture::capture(root, &source, &mut total)?;
                        resources.get_mut(path).unwrap()["nodeMeshes"] = meshes;
                        resources.get_mut(path).unwrap()["nodeManifestHash"] = manifest_hash.into();
                    }
                }
                if binding["schemaVersion"] == "1.6.0" {
                    let fields = binding.as_object().ok_or("Invalid node layer binding")?;
                    if fields.len() != 5
                        || ![
                            "schemaVersion",
                            "descriptorPath",
                            "sourcePath",
                            "meshBindingId",
                            "layerStack",
                        ]
                        .iter()
                        .all(|k| fields.contains_key(*k))
                        || binding["descriptorPath"] != Value::Null
                    {
                        return Err("Invalid node layer binding fields".into());
                    }
                    let id = binding["meshBindingId"]
                        .as_str()
                        .ok_or("Missing node layer mesh")?;
                    if resources[path]["nodeMeshes"][id].is_null()
                        || resources[path]["nodeMeshes"][id]["resourceId"]
                            != component["data"]["mesh"]
                    {
                        return Err("Node layer capture identity mismatch".into());
                    }
                }
                if binding["schemaVersion"] == "1.2.0" || binding["schemaVersion"] == "1.6.0" {
                    if binding.get("state").is_some() || binding.get("machine").is_some() {
                        return Err("Invalid layer binding fields".into());
                    }
                    let layer = &binding["layerStack"];
                    let stack_path = layer["path"].as_str().ok_or("Missing layer path")?;
                    let source_hash = layer["sourceHash"]
                        .as_str()
                        .ok_or("Missing layer source hash")?;
                    let stack_hash = layer["stackHash"]
                        .as_str()
                        .ok_or("Missing layer stack hash")?;
                    let resource = crate::animation_layer_resource::LayerResource::read(
                        root,
                        path,
                        source_hash,
                        stack_path,
                        stack_hash,
                    )?;
                    resource.sample_instance(
                        &serde_json::to_vec(&layer["state"]).map_err(|e| e.to_string())?,
                    )?;
                    let entry = json!({"definition":resource.script_definition(),"sourceHash":source_hash,"stackHash":stack_hash});
                    if let Some(prior) = layers.get(stack_path) {
                        if prior != &entry {
                            return Err("Conflicting script layer resources".into());
                        }
                    } else {
                        if layers.len() >= 128 {
                            return Err("Script layer resource count exceeded".into());
                        }
                        total += serde_json::to_vec(&entry).map_err(|e| e.to_string())?.len();
                        if total > 64 * 1024 * 1024 {
                            return Err("Script animation resource byte budget exceeded".into());
                        }
                        layers.insert(stack_path.to_owned(), entry);
                    }
                    continue;
                }
                let playback = if binding["schemaVersion"] == "1.7.0" {
                    &binding["machine"]["state"]["playback"]
                } else {
                    &binding["state"]
                };
                if resources[path]["animationId"] != playback["animationId"] {
                    return Err("Animation binding source identity mismatch".into());
                }
                if binding["schemaVersion"] == "1.5.0" {
                    let id = binding["meshBindingId"]
                        .as_str()
                        .ok_or("Missing node mesh identity")?;
                    if resources[path]["nodeMeshes"][id]["resourceId"] != component["data"]["mesh"]
                        || resources[path]["nodeMeshes"][id].is_null()
                        || !resources[path]["clipIds"]
                            .as_array()
                            .is_some_and(|clips| clips.contains(&binding["state"]["clipId"]))
                    {
                        return Err("Node capture identity mismatch".into());
                    }
                }
                if let Some(machine) = binding.get("machine") {
                    let node_machine = binding["schemaVersion"] == "1.7.0";
                    if !node_machine
                        && (binding["schemaVersion"] != "1.1.0"
                            || machine["checkpoint"]["state"]["playback"] != binding["state"])
                    {
                        return Err("Machine binding version/playback mismatch".into());
                    }
                    let machine_path = machine["path"].as_str().ok_or("Missing machine path")?;
                    let checkpoint = if node_machine {
                        machine
                    } else {
                        &machine["checkpoint"]
                    };
                    let source_hash = checkpoint["sourceHash"]
                        .as_str()
                        .ok_or("Missing machine source hash")?;
                    let machine_hash = checkpoint["machineHash"]
                        .as_str()
                        .ok_or("Missing machine definition hash")?;
                    let resource = if node_machine {
                        let id = binding["meshBindingId"]
                            .as_str()
                            .ok_or("Missing node machine mesh")?;
                        if resources[path]["nodeMeshes"][id].is_null()
                            || resources[path]["nodeMeshes"][id]["resourceId"]
                                != component["data"]["mesh"]
                        {
                            return Err("Node machine capture identity mismatch".into());
                        }
                        crate::animation_machine_resource::MachineResource::read_node(
                            root, binding,
                        )?
                    } else {
                        crate::animation_machine_resource::MachineResource::read(
                            root,
                            path,
                            source_hash,
                            machine_path,
                            machine_hash,
                            &serde_json::to_vec(checkpoint).map_err(|e| e.to_string())?,
                        )?
                    };
                    let entry = json!({"definition":resource.script_definition()?,"sourceHash":source_hash,"machineHash":machine_hash});
                    if let Some(prior) = machines.get(machine_path) {
                        if prior != &entry {
                            return Err("Conflicting script machine resources".into());
                        }
                    } else {
                        if machines.len() >= 128 {
                            return Err("Script machine count budget exceeded".into());
                        }
                        total += serde_json::to_vec(&entry).map_err(|e| e.to_string())?.len();
                        if total > 64 * 1024 * 1024 {
                            return Err("Script animation resource budget exceeded".into());
                        }
                        machines.insert(machine_path.to_owned(), entry);
                    }
                } else if binding["schemaVersion"] == "1.1.0" || binding["schemaVersion"] == "1.7.0"
                {
                    return Err("Missing machine binding definition".into());
                }
            }
        }
    }
    request["animationSources"] = Value::Object(resources);
    request["animationMachines"] = Value::Object(machines);
    request["animationLayers"] = Value::Object(layers);
    request["animationRetargets"] = Value::Object(retargets);
    crate::animation_event_resource::attach_script_events(root, request)?;
    crate::animation_root_resource::attach(root, request)?;
    crate::animation_constraint_resource::attach(root, request)?;
    crate::animation_morph_resource::attach(root, request)?;
    crate::animation_lod::attach(root, request)?;
    crate::animation_bone_lod::attach(root, request)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    #[test]
    #[ignore = "requires generated batch fixture"]
    fn batch_matches_shared_samples() {
        let path =
            std::path::PathBuf::from(std::env::var("AIGAME_ANIMATION_BATCH_FIXTURE").unwrap());
        let fixture: serde_json::Value =
            serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
        let resource =
            super::AnimationResource::parse(&serde_json::to_vec(&fixture["source"]).unwrap())
                .unwrap();
        let states = fixture["states"].as_array().unwrap();
        let tick = fixture["tick"].as_u64().unwrap();
        let mut result = resource.sample_playback_batch(states, tick).unwrap();
        assert_eq!(
            result.unique_samples as u64,
            fixture["expected"]["stats"]["uniqueSamples"]
                .as_u64()
                .unwrap()
        );
        assert_eq!(result.samples.len(), states.len());
        for (index, sample) in result.samples.iter().enumerate() {
            let expected = &fixture["expected"]["samples"][index];
            assert_eq!(sample.instance_id, expected["instanceId"].as_str().unwrap());
            assert_eq!(sample.clip_id, expected["clipId"].as_str().unwrap());
            assert_eq!(sample.source_tick, expected["sourceTick"].as_f64().unwrap());
            let single = resource.sample_playback(&states[index], tick).unwrap();
            assert_eq!(
                sample.poses.len(),
                expected["poses"].as_array().unwrap().len()
            );
            for pose in expected["poses"].as_array().unwrap() {
                let id = pose["id"].as_str().unwrap();
                let actual = &sample.poses[id];
                for (field, values) in [
                    ("translation", actual.translation.as_slice()),
                    ("rotation", actual.rotation.as_slice()),
                    ("scale", actual.scale.as_slice()),
                ] {
                    for (i, value) in values.iter().enumerate() {
                        assert!((value - pose["pose"][field][i].as_f64().unwrap()).abs() < 1e-10);
                    }
                }
                assert_eq!(actual.translation, single[id].translation);
                assert_eq!(actual.rotation, single[id].rotation);
                assert_eq!(actual.scale, single[id].scale);
            }
        }
        let id = result.samples[0].poses.keys().next().unwrap().clone();
        let expected = result.samples[1].poses[&id].translation;
        result.samples[0].poses.get_mut(&id).unwrap().translation[0] = 999.0;
        assert_eq!(result.samples[1].poses[&id].translation, expected);
        assert_eq!(
            resource
                .sample_playback_batch(states, tick)
                .unwrap()
                .samples[0]
                .poses[&id]
                .translation,
            expected
        );
        let mut changed = states.clone();
        changed[0]["anchorTick"] = tick.into();
        changed[0]["positionTick"] = 30.into();
        assert_eq!(
            resource
                .sample_playback_batch(&changed, tick)
                .unwrap()
                .unique_samples,
            3
        );
        assert!(
            resource
                .sample_playback_batch(&[states[0].clone(), states[0].clone()], tick)
                .is_err()
        );
        let mut invalid = states[0].clone();
        invalid["unexpected"] = true.into();
        assert!(resource.sample_playback_batch(&[invalid], tick).is_err());
        let mut invalid = states[0].clone();
        invalid["animationId"] = "animation:wrong".into();
        assert!(resource.sample_playback_batch(&[invalid], tick).is_err());
        assert!(
            resource
                .sample_playback_batch(&vec![states[0].clone(); 4097], tick)
                .is_err()
        );
        assert!(
            resource
                .sample_playback_batch(&[], 9_007_199_254_740_992)
                .is_err()
        );
        assert!(
            resource
                .sample_playback_batch(&[], tick)
                .unwrap()
                .samples
                .is_empty()
        );
        std::fs::write(path.parent().unwrap().join("native-result.json"), serde_json::to_vec_pretty(&serde_json::json!({"passed":true,"instances":states.len(),"uniqueSamples":result.unique_samples,"sharedAndSingleParity":true,"mutationIsolation":true,"controlRegroups":true,"invalidRejected":true})).unwrap()).unwrap();
    }
    #[test]
    fn direct_source_decode_preserves_versions_nulls_and_poses() {
        let source = serde_json::json!({"schemaVersion":"1.2.0","animationId":"animation:neutral","ticksPerSecond":60,
            "nodes":[{"id":"node:root","parentId":null,"pose":{"translation":[0,0,0],"rotation":[0,0,0,1],"scale":[1,1,1]}}],
            "skeletons":[],"skins":[],"clips":[{"id":"clip:move","durationTicks":60,"tracks":[{"id":"track:move","target":{"id":"node:root","kind":"node"},"path":"translation","interpolation":"LINEAR","keys":[{"id":"key:0","tick":0,"value":[0,0,0]},{"id":"key:1","tick":60,"value":[2,0,0]}]}]}]});
        let playback = serde_json::json!({"schemaVersion":"1.0.0","instanceId":"animation-instance:test","animationId":"animation:neutral","clipId":"clip:move","simulationTicksPerSecond":60,"anchorTick":0,"positionTick":0,"speed":{"numerator":1,"denominator":1},"playing":true,"loop":true});
        for version in ["1.0.0", "1.1.0", "1.2.0", "1.3.0"] {
            let mut raw = source.clone();
            raw["schemaVersion"] = version.into();
            if version == "1.3.0" {
                raw["meshes"] = serde_json::json!([]);
            }
            let bytes = serde_json::to_vec(&raw).unwrap();
            let actual = AnimationResource::parse(&bytes).unwrap();
            // Previous valid-input conversion retained only here as a parity oracle.
            let legacy = AnimationResource::validate(
                serde_json::from_value(
                    serde_json::from_slice::<serde_json::Value>(&bytes).unwrap(),
                )
                .unwrap(),
            )
            .unwrap();
            for tick in [0, 1, 30, 59, 60, 91] {
                let a = actual.sample_playback(&playback, tick).unwrap();
                let b = legacy.sample_playback(&playback, tick).unwrap();
                assert_eq!(a["node:root"].translation, b["node:root"].translation);
                assert_eq!(a["node:root"].rotation, b["node:root"].rotation);
                assert_eq!(a["node:root"].scale, b["node:root"].scale);
            }
            raw["meshes"] = serde_json::Value::Null;
            assert_eq!(
                AnimationResource::parse(&serde_json::to_vec(&raw).unwrap())
                    .err()
                    .unwrap(),
                "Mesh bindings require source 1.3"
            );
            raw["meshes"] = serde_json::json!([]);
            assert_eq!(
                AnimationResource::parse(&serde_json::to_vec(&raw).unwrap()).is_ok(),
                version == "1.3.0"
            );
            raw.as_object_mut().unwrap().remove("meshes");
            assert_eq!(
                AnimationResource::parse(&serde_json::to_vec(&raw).unwrap()).is_ok(),
                version != "1.3.0"
            );
        }
        for (field, value) in [
            ("unknown", serde_json::json!(0)),
            ("ticksPerSecond", serde_json::json!(48001)),
            ("schemaVersion", serde_json::json!("9.0.0")),
        ] {
            let mut bad = source.clone();
            bad[field] = value;
            assert!(AnimationResource::parse(&serde_json::to_vec(&bad).unwrap()).is_err());
        }
        let text = serde_json::to_string(&source).unwrap();
        let duplicate = text.replacen("{", "{\"schemaVersion\":\"1.2.0\",", 1);
        assert!(
            AnimationResource::parse(duplicate.as_bytes())
                .err()
                .unwrap()
                .contains("duplicate field")
        );
        let nested = text.replace(
            "\"durationTicks\":60",
            "\"durationTicks\":60,\"durationTicks\":60",
        );
        assert!(
            AnimationResource::parse(nested.as_bytes())
                .err()
                .unwrap()
                .contains("duplicate field")
        );
        assert!(AnimationResource::parse(&vec![b' '; 4 * 1024 * 1024 + 1]).is_err());
    }
    #[test]
    fn morph_clock_source12() {
        let source = serde_json::json!({"schemaVersion":"1.2.0","animationId":"animation:face","ticksPerSecond":60,"nodes":[{"id":"node:face","parentId":null,"pose":{"translation":[1,2,3],"rotation":[0,0,0,1],"scale":[1,1,1]}}],"skeletons":[],"skins":[],"clips":[{"id":"clip:expression","durationTicks":60,"tracks":[]}]});
        let resource =
            super::AnimationResource::parse(&serde_json::to_vec(&source).unwrap()).unwrap();
        let playback = serde_json::json!({"schemaVersion":"1.0.0","instanceId":"animation-instance:face","animationId":"animation:face","clipId":"clip:expression","simulationTicksPerSecond":60,"anchorTick":0,"positionTick":0,"speed":{"numerator":1,"denominator":2},"playing":true,"loop":true});
        for tick in [0, 1, 30, 60, 120, 121] {
            let poses = resource.sample_playback(&playback, tick).unwrap();
            assert_eq!(poses["node:face"].translation, [1.0, 2.0, 3.0]);
        }
        for version in ["1.0.0", "1.1.0", "9.0.0"] {
            let mut invalid = source.clone();
            invalid["schemaVersion"] = version.into();
            assert!(
                super::AnimationResource::parse(&serde_json::to_vec(&invalid).unwrap()).is_err()
            );
        }
        for duration in [0.0, -1.0, 1e9 + 1.0] {
            let mut invalid = source.clone();
            invalid["clips"][0]["durationTicks"] = duration.into();
            assert!(
                super::AnimationResource::parse(&serde_json::to_vec(&invalid).unwrap()).is_err()
            );
        }
    }
    use super::*;
    use serde_json::{Value, json};
    #[test]
    #[ignore = "requires layer script resource fixture"]
    fn attaches_layer_script_resources() {
        let data: Value = serde_json::from_slice(
            &std::fs::read(std::env::var("AIGAME_LAYER_SCRIPT_RESOURCES").unwrap()).unwrap(),
        )
        .unwrap();
        let root = Path::new(data["root"].as_str().unwrap());
        let mut request = data["request"].clone();
        attach_script_resources(root, &mut request).unwrap();
        assert_eq!(request["animationSources"], data["sources"]);
        assert_eq!(request["animationMachines"], data["machines"]);
        assert_eq!(request["animationLayers"], data["layers"]);
        for field in ["sourceHash", "stackHash"] {
            let mut bad = request.clone();
            bad["scene"]["objects"][0]["components"][0]["data"]["animation"]["layerStack"][field] =
                json!("0".repeat(64));
            assert!(attach_script_resources(root, &mut bad).is_err());
        }
    }
}
