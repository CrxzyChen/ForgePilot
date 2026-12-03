//! Deterministic two-bone IK, matching the shared skeleton-space solve.
#![allow(dead_code)]
use crate::animation_hierarchy::{Node, Pose, world_matrices};
use glam::{DQuat, DVec3};
use serde::Deserialize;
use std::collections::BTreeMap;
#[cfg(test)]
mod workspace_tests;
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GeometryInput {
    pub root: [f64; 3],
    pub joint: [f64; 3],
    pub tip: [f64; 3],
    pub target: [f64; 3],
    pub pole: [f64; 3],
    pub min_bend: f64,
    pub max_bend: f64,
}
#[derive(Debug)]
pub struct Solution {
    pub joint: DVec3,
    pub tip: DVec3,
    pub residual: f64,
    pub bend: f64,
    pub plane_fallback: bool,
    pub reached: bool,
    pub clamped: bool,
}
fn length(v: DVec3) -> f64 {
    v.x.hypot(v.y).hypot(v.z)
}
fn unit(v: DVec3) -> DVec3 {
    v / length(v)
}
pub fn solve(input: &GeometryInput) -> Result<Solution, String> {
    let [root, joint, tip, target, pole] =
        [input.root, input.joint, input.tip, input.target, input.pole].map(DVec3::from_array);
    let (min, max) = (input.min_bend, input.max_bend);
    if [root, joint, tip, target, pole]
        .iter()
        .any(|p| !p.is_finite())
        || !min.is_finite()
        || !max.is_finite()
        || min < 0.0
        || max > std::f64::consts::PI
        || min > max
    {
        return Err("ANIMATION_IK_ARGUMENT".into());
    }
    let first = joint - root;
    let a = length(first);
    let b = length(tip - joint);
    let size = a + b;
    if !(size * size).is_finite() || a.min(b) <= size * 1e-10 || size == 0.0 {
        return Err("ANIMATION_IK_CHAIN".into());
    }
    let requested = length(target - root);
    if !requested.is_finite() {
        return Err("ANIMATION_IK_ARGUMENT".into());
    }
    let epsilon = size * 1e-10;
    let direction = unit(if requested > epsilon {
        target - root
    } else if length(tip - root) > epsilon {
        tip - root
    } else {
        first
    });
    let perpendicular = |v: DVec3| v - direction * v.dot(direction);
    let mut plane = perpendicular(pole - root);
    let mut fallback = false;
    if length(plane) <= epsilon {
        fallback = true;
        plane = perpendicular(first);
        if length(plane) <= epsilon {
            let mut axis = 0;
            for i in 1..3 {
                if direction[i].abs() < direction[axis].abs() {
                    axis = i;
                }
            }
            let mut v = DVec3::ZERO;
            v[axis] = 1.0;
            plane = perpendicular(v);
        }
    }
    let normal = unit(plane);
    let reach = |angle: f64| {
        ((a - b).powi(2) + 4.0 * a * b * (angle / 2.0).cos().powi(2))
            .max(0.0)
            .sqrt()
    };
    let minimum = reach(max);
    let maximum = reach(min);
    let distance = requested.clamp(minimum, maximum);
    let solved_joint = if distance <= epsilon {
        root + normal * a
    } else {
        let along = (a * a - b * b + distance * distance) / (2.0 * distance);
        root + direction * along + normal * (a * a - along * along).max(0.0).sqrt()
    };
    let solved_tip = root + direction * distance;
    let residual = length(solved_tip - target);
    if !solved_joint.is_finite() || !solved_tip.is_finite() || !residual.is_finite() {
        return Err("ANIMATION_IK_ARGUMENT".into());
    }
    Ok(Solution {
        joint: solved_joint,
        tip: solved_tip,
        residual,
        bend: ((distance * distance - a * a - b * b) / (2.0 * a * b))
            .clamp(-1.0, 1.0)
            .acos(),
        plane_fallback: fallback,
        reached: residual <= epsilon,
        clamped: requested < minimum || requested > maximum,
    })
}
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Constraint {
    pub root_bone_id: String,
    pub joint_bone_id: String,
    pub tip_bone_id: String,
    pub target: [f64; 3],
    pub pole: [f64; 3],
    pub min_bend: f64,
    pub max_bend: f64,
    pub weight: f64,
}
fn from_to(a: DVec3, b: DVec3) -> DQuat {
    let u = unit(a);
    let v = unit(b);
    let dot = u.dot(v);
    if dot < -1.0 + 1e-12 {
        let mut i = 0;
        for j in 1..3 {
            if u[j].abs() < u[i].abs() {
                i = j;
            }
        }
        let mut axis = DVec3::ZERO;
        axis[i] = 1.0;
        let cross = u.cross(axis);
        return DQuat::from_xyzw(cross.x, cross.y, cross.z, 0.0).normalize();
    }
    let cross = u.cross(v);
    DQuat::from_xyzw(cross.x, cross.y, cross.z, 1.0 + dot.min(1.0)).normalize()
}
fn world_rotation(
    id: Option<&str>,
    nodes: &BTreeMap<&str, &Node>,
    poses: &BTreeMap<String, Pose>,
) -> Result<DQuat, String> {
    let mut current = id;
    let mut chain = Vec::new();
    while let Some(id) = current {
        let node = nodes.get(id).ok_or("Missing IK parent")?;
        let p = poses.get(id).ok_or("Missing IK pose")?;
        let [x, y, z] = p.scale;
        if ![x, y, z].iter().all(|v| v.is_finite())
            || x <= 0.0
            || (x - y).abs().max((x - z).abs()) > x * 1e-8
        {
            return Err("ANIMATION_IK_SCALE".into());
        }
        chain.push(DQuat::from_array(p.rotation).normalize());
        current = node.parent_id.as_deref();
    }
    Ok(chain
        .into_iter()
        .rev()
        .fold(DQuat::IDENTITY, |a, b| (a * b).normalize()))
}
pub fn solve_pose(
    bones: &[Node],
    sampled: &BTreeMap<String, Pose>,
    c: &Constraint,
) -> Result<BTreeMap<String, Pose>, String> {
    solve_pose_with_matrices(
        bones,
        sampled,
        c,
        IkMatrices::Original {
            bones,
            world: BTreeMap::new(),
        },
    )
}
pub(crate) fn solve_pose_admitted(
    hierarchy: &crate::animation_hierarchy::AdmittedHierarchy,
    sampled: &BTreeMap<String, Pose>,
    c: &Constraint,
) -> Result<BTreeMap<String, Pose>, String> {
    solve_pose_with_matrices(
        hierarchy.nodes(),
        sampled,
        c,
        IkMatrices::Admitted {
            hierarchy,
            workspace: None,
        },
    )
}
enum IkMatrices<'a> {
    Original {
        bones: &'a [Node],
        world: BTreeMap<String, glam::DMat4>,
    },
    #[cfg(test)]
    FullAdmitted {
        hierarchy: &'a crate::animation_hierarchy::AdmittedHierarchy,
        world: BTreeMap<String, glam::DMat4>,
    },
    Admitted {
        hierarchy: &'a crate::animation_hierarchy::AdmittedHierarchy,
        workspace: Option<crate::animation_hierarchy::MatrixWorkspace<'a>>,
    },
}
impl IkMatrices<'_> {
    fn refresh(
        &mut self,
        poses: &BTreeMap<String, Pose>,
        changed: Option<&str>,
    ) -> Result<(), String> {
        match self {
            Self::Original { bones, world } => *world = world_matrices(bones, poses)?,
            #[cfg(test)]
            Self::FullAdmitted { hierarchy, world } => *world = hierarchy.matrices(poses)?,
            Self::Admitted {
                hierarchy,
                workspace,
            } => match workspace {
                None => *workspace = Some(hierarchy.workspace(poses)?),
                Some(workspace) => {
                    let id = changed.ok_or("Missing IK changed pose")?;
                    workspace.update(id, poses.get(id).ok_or("Missing IK pose")?)?;
                }
            },
        }
        Ok(())
    }
    fn position(&self, id: &str) -> DVec3 {
        match self {
            Self::Original { world, .. } => world[id],
            #[cfg(test)]
            Self::FullAdmitted { world, .. } => world[id],
            Self::Admitted { workspace, .. } => workspace
                .as_ref()
                .expect("initialized IK matrices")
                .matrix(id),
        }
        .w_axis
        .truncate()
    }
}
fn solve_pose_with_matrices(
    bones: &[Node],
    sampled: &BTreeMap<String, Pose>,
    c: &Constraint,
    mut matrices: IkMatrices<'_>,
) -> Result<BTreeMap<String, Pose>, String> {
    let nodes: BTreeMap<_, _> = bones.iter().map(|n| (n.id.as_str(), n)).collect();
    if nodes.len() != bones.len()
        || !nodes.contains_key(c.root_bone_id.as_str())
        || c.root_bone_id == c.joint_bone_id
        || c.root_bone_id == c.tip_bone_id
        || c.joint_bone_id == c.tip_bone_id
        || nodes
            .get(c.joint_bone_id.as_str())
            .and_then(|n| n.parent_id.as_deref())
            != Some(c.root_bone_id.as_str())
        || nodes
            .get(c.tip_bone_id.as_str())
            .and_then(|n| n.parent_id.as_deref())
            != Some(c.joint_bone_id.as_str())
    {
        return Err("ANIMATION_IK_CHAIN".into());
    }
    if !c.weight.is_finite() || !(0.0..=1.0).contains(&c.weight) {
        return Err("ANIMATION_IK_ARGUMENT".into());
    }
    let mut poses: BTreeMap<String, Pose> = bones
        .iter()
        .map(|b| (b.id.clone(), sampled.get(&b.id).unwrap_or(&b.pose).clone()))
        .collect();
    let original = poses.clone();
    matrices.refresh(&poses, None)?;
    world_rotation(Some(&c.tip_bone_id), &nodes, &poses)?;
    let root = matrices.position(&c.root_bone_id);
    let joint = matrices.position(&c.joint_bone_id);
    let tip = matrices.position(&c.tip_bone_id);
    let solved = solve(&GeometryInput {
        root: root.to_array(),
        joint: joint.to_array(),
        tip: tip.to_array(),
        target: c.target,
        pole: c.pole,
        min_bend: c.min_bend,
        max_bend: c.max_bend,
    })?;
    for (id, child, desired) in [
        (&c.root_bone_id, &c.joint_bone_id, solved.joint - root),
        (&c.joint_bone_id, &c.tip_bone_id, solved.tip - solved.joint),
    ] {
        let from = matrices.position(child) - matrices.position(id);
        let parent = world_rotation(nodes[id.as_str()].parent_id.as_deref(), &nodes, &poses)?;
        let delta = (parent.conjugate() * from_to(from, desired) * parent).normalize();
        let p = poses.get_mut(id).unwrap();
        p.rotation = (delta * DQuat::from_array(p.rotation))
            .normalize()
            .to_array();
        matrices.refresh(&poses, Some(id))?;
    }
    for id in [&c.root_bone_id, &c.joint_bone_id] {
        poses.get_mut(id).unwrap().rotation = crate::animation_sampling::interpolate_rotation(
            &original[id].rotation,
            &poses[id].rotation,
            c.weight,
        )?
        .try_into()
        .map_err(|_| "Invalid IK rotation width")?;
    }
    let mut output = sampled.clone();
    output.extend(poses);
    Ok(output)
}
