//! Semantic skeleton hierarchy and derived palettes. Resource admission is separate.
#![allow(dead_code)]
use glam::{DMat4, DQuat, DVec3};
use serde::Deserialize;
use std::collections::{BTreeMap, BTreeSet};
mod admitted;
pub(crate) use admitted::{AdmittedHierarchy, MatrixWorkspace};

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Pose {
    pub translation: [f64; 3],
    pub rotation: [f64; 4],
    pub scale: [f64; 3],
}
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Node {
    pub id: String,
    pub parent_id: Option<String>,
    pub pose: Pose,
}
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Binding {
    bone_id: String,
    inverse_bind_matrix: [f64; 16],
}
impl Binding {
    pub fn heap_bytes(&self) -> usize { self.bone_id.capacity() }
}
fn finite(matrix: DMat4) -> Result<DMat4, String> {
    if matrix.is_finite() {
        Ok(matrix)
    } else {
        Err("Animation matrix overflow".into())
    }
}
fn pose_matrix(pose: &Pose) -> Result<DMat4, String> {
    #[cfg(test)]
    LOCAL_MATRIX_EVALUATIONS.with(|count| count.set(count.get() + 1));
    let quaternion = DQuat::from_array(pose.rotation);
    if pose
        .translation
        .iter()
        .chain(&pose.scale)
        .chain(&pose.rotation)
        .any(|v| !v.is_finite())
        || (quaternion.length() - 1.0).abs() > 1e-5
    {
        return Err("Invalid animation pose".into());
    }
    // Source TRS normalizes accepted quaternion round-off in derived matrices.
    finite(DMat4::from_scale_rotation_translation(
        DVec3::from_array(pose.scale),
        quaternion.normalize(),
        DVec3::from_array(pose.translation),
    ))
}
#[cfg(test)]
thread_local! {
    pub(crate) static LOCAL_MATRIX_EVALUATIONS: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
}
pub fn world_matrices(
    nodes: &[Node],
    poses: &BTreeMap<String, Pose>,
) -> Result<BTreeMap<String, DMat4>, String> {
    if nodes.len() > 16384 {
        return Err("Animation hierarchy budget exceeded".into());
    }
    let by_id: BTreeMap<_, _> = nodes.iter().map(|node| (node.id.as_str(), node)).collect();
    if by_id.len() != nodes.len() || poses.keys().any(|id| !by_id.contains_key(id.as_str())) {
        return Err("Duplicate or missing animation node".into());
    }
    let mut result: BTreeMap<String, DMat4> = BTreeMap::new();
    for node in nodes {
        let mut chain = Vec::new();
        let mut visited = BTreeSet::new();
        let mut current = node;
        while !result.contains_key(&current.id) {
            if !visited.insert(current.id.as_str()) {
                return Err("Animation hierarchy cycle".into());
            }
            chain.push(current);
            match &current.parent_id {
                None => break,
                Some(id) => current = by_id.get(id.as_str()).ok_or("Missing animation parent")?,
            }
        }
        for entry in chain.iter().rev() {
            let local = pose_matrix(poses.get(&entry.id).unwrap_or(&entry.pose))?;
            let world = match &entry.parent_id {
                None => local,
                Some(id) => *result.get(id).ok_or("Missing parent matrix")? * local,
            };
            result.insert(entry.id.clone(), finite(world)?);
        }
    }
    Ok(result)
}
pub fn affine(values: &[f64; 16]) -> Result<DMat4, String> {
    if values.iter().any(|v| !v.is_finite())
        || values[3] != 0.0
        || values[7] != 0.0
        || values[11] != 0.0
        || values[15] != 1.0
    {
        return Err("Invalid animation affine matrix".into());
    }
    let matrix = DMat4::from_cols_array(values);
    let scale = values[0].hypot(values[1]).hypot(values[2])
        * values[4].hypot(values[5]).hypot(values[6])
        * values[8].hypot(values[9]).hypot(values[10]);
    if !scale.is_finite()
        || scale == 0.0
        || !matrix.determinant().is_finite()
        || matrix.determinant().abs() <= scale * 1e-12
    {
        return Err("Singular animation binding matrix".into());
    }
    Ok(matrix)
}
pub fn skin_palette(
    world: &BTreeMap<String, DMat4>,
    mesh: &[f64; 16],
    bindings: &[Binding],
    mode: &str,
) -> Result<BTreeMap<String, [f64; 16]>, String> {
    if !matches!(mode, "rest-pose" | "mesh-to-joint")
        || bindings.is_empty()
        || bindings.len() > 16384
    {
        return Err("Invalid animation palette input".into());
    }
    let mesh = affine(mesh)?;
    let inverse = finite(mesh.inverse())?;
    let mut result = BTreeMap::new();
    for binding in bindings {
        let joint = world.get(&binding.bone_id).ok_or("Missing palette bone")?;
        let matrix = inverse * *joint * affine(&binding.inverse_bind_matrix)?;
        let matrix = finite(if mode == "rest-pose" {
            matrix * mesh
        } else {
            matrix
        })?;
        if result
            .insert(binding.bone_id.clone(), matrix.to_cols_array())
            .is_some()
        {
            return Err("Duplicate palette bone".into());
        }
    }
    Ok(result)
}
