//! Cold, source-bound presentation profile. No runtime/SDK capability admission.
use crate::{
    animation_hierarchy::{Node, Pose, world_matrices},
    animation_ik::{self, Constraint},
    animation_retarget::{self, Mapping},
};
use serde::Deserialize;
use std::collections::{BTreeMap, BTreeSet};

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Definition {
    version: String,
    pose_source_hash: String,
    source_bones: Vec<Node>,
    receiver_bones: Vec<Node>,
    mapping: Vec<Mapping>,
    ik: Constraint,
}
#[derive(Debug)]
pub struct ConstraintProgram {
    profile_hash: String,
    definition: Definition,
    source_to_receiver: BTreeMap<String, String>,
    retarget: animation_retarget::AdmittedRetarget,
    receiver_hierarchy: crate::animation_hierarchy::AdmittedHierarchy,
}
#[derive(Debug, Clone, Copy)]
pub struct IkTarget {
    pub target: [f64; 3],
    pub pole: [f64; 3],
    pub weight: f64,
}
fn hash(value: &str) -> bool {
    value.len() == 64
        && value
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}
fn semantic(value: &str) -> bool {
    value.len() <= 160
        && value.strip_prefix("bone:").is_some_and(|tail| {
            tail.as_bytes()
                .first()
                .is_some_and(u8::is_ascii_alphanumeric)
                && tail
                    .bytes()
                    .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b"_./-".contains(&b))
        })
}
fn same_node(a: &Node, b: &Node) -> bool {
    a.id == b.id
        && a.parent_id == b.parent_id
        && a.pose.translation == b.pose.translation
        && a.pose.rotation == b.pose.rotation
        && a.pose.scale == b.pose.scale
}
impl ConstraintProgram {
    pub fn parse(bytes: &[u8], verified_profile_hash: &str) -> Result<Self, String> {
        if bytes.len() > 256 * 1024 || !hash(verified_profile_hash) {
            return Err("Controller constraint byte/hash budget".into());
        }
        let d: Definition = serde_json::from_slice(bytes).map_err(|e| e.to_string())?;
        if d.version != "native-controller-constraints/1"
            || !hash(&d.pose_source_hash)
            || d.source_bones.len() != 16
            || d.receiver_bones.len() != 16
            || d.mapping.len() != 16
            || d.source_bones
                .iter()
                .chain(&d.receiver_bones)
                .any(|b| !semantic(&b.id))
        {
            return Err("Controller constraint identity/count".into());
        }
        let source: BTreeSet<_> = d.source_bones.iter().map(|b| b.id.as_str()).collect();
        let receiver: BTreeSet<_> = d.receiver_bones.iter().map(|b| b.id.as_str()).collect();
        if source.len() != 16
            || receiver.len() != 16
            || d.mapping
                .iter()
                .map(|m| m.source_bone_id.as_str())
                .collect::<BTreeSet<_>>()
                != source
            || d.mapping
                .iter()
                .map(|m| m.target_bone_id.as_str())
                .collect::<BTreeSet<_>>()
                != receiver
        {
            return Err("Controller constraint complete explicit mapping".into());
        }
        world_matrices(&d.source_bones, &BTreeMap::new())?;
        world_matrices(&d.receiver_bones, &BTreeMap::new())?;
        let rest = animation_retarget::retarget(
            &d.source_bones,
            &d.receiver_bones,
            &BTreeMap::new(),
            &d.mapping,
        )?;
        animation_ik::solve_pose(&d.receiver_bones, &rest, &d.ik)?;
        let source_to_receiver = d
            .mapping
            .iter()
            .map(|m| (m.source_bone_id.clone(), m.target_bone_id.clone()))
            .collect();
        let retarget = animation_retarget::AdmittedRetarget::new(d.source_bones.clone(), d.receiver_bones.clone(), d.mapping.clone())?;
        let receiver_hierarchy=crate::animation_hierarchy::AdmittedHierarchy::new(d.receiver_bones.clone())?;
        Ok(Self {
            profile_hash: verified_profile_hash.into(),
            definition: d,
            source_to_receiver,
            retarget,
            receiver_hierarchy,
        })
    }
    pub fn profile_hash(&self) -> &str {
        &self.profile_hash
    }
    pub fn receiver_bones(&self) -> &[Node] {
        &self.definition.receiver_bones
    }
    pub(crate) fn receiver_worlds(&self, poses:&BTreeMap<String,Pose>)->Result<BTreeMap<String,glam::DMat4>,String> {
        self.receiver_hierarchy.matrices(poses)
    }
    pub fn receiver_for_source(&self, id: &str) -> Result<&str, String> {
        self.source_to_receiver
            .get(id)
            .map(String::as_str)
            .ok_or_else(|| "Unknown controller socket mapping".into())
    }
    pub fn apply(
        &self,
        pose_hash: &str,
        source: &[Node],
        sampled: &BTreeMap<String, Pose>,
        target: IkTarget,
    ) -> Result<BTreeMap<String, Pose>, String> {
        let (actual, constrained) = self.constrain(pose_hash, source, sampled, target)?;
        let mut output: BTreeMap<_, _> = sampled
            .iter()
            .filter(|(id, _)| !actual.contains_key(id.as_str()))
            .map(|(id, pose)| (id.clone(), pose.clone()))
            .collect();
        output.extend(constrained);
        Ok(output)
    }
    /// Internal detached handoff: only source bones are replaced. Node values
    /// and their owned keys survive without another copy or retained cache.
    pub(crate) fn apply_owned(
        &self,
        pose_hash: &str,
        source: &[Node],
        mut sampled: BTreeMap<String, Pose>,
        target: IkTarget,
    ) -> Result<BTreeMap<String, Pose>, String> {
        let (actual, constrained) = self.constrain(pose_hash, source, &sampled, target)?;
        for id in actual.keys() {
            sampled.remove(*id);
        }
        sampled.extend(constrained);
        Ok(sampled)
    }
    #[allow(clippy::type_complexity)] // Keep the exact admitted source membership used by both handoffs.
    fn constrain<'a>(
        &self,
        pose_hash: &str,
        source: &'a [Node],
        sampled: &BTreeMap<String, Pose>,
        target: IkTarget,
    ) -> Result<(BTreeMap<&'a str, &'a Node>, BTreeMap<String, Pose>), String> {
        let d = &self.definition;
        if pose_hash != d.pose_source_hash || source.len() != 16 {
            return Err("Controller constraint pose source mismatch".into());
        }
        let actual: BTreeMap<_, _> = source.iter().map(|b| (b.id.as_str(), b)).collect();
        if actual.len() != 16
            || d.source_bones
                .iter()
                .any(|b| actual.get(b.id.as_str()).is_none_or(|v| !same_node(b, v)))
        {
            return Err("Controller constraint source skeleton mismatch".into());
        }
        let retargeted = self.retarget.sample(sampled)?;
        let constraint = Constraint {
            root_bone_id: d.ik.root_bone_id.clone(),
            joint_bone_id: d.ik.joint_bone_id.clone(),
            tip_bone_id: d.ik.tip_bone_id.clone(),
            min_bend: d.ik.min_bend,
            max_bend: d.ik.max_bend,
            target: target.target,
            pole: target.pole,
            weight: target.weight,
        };
        let constrained = animation_ik::solve_pose_admitted(&self.receiver_hierarchy, &retargeted, &constraint)?;
        Ok((actual, constrained))
    }
}
#[cfg(test)]
mod tests;
#[cfg(test)]
#[path = "controller_constraints/owned_tests.rs"]
mod owned_tests;
