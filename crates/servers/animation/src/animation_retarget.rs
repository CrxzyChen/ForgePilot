//! Pose-space retargeting. Resource admission and playback bindings are separate.
#![allow(dead_code)]
use crate::animation_hierarchy::{Node, Pose, world_matrices};
use glam::{DQuat, DVec3};
use serde::Deserialize;
use std::collections::{BTreeMap, BTreeSet};
mod admitted;
pub(crate) use admitted::AdmittedRetarget;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Mapping {
    pub source_bone_id: String,
    pub target_bone_id: String,
    pub translation_scale: f64,
}

pub fn retarget(
    source: &[Node],
    target: &[Node],
    sampled: &BTreeMap<String, Pose>,
    mapping: &[Mapping],
) -> Result<BTreeMap<String, Pose>, String> {
    if source.len() > 512 || target.len() > 512 || mapping.len() > 512 {
        return Err("ANIMATION_RETARGET_BUDGET".into());
    }
    let src: BTreeMap<_, _> = source.iter().map(|b| (b.id.as_str(), b)).collect();
    let dst: BTreeMap<_, _> = target.iter().map(|b| (b.id.as_str(), b)).collect();
    if src.len() != source.len() || dst.len() != target.len() {
        return Err("ANIMATION_RETARGET_DUPLICATE_BONE".into());
    }
    // Other skeletons may be present in the shared sampled pose map.
    let local: BTreeMap<_, _> = sampled
        .iter()
        .filter(|(id, _)| src.contains_key(id.as_str()))
        .map(|(id, p)| (id.clone(), p.clone()))
        .collect();
    let source_rest = world_matrices(source, &BTreeMap::new())?;
    let source_pose = world_matrices(source, &local)?;
    let target_rest = world_matrices(target, &BTreeMap::new())?;
    for b in source.iter().chain(target) {
        let s = b.pose.scale;
        let min = s.iter().copied().fold(f64::INFINITY, f64::min);
        let max = s.iter().copied().fold(f64::NEG_INFINITY, f64::max);
        if s.iter().any(|v| !v.is_finite() || *v <= 0.0) || max - min > s[0] * 1e-8 {
            return Err("ANIMATION_RETARGET_SCALE".into());
        }
    }
    for b in source {
        let p = sampled.get(&b.id).unwrap_or(&b.pose);
        if p.scale
            .iter()
            .zip(b.pose.scale)
            .any(|(v, r)| !v.is_finite() || (*v - r).abs() > 1e-8)
        {
            return Err("ANIMATION_RETARGET_ANIMATED_SCALE".into());
        }
    }
    let mut by_target = BTreeMap::new();
    let mut sources = BTreeSet::new();
    for m in mapping {
        if !src.contains_key(m.source_bone_id.as_str())
            || !dst.contains_key(m.target_bone_id.as_str())
            || !sources.insert(m.source_bone_id.as_str())
            || by_target.insert(m.target_bone_id.as_str(), m).is_some()
            || !m.translation_scale.is_finite()
            || !(0.0..=1e6).contains(&m.translation_scale)
        {
            return Err("ANIMATION_RETARGET_MAPPING".into());
        }
    }
    // Compute rotations by quaternion chains, avoiding matrix decomposition for tiny scales.
    fn rotations(bones: &[Node], poses: &BTreeMap<String, Pose>) -> BTreeMap<String, DQuat> {
        let mut out = BTreeMap::new();
        while out.len() < bones.len() {
            for b in bones {
                if out.contains_key(&b.id) {
                    continue;
                }
                let parent = match &b.parent_id {
                    None => DQuat::IDENTITY,
                    Some(id) => match out.get(id) {
                        Some(q) => *q,
                        None => continue,
                    },
                };
                out.insert(
                    b.id.clone(),
                    (parent
                        * DQuat::from_array(poses.get(&b.id).unwrap_or(&b.pose).rotation)
                            .normalize())
                    .normalize(),
                );
            }
        }
        out
    }
    fn scales(bones: &[Node]) -> Result<BTreeMap<String, f64>, String> {
        let mut out = BTreeMap::new();
        while out.len() < bones.len() {
            for b in bones {
                if out.contains_key(&b.id) {
                    continue;
                }
                let parent = match &b.parent_id {
                    None => 1.0,
                    Some(id) => match out.get(id) {
                        Some(s) => *s,
                        None => continue,
                    },
                };
                let scale = parent * b.pose.scale[0];
                if !scale.is_finite() || scale <= 0.0 {
                    return Err("ANIMATION_RETARGET_SCALE".into());
                }
                out.insert(b.id.clone(), scale);
            }
        }
        Ok(out)
    }
    // Hierarchy calls above validate cycles, parents, finite matrices and rotations.
    drop((source_rest, source_pose, target_rest));
    let sr = rotations(source, &BTreeMap::new());
    let sp = rotations(source, &local);
    let tr = rotations(target, &BTreeMap::new());
    let ss = scales(source)?;
    let ts = scales(target)?;
    let parent_rotation = |map: &BTreeMap<String, DQuat>, id: &Option<String>| {
        id.as_ref().map(|id| map[id]).unwrap_or(DQuat::IDENTITY)
    };
    let parent_scale = |map: &BTreeMap<String, f64>, id: &Option<String>| {
        id.as_ref().map(|id| map[id]).unwrap_or(1.0)
    };
    let mut out = BTreeMap::new();
    let mut world = BTreeMap::new();
    while out.len() < target.len() {
        for b in target {
            if out.contains_key(&b.id) {
                continue;
            }
            if b.parent_id
                .as_ref()
                .is_some_and(|id| !world.contains_key(id))
            {
                continue;
            }
            let parent = parent_rotation(&world, &b.parent_id);
            let mut pose = b.pose.clone();
            if let Some(m) = by_target.get(b.id.as_str()) {
                let original = src[m.source_bone_id.as_str()];
                let animated = sampled.get(&original.id).unwrap_or(&original.pose);
                let desired =
                    (sp[&original.id] * sr[&original.id].conjugate() * tr[&b.id]).normalize();
                pose.rotation = (parent.conjugate() * desired).normalize().to_array();
                let displacement = DVec3::from_array(animated.translation)
                    - DVec3::from_array(original.pose.translation);
                let axes = (parent_rotation(&tr, &b.parent_id).conjugate()
                    * parent_rotation(&sr, &original.parent_id))
                .normalize();
                let ratio =
                    parent_scale(&ss, &original.parent_id) / parent_scale(&ts, &b.parent_id);
                let translated = DVec3::from_array(pose.translation)
                    + (axes * displacement) * m.translation_scale * ratio;
                if !translated.is_finite() {
                    return Err("ANIMATION_RETARGET_TRANSLATION".into());
                }
                pose.translation = translated.to_array();
            }
            world.insert(
                b.id.clone(),
                (parent * DQuat::from_array(pose.rotation).normalize()).normalize(),
            );
            out.insert(b.id.clone(), pose);
        }
    }
    Ok(out)
}
