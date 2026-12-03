//! Private topology derived from an immutable admitted skeleton. No public indices.
use super::{Node, Pose, finite, pose_matrix, world_matrices};
use glam::DMat4;
use std::collections::BTreeMap;

#[derive(Debug)]
pub(crate) struct AdmittedHierarchy {
    nodes: Vec<Node>,
    indices: BTreeMap<String, usize>,
    parents: Vec<Option<usize>>,
    order: Vec<usize>,
}

/// Call-owned matrices. Updates identify the sole changed pose; all other poses
/// must remain unchanged. The IK solver owns that mutation boundary.
#[derive(Debug)]
pub(crate) struct MatrixWorkspace<'a> {
    hierarchy: &'a AdmittedHierarchy,
    local: Vec<DMat4>,
    world: Vec<DMat4>,
    dirty: Vec<bool>,
}
impl MatrixWorkspace<'_> {
    pub(crate) fn update(&mut self, id: &str, pose: &Pose) -> Result<(), String> {
        let changed = *self.hierarchy.indices.get(id).ok_or("Missing IK pose")?;
        self.dirty.fill(false);
        for &index in &self.hierarchy.order {
            let parent = self.hierarchy.parents[index];
            if index == changed {
                self.local[index] = pose_matrix(pose)?;
                self.dirty[index] = true;
            } else {
                self.dirty[index] = parent.is_some_and(|p| self.dirty[p]);
            }
            if self.dirty[index] {
                self.world[index] = finite(match parent {
                    None => self.local[index],
                    Some(p) => self.world[p] * self.local[index],
                })?;
            }
        }
        Ok(())
    }
    pub(crate) fn matrix(&self, id: &str) -> DMat4 {
        self.world[self.hierarchy.indices[id]]
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn nodes() -> Vec<Node> {
        (0..16)
            .map(|i| {
                let a = i as f64 * 0.03;
                Node {
                    id: format!("bone:n{i}"),
                    parent_id: (i > 0).then(|| format!("bone:n{}", (i - 1) / 2)),
                    pose: Pose {
                        translation: [i as f64 * 0.1, 0.8, -0.0],
                        rotation: [0.0, a.sin(), 0.0, a.cos()],
                        scale: [
                            if i % 3 == 0 { -1.0 } else { 1.0 },
                            1.0 + i as f64 * 0.002,
                            0.9,
                        ],
                    },
                }
            })
            .collect()
    }
    #[test]
    fn admitted_hierarchy_original_all_matrix_bits_partial_poses_and_unordered_nodes() {
        let mut compared = 0;
        for reversed in [false, true] {
            let mut n = nodes();
            if reversed {
                n.reverse();
            }
            let plan = AdmittedHierarchy::new(n.clone()).unwrap();
            for phase in 0..320 {
                let mut poses = BTreeMap::new();
                for (i, node) in n.iter().enumerate() {
                    if (i + phase) % 3 == 0 {
                        continue;
                    }
                    let mut p = node.pose.clone();
                    let a = phase as f64 * 0.007;
                    p.translation[0] += a.sin() * 0.2;
                    p.translation[2] = a.cos() * 0.1;
                    p.rotation = (glam::DQuat::from_array(p.rotation)
                        * glam::DQuat::from_rotation_x(a))
                    .to_array();
                    poses.insert(node.id.clone(), p);
                }
                let original = world_matrices(&n, &poses).unwrap();
                let actual = plan.matrices(&poses).unwrap();
                assert_eq!(
                    actual.keys().collect::<Vec<_>>(),
                    original.keys().collect::<Vec<_>>()
                );
                for (id, m) in actual {
                    assert_eq!(
                        m.to_cols_array().map(f64::to_bits),
                        original[&id].to_cols_array().map(f64::to_bits)
                    );
                    compared += 1;
                }
            }
        }
        assert_eq!(compared, 10240);
    }
    #[test]
    fn admitted_hierarchy_original_cold_and_late_dynamic_failure_order() {
        for fault in 0..5 {
            let mut n = nodes();
            match fault {
                0 => n[15].id = n[14].id.clone(),
                1 => n[0].parent_id = Some(n[15].id.clone()),
                2 => n[15].parent_id = Some("bone:missing".into()),
                3 => n[15].pose.rotation = [0.0; 4],
                _ => n[15].pose.translation[0] = f64::INFINITY,
            }
            assert_eq!(
                AdmittedHierarchy::new(n.clone()).unwrap_err(),
                world_matrices(&n, &BTreeMap::new()).unwrap_err()
            );
        }
        let n = nodes();
        let plan = AdmittedHierarchy::new(n.clone()).unwrap();
        for fault in 0..6 {
            let mut p = n[15].pose.clone();
            match fault {
                0 => p.translation[0] = f64::NAN,
                1 => p.rotation = [0.0; 4],
                2 => p.rotation[0] = f64::INFINITY,
                3 => p.scale[0] = f64::INFINITY,
                4 => p.scale = [f64::MAX; 3],
                _ => p.translation[1] = f64::MAX,
            }
            let mut poses = BTreeMap::from([(n[15].id.clone(), p)]);
            if fault == 5 {
                let mut parent = n[7].pose.clone();
                parent.scale = [f64::MAX; 3];
                poses.insert(n[7].id.clone(), parent);
            }
            let original = world_matrices(&n, &poses);
            let actual = plan.matrices(&poses);
            assert_eq!(actual.unwrap_err(), original.unwrap_err());
        }
        let poses = BTreeMap::from([("bone:foreign".into(), n[0].pose.clone())]);
        assert_eq!(
            plan.matrices(&poses).unwrap_err(),
            world_matrices(&n, &poses).unwrap_err()
        );
    }
    #[test]
    fn admitted_ik_original_full_pose_bits_targets_poles_weights_and_errors() {
        use crate::animation_ik::{Constraint, solve_pose, solve_pose_admitted};
        let mut n = nodes();
        for (i, node) in n.iter_mut().enumerate() {
            node.pose.scale = [1.0; 3];
            node.pose.rotation = [0.0, 0.0, 0.0, 1.0];
            node.parent_id = if i == 0 {
                None
            } else if i == 1 {
                Some("bone:n0".into())
            } else if i == 2 {
                Some("bone:n1".into())
            } else {
                Some("bone:n0".into())
            };
        }
        let plan = AdmittedHierarchy::new(n.clone()).unwrap();
        let mut compared = 0;
        for x in [-3.0, -0.1, 0.0, 0.5, 3.0] {
            for pole in [[0.0, 0.0, 0.0], [0.0, 0.0, 1.0], [1.0, 2.0, 3.0]] {
                for weight in [0.0, 0.25, 1.0] {
                    let c = Constraint {
                        root_bone_id: "bone:n0".into(),
                        joint_bone_id: "bone:n1".into(),
                        tip_bone_id: "bone:n2".into(),
                        target: [x, 0.5, 0.0],
                        pole,
                        min_bend: 0.0,
                        max_bend: std::f64::consts::PI,
                        weight,
                    };
                    let sampled = BTreeMap::new();
                    let original = solve_pose(&n, &sampled, &c).unwrap();
                    let actual = solve_pose_admitted(&plan, &sampled, &c).unwrap();
                    for (id, p) in actual {
                        let e = &original[&id];
                        assert_eq!(
                            p.translation.map(f64::to_bits),
                            e.translation.map(f64::to_bits)
                        );
                        assert_eq!(p.rotation.map(f64::to_bits), e.rotation.map(f64::to_bits));
                        assert_eq!(p.scale.map(f64::to_bits), e.scale.map(f64::to_bits));
                        compared += 1;
                    }
                }
            }
        }
        assert_eq!(compared, 720);
        for fault in 0..5 {
            let mut c = Constraint {
                root_bone_id: "bone:n0".into(),
                joint_bone_id: "bone:n1".into(),
                tip_bone_id: "bone:n2".into(),
                target: [0.5, 0.5, 0.0],
                pole: [0.0, 0.0, 1.0],
                min_bend: 0.0,
                max_bend: std::f64::consts::PI,
                weight: 1.0,
            };
            match fault {
                0 => c.root_bone_id = "bone:missing".into(),
                1 => c.joint_bone_id = c.tip_bone_id.clone(),
                2 => c.target[0] = f64::NAN,
                3 => c.weight = f64::INFINITY,
                _ => c.min_bend = -1.0,
            }
            assert_eq!(
                solve_pose_admitted(&plan, &BTreeMap::new(), &c).unwrap_err(),
                solve_pose(&n, &BTreeMap::new(), &c).unwrap_err()
            );
        }
    }
}
impl AdmittedHierarchy {
    pub(crate) fn new(nodes: Vec<Node>) -> Result<Self, String> {
        // Preserve original cold duplicate/parent/cycle/rest/matrix validation.
        world_matrices(&nodes, &BTreeMap::new())?;
        let indices: BTreeMap<_, _> = nodes
            .iter()
            .enumerate()
            .map(|(i, n)| (n.id.clone(), i))
            .collect();
        let parents: Vec<_> = nodes
            .iter()
            .map(|n| n.parent_id.as_ref().map(|p| indices[p]))
            .collect();
        let mut order = Vec::with_capacity(nodes.len());
        let mut done = vec![false; nodes.len()];
        // Same first-node DFS order as the original, including unordered inputs.
        for i in 0..nodes.len() {
            let mut chain = Vec::new();
            let mut current = i;
            while !done[current] {
                chain.push(current);
                match parents[current] {
                    Some(parent) => current = parent,
                    None => break,
                }
            }
            for entry in chain.into_iter().rev() {
                order.push(entry);
                done[entry] = true;
            }
        }
        Ok(Self {
            nodes,
            indices,
            parents,
            order,
        })
    }
    pub(crate) fn nodes(&self) -> &[Node] {
        &self.nodes
    }
    pub(crate) fn workspace(
        &self,
        poses: &BTreeMap<String, Pose>,
    ) -> Result<MatrixWorkspace<'_>, String> {
        if poses.keys().any(|id| !self.indices.contains_key(id)) {
            return Err("Duplicate or missing animation node".into());
        }
        let mut workspace = MatrixWorkspace {
            hierarchy: self,
            local: vec![DMat4::IDENTITY; self.nodes.len()],
            world: vec![DMat4::IDENTITY; self.nodes.len()],
            dirty: vec![false; self.nodes.len()],
        };
        // Interleave local validation and world multiplication in the original
        // traversal order so initial dynamic failures retain their precedence.
        for &index in &self.order {
            let node = &self.nodes[index];
            workspace.local[index] = pose_matrix(poses.get(&node.id).unwrap_or(&node.pose))?;
            workspace.world[index] = finite(match self.parents[index] {
                None => workspace.local[index],
                Some(parent) => workspace.world[parent] * workspace.local[index],
            })?;
        }
        Ok(workspace)
    }
    pub(crate) fn matrices(
        &self,
        poses: &BTreeMap<String, Pose>,
    ) -> Result<BTreeMap<String, DMat4>, String> {
        if poses.keys().any(|id| !self.indices.contains_key(id)) {
            return Err("Duplicate or missing animation node".into());
        }
        let mut matrices = vec![DMat4::IDENTITY; self.nodes.len()];
        for &index in &self.order {
            let node = &self.nodes[index];
            let local = pose_matrix(poses.get(&node.id).unwrap_or(&node.pose))?;
            matrices[index] = finite(match self.parents[index] {
                None => local,
                Some(parent) => matrices[parent] * local,
            })?;
        }
        Ok(self
            .nodes
            .iter()
            .enumerate()
            .map(|(i, n)| (n.id.clone(), matrices[i]))
            .collect())
    }
}
