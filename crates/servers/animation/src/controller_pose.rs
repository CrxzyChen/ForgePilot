//! Admitted immutable actor pose composition. No host handles, I/O, world or
//! solver mutation; the caller owns source hashes and committed input timing.
use crate::{
    animation_hierarchy::{AdmittedHierarchy, Node, Pose, affine, world_matrices},
    animation_instance::{AdmittedClip, Clip, sample_clip_at},
    animation_pose_layers::{AdmittedOverride, Mask, Target},
    motion_controller::PoseStreams,
};
use glam::{DMat4, DVec3};
use serde::Deserialize;
use std::collections::{BTreeMap, BTreeSet};
const MAX_SAFE: f64 = 9_007_199_254_740_991.0;
mod source_sample_cache;
use source_sample_cache::SourceSampleCache;
mod source_pose_cache;
use source_pose_cache::{SampledSource, SourcePoseCache};
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Definition {
    version: String,
    nodes: Vec<Node>,
    bones: Vec<Node>,
    clips: Vec<Clip>,
    root_bone_id: String,
    mask: Vec<MaskEntry>,
    layer_weight: f64,
    socket: Socket,
}
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct MaskEntry {
    bone_id: String,
    weight: f64,
}
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Socket {
    id: String,
    bone_id: String,
    offset: [f64; 16],
}
#[derive(Debug)]
pub struct PoseProgram {
    source_hash: String,
    nodes: Vec<Node>,
    bones: Vec<Node>,
    clips: BTreeMap<String, AdmittedClip>,
    root_clips: BTreeMap<String, AdmittedClip>,
    root_cycles: BTreeMap<String, DVec3>,
    root_bone_id: String,
    blend_layout: AdmittedOverride,
    upper_layout: AdmittedOverride,
    layer_weight: f64,
    socket: Socket,
    bone_hierarchy: AdmittedHierarchy,
    node_hierarchy: AdmittedHierarchy,
    socket_offset: DMat4,
    source_samples: SourceSampleCache,
    source_poses: SourcePoseCache,
}
#[derive(Debug, Clone, Copy)]
pub struct LayerTime {
    pub absolute_tick: f64,
    pub looping: bool,
}
#[derive(Debug)]
pub struct PreparedPose {
    pub poses: BTreeMap<String, Pose>,
    pub bone_worlds: BTreeMap<String, DMat4>,
    pub node_worlds: BTreeMap<String, DMat4>,
    pub socket_id: String,
    pub socket_world: [f64; 16],
    pub root_delta: [f64; 3],
}
#[derive(Debug)]
pub struct ActorPoseInput<'a> {
    pub instance: &'a str,
    pub streams: &'a PoseStreams,
    pub effective_delta: f64,
    pub layer: Option<LayerTime>,
    pub actor_world: &'a [f64; 16],
}
#[derive(Debug)]
pub struct ConstrainedActorInput<'a> {
    pub pose: ActorPoseInput<'a>,
    pub ik: crate::controller_constraints::IkTarget,
}
fn semantic(value: &str, prefix: &str) -> bool {
    value.len() <= 160
        && value.strip_prefix(prefix).is_some_and(|tail| {
            tail.as_bytes()
                .first()
                .is_some_and(u8::is_ascii_alphanumeric)
                && tail
                    .bytes()
                    .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b"_./-".contains(&b))
        })
}
fn phase(value: f64) -> bool {
    value.is_finite() && (0.0..=MAX_SAFE).contains(&value)
}
fn weight(value: f64) -> bool {
    value.is_finite() && (0.0..=1.0).contains(&value)
}
impl PoseProgram {
    pub fn source_hash(&self) -> &str {
        &self.source_hash
    }
    pub fn parse(bytes: &[u8], verified_resource_hash: &str) -> Result<Self, String> {
        if bytes.len() > 256 * 1024
            || verified_resource_hash.len() != 64
            || !verified_resource_hash
                .bytes()
                .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
        {
            return Err("Controller pose source byte/hash budget".into());
        }
        let d: Definition = serde_json::from_slice(bytes).map_err(|e| e.to_string())?;
        if d.version != "native-controller-pose/1"
            || d.nodes.len() > 128
            || d.bones.len() != 16
            || d.clips.len() != 3
            || !weight(d.layer_weight)
            || !semantic(&d.socket.id, "socket:")
            || !semantic(&d.root_bone_id, "bone:")
        {
            return Err("Controller pose source identity/count/weight".into());
        }
        let ids: BTreeSet<_> = d.bones.iter().map(|b| b.id.as_str()).collect();
        if ids.len() != 16
            || d.bones.iter().any(|b| !semantic(&b.id, "bone:"))
            || d.nodes
                .iter()
                .any(|n| !semantic(&n.id, "node:") || ids.contains(n.id.as_str()))
            || !ids.contains(d.socket.bone_id.as_str())
        {
            return Err("Controller pose bone/node/socket identity".into());
        }
        world_matrices(&d.nodes, &BTreeMap::new())?;
        world_matrices(&d.bones, &BTreeMap::new())?;
        let socket_offset=affine(&d.socket.offset)?;
        let root = d
            .bones
            .iter()
            .find(|b| b.id == d.root_bone_id)
            .ok_or("Unknown controller root bone")?;
        if root.parent_id.is_some() || root.pose.scale != [1.0; 3] {
            return Err("Controller root must be unscaled hierarchy root".into());
        }
        let mask_ids: BTreeSet<_> = d.mask.iter().map(|m| m.bone_id.as_str()).collect();
        if d.mask.len() != 16
            || mask_ids != ids
            || d.mask
                .iter()
                .any(|m| !weight(m.weight) || (m.bone_id == d.root_bone_id && m.weight != 0.0))
        {
            return Err("Controller pose complete mask/root isolation".into());
        }
        let mask: Vec<Mask> = d
            .mask
            .iter()
            .map(|m| {
                serde_json::from_value(
                    serde_json::json!({"id":m.bone_id,"kind":"bone","weight":m.weight}),
                )
                .map_err(|e| e.to_string())
            })
            .collect::<Result<_, _>>()?;
        let mut clips = BTreeMap::new();
        let mut root_cycles = BTreeMap::new();
        let mut root_clips = BTreeMap::new();
        let root_nodes = vec![root.clone()];
        for clip in d.clips {
            if !matches!(clip.id.as_str(), "clip:idle" | "clip:walk" | "clip:attack")
                || !clip.duration_ticks.is_finite()
                || clip.duration_ticks <= 0.0
                || clip.duration_ticks > MAX_SAFE
                || clip.tracks.len() > 32
                || clip
                    .tracks
                    .iter()
                    .any(|t| t.target.id == d.root_bone_id && t.path == "scale")
            {
                return Err("Controller pose clip/root channel budget".into());
            }
            let (_, start) = sample_clip_at(&clip, &d.nodes, &d.bones, 0.0)?;
            let (_, end) = sample_clip_at(&clip, &d.nodes, &d.bones, clip.duration_ticks)?;
            let cycle = DVec3::from_array(end[&d.root_bone_id].translation)
                - DVec3::from_array(start[&d.root_bone_id].translation);
            if !cycle.is_finite() {
                return Err("Controller root cycle overflow".into());
            }
            root_cycles.insert(clip.id.clone(), cycle);
            root_clips.insert(
                clip.id.clone(),
                AdmittedClip::new(Clip {
                    id: clip.id.clone(),
                    duration_ticks: clip.duration_ticks,
                    tracks: clip
                        .tracks
                        .iter()
                        .filter(|t| t.target.id == d.root_bone_id && t.path == "translation")
                        .cloned()
                        .collect(),
                }, &[], &root_nodes)?,
            );
            if clips.insert(clip.id.clone(), AdmittedClip::new(clip, &d.nodes, &d.bones)?).is_some() {
                return Err("Duplicate controller pose clip".into());
            }
        }
        let bone_hierarchy=AdmittedHierarchy::new(d.bones.clone())?;
        let node_hierarchy=AdmittedHierarchy::new(d.nodes.clone())?;
        let rest_targets:Vec<_>=d.bones.iter().chain(&d.nodes).map(|b|Target{id:b.id.clone(),kind:if b.id.starts_with("bone:"){"bone"}else{"node"}.into(),pose:b.pose.clone()}).collect();
        let blend_layout=AdmittedOverride::new(&rest_targets,"layer:tree-blend",None)?;
        let upper_layout=AdmittedOverride::new(&rest_targets,"layer:upper-body",Some(mask))?;
        Ok(Self {
            source_hash: verified_resource_hash.into(),
            nodes: d.nodes,
            bones: d.bones,
            clips,
            root_clips,
            root_cycles,
            root_bone_id: d.root_bone_id,
            blend_layout,
            upper_layout,
            layer_weight: d.layer_weight,
            socket: d.socket,
            bone_hierarchy,
            node_hierarchy,
            socket_offset,
            source_samples: SourceSampleCache::default(),
            source_poses: SourcePoseCache::default(),
        })
    }
    fn clip(&self, id: &str) -> Result<&AdmittedClip, String> {
        self.clips
            .get(id)
            .ok_or_else(|| "Unknown controller pose clip".into())
    }
    fn poses(
        &self,
        id: &str,
        absolute: f64,
        looping: bool,
    ) -> Result<BTreeMap<String, Pose>, String> {
        if !phase(absolute) {
            return Err("Controller pose source phase".into());
        }
        let clip = self.clip(id)?;
        let local = if looping {
            absolute % clip.duration_ticks
        } else {
            absolute.min(clip.duration_ticks)
        };
        self.source_samples.sample(id, clip, local)
    }
    fn targets(&self, id: &str, absolute: f64, looping: bool) -> Result<Vec<Target>, String> {
        let poses = self.poses(id, absolute, looping)?;
        Ok(self
            .bones
            .iter()
            .chain(&self.nodes)
            .map(|b| Target {
                id: b.id.clone(),
                kind: if b.id.starts_with("bone:") {
                    "bone"
                } else {
                    "node"
                }
                .into(),
                pose: poses[&b.id].clone(),
            })
            .collect())
    }
    fn root_interval(
        &self,
        id: &str,
        end: f64,
        delta: f64,
        end_root: DVec3,
    ) -> Result<DVec3, String> {
        if end < delta {
            return Err("Controller root interval precedes clip epoch".into());
        }
        if delta == 0.0 {
            return Ok(DVec3::ZERO);
        }
        let begin = end - delta;
        let clip = &self.root_clips[id];
        let end_cycle = (end / clip.duration_ticks).floor();
        let begin_cycle = (begin / clip.duration_ticks).floor();
        if begin == end || end_cycle > MAX_SAFE || begin_cycle > MAX_SAFE {
            return Err("Controller root interval precision".into());
        }
        // The target/origin end sample is already available. Only sample the
        // root translation at the interval start, never another full skeleton.
        let (_, start) = clip.sample(begin % clip.duration_ticks)?;
        let result = end_root - DVec3::from_array(start[&self.root_bone_id].translation)
            + self.root_cycles[id] * ((end_cycle as u64 - begin_cycle as u64) as f64);
        if !result.is_finite() {
            return Err("Controller root delta overflow".into());
        }
        Ok(result)
    }
    fn stream(&self, id: &str, end: f64, delta: f64) -> Result<(Vec<Target>, DVec3), String> {
        let poses = self.poses(id, end, true)?;
        let root = self.root_interval(
            id,
            end,
            delta,
            DVec3::from_array(poses[&self.root_bone_id].translation),
        )?;
        let targets = self
            .bones
            .iter()
            .chain(&self.nodes)
            .map(|b| Target {
                id: b.id.clone(),
                kind: if b.id.starts_with("bone:") {
                    "bone"
                } else {
                    "node"
                }
                .into(),
                pose: poses[&b.id].clone(),
            })
            .collect();
        Ok((targets, root))
    }
    /// Simulation consumes only a root channel. Full poses, sockets and GPU
    /// palettes remain presentation work and are not sampled by this port.
    pub fn sample_root_delta(
        &self,
        streams: &PoseStreams,
        effective_delta: f64,
    ) -> Result<[f64; 3], String> {
        if !effective_delta.is_finite() || !(0.0..=16.0).contains(&effective_delta) {
            return Err("Controller root effective delta".into());
        }
        let interval = |id: &str, end: f64| {
            if !phase(end) {
                return Err("Controller root source phase".into());
            }
            let clip = self
                .root_clips
                .get(id)
                .ok_or("Unknown controller root clip")?;
            let (_, poses) = clip.sample(end % clip.duration_ticks)?;
            self.root_interval(
                id,
                end,
                effective_delta,
                DVec3::from_array(poses[&self.root_bone_id].translation),
            )
        };
        let target = interval(&streams.target_clip, streams.target_phase)?;
        let root = if let Some((id, phase, blend)) = &streams.origin {
            if !weight(*blend) {
                return Err("Controller root crossfade weight".into());
            }
            interval(id, *phase)?.lerp(target, *blend)
        } else {
            target
        };
        Ok([root.x, 0.0, root.z])
    }
    pub fn sample(
        &self,
        streams: &PoseStreams,
        effective_delta: f64,
        layer: Option<LayerTime>,
        actor_world: &[f64; 16],
    ) -> Result<PreparedPose, String> {
        self.sample_impl(streams, effective_delta, layer, actor_world, None)
    }
    pub fn sample_constrained(
        &self,
        streams: &PoseStreams,
        effective_delta: f64,
        layer: Option<LayerTime>,
        actor_world: &[f64; 16],
        profile: &crate::controller_constraints::ConstraintProgram,
        ik: crate::controller_constraints::IkTarget,
    ) -> Result<PreparedPose, String> {
        self.sample_impl(
            streams,
            effective_delta,
            layer,
            actor_world,
            Some((profile, ik)),
        )
    }
    fn sample_impl(
        &self,
        streams: &PoseStreams,
        effective_delta: f64,
        layer: Option<LayerTime>,
        actor_world: &[f64; 16],
        constraints: Option<(
            &crate::controller_constraints::ConstraintProgram,
            crate::controller_constraints::IkTarget,
        )>,
    ) -> Result<PreparedPose, String> {
        if !effective_delta.is_finite() || !(0.0..=16.0).contains(&effective_delta) {
            return Err("Controller pose effective delta".into());
        }
        let actor = affine(actor_world)?;
        let cached = self.source_poses.get(streams, effective_delta, layer)?;
        let (mut poses, root, cached_nodes, retained_poses) = if let Some(source) = cached {
            (source.poses, source.root, Some(source.node_worlds), None)
        } else {
            let (target, target_root) =
                self.stream(&streams.target_clip, streams.target_phase, effective_delta)?;
            let (mut final_targets, root) = if let Some((id, phase, blend)) = &streams.origin {
                if !weight(*blend) {
                    return Err("Controller pose crossfade weight".into());
                }
                let (origin, origin_root) = self.stream(id, *phase, effective_delta)?;
                let root = origin_root.lerp(target_root, *blend);
                (
                    self.blend_layout.compose(&origin, &target, *blend)?,
                    root,
                )
            } else {
                (target, target_root)
            };
            if let Some(time) = layer {
                final_targets = self.upper_layout.compose(&final_targets,
                    &self.targets("clip:attack", time.absolute_tick, time.looping)?,self.layer_weight)?;
            }
            let mut poses: BTreeMap<_, _> = final_targets.into_iter().map(|t| (t.id, t.pose)).collect();
            let root_rest = &self
                .bones
                .iter()
                .find(|b| b.id == self.root_bone_id)
                .ok_or("Missing admitted root")?
                .pose;
            let root_pose = poses
                .get_mut(&self.root_bone_id)
                .ok_or("Missing sampled root")?;
            root_pose.translation[0] = root_rest.translation[0];
            root_pose.translation[2] = root_rest.translation[2];
            // Constraints preserve non-bone entries. Keep only the source poses;
            // actor IK and retargeting below still run for every sample.
            let retained = poses.clone();
            (poses, root, None, Some(retained))
        };
        let (bones, socket_bone) = if let Some((profile, ik)) = constraints {
            poses = profile.apply_owned(&self.source_hash, &self.bones, poses, ik)?;
            (
                profile.receiver_bones(),
                profile.receiver_for_source(&self.socket.bone_id)?,
            )
        } else {
            (self.bones.as_slice(), self.socket.bone_id.as_str())
        };
        let bone_poses = bones
            .iter()
            .map(|b| (b.id.clone(), poses[&b.id].clone()))
            .collect();
        let bone_worlds = if let Some((profile,_))=constraints {profile.receiver_worlds(&bone_poses)?} else {self.bone_hierarchy.matrices(&bone_poses)?};
        let node_worlds = if let Some(nodes) = cached_nodes { nodes } else {
            let node_poses = self.nodes.iter().map(|n| (n.id.clone(), poses[&n.id].clone())).collect();
            self.node_hierarchy.matrices(&node_poses)?
        };
        let socket = actor * bone_worlds[socket_bone] * self.socket_offset;
        if !socket.is_finite() || !root.is_finite() {
            return Err("Controller pose affine/root overflow".into());
        }
        if let Some(poses) = retained_poses {
            self.source_poses.insert(streams, effective_delta, layer,
                SampledSource { poses, root, node_worlds: node_worlds.clone() })?;
        }
        Ok(PreparedPose {
            poses,
            bone_worlds,
            node_worlds,
            socket_id: self.socket.id.clone(),
            socket_world: socket.to_cols_array(),
            root_delta: [root.x, 0.0, root.z],
        })
    }
    pub fn prepare_constrained_batch(
        &self,
        profile: &crate::controller_constraints::ConstraintProgram,
        actors: &[ConstrainedActorInput<'_>],
    ) -> Result<Vec<PreparedPose>, String> {
        if actors.len() > 32 {
            return Err("Controller constrained pose actor budget".into());
        }
        let mut ids = BTreeSet::new();
        actors
            .iter()
            .map(|a| {
                if !semantic(a.pose.instance, "animation-instance:") || !ids.insert(a.pose.instance)
                {
                    return Err("Controller constrained pose invalid/duplicate actor".into());
                }
                self.sample_constrained(
                    a.pose.streams,
                    a.pose.effective_delta,
                    a.pose.layer,
                    a.pose.actor_world,
                    profile,
                    a.ik,
                )
                .map_err(|e| format!("{}: {e}", a.pose.instance))
            })
            .collect()
    }
    pub fn prepare_batch(
        &self,
        actors: &[ActorPoseInput<'_>],
    ) -> Result<Vec<PreparedPose>, String> {
        if actors.len() > 32 {
            return Err("Controller pose actor budget".into());
        }
        let mut ids = BTreeSet::new();
        actors
            .iter()
            .map(|a| {
                if !semantic(a.instance, "animation-instance:") || !ids.insert(a.instance) {
                    return Err("Controller pose invalid/duplicate actor".into());
                }
                self.sample(a.streams, a.effective_delta, a.layer, a.actor_world)
                    .map_err(|e| format!("{}: {e}", a.instance))
            })
            .collect()
    }
}
#[cfg(test)]
mod tests;
