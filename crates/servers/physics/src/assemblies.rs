//! Bounded semantic assemblies; the existing Physics World remains the only solver.
use crate::{Joint, JointKind, Motion, Result, error, valid_id};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};

pub const MAX_ASSEMBLIES: usize = 16;
pub const MAX_ASSEMBLY_BODIES: usize = 512;
pub const MAX_ASSEMBLY_JOINTS: usize = 1024;
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AssemblyKind {
    Ragdoll,
    SoftLattice,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AssemblyMode {
    Driven,
    Simulated,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Assembly {
    pub id: String,
    pub kind: AssemblyKind,
    pub bodies: Vec<String>,
    pub joints: Vec<String>,
    pub initial_mode: AssemblyMode,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct AssemblyPose {
    pub body: String,
    pub position: [f32; 3],
    pub rotation: [f32; 4],
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Record {
    pub definition: Assembly,
    pub mode: AssemblyMode,
}
#[derive(Default)]
pub(super) struct State {
    pub records: BTreeMap<String, Record>,
    pub bodies: BTreeMap<String, String>,
    pub joints: BTreeMap<String, String>,
}
impl State {
    pub fn from_records(records: BTreeMap<String, Record>) -> Self {
        let mut value = Self {
            records,
            ..Self::default()
        };
        for (id, r) in &value.records {
            for body in &r.definition.bodies {
                value.bodies.insert(body.clone(), id.clone());
            }
            for joint in &r.definition.joints {
                value.joints.insert(joint.clone(), id.clone());
            }
        }
        value
    }
}
pub(super) fn validate(
    definitions: &[Assembly],
    bodies: &BTreeMap<String, (Motion, bool, bool)>,
    joints: &BTreeMap<String, Joint>,
) -> Result<()> {
    let invalid = || error("PHYSICS_ASSEMBLY_INVALID", None);
    if definitions.len() > MAX_ASSEMBLIES {
        return Err(invalid());
    }
    let mut names = BTreeSet::new();
    let mut owned_bodies = BTreeSet::new();
    let mut owned_joints = BTreeSet::new();
    for d in definitions {
        let soft = d.kind == AssemblyKind::SoftLattice;
        if !valid_id(&d.id)
            || !names.insert(&d.id)
            || !(if soft { 4..=64 } else { 2..=32 }).contains(&d.bodies.len())
            || d.joints.is_empty()
            || d.joints.len() > if soft { 256 } else { 31 }
            || (!soft && d.joints.len() != d.bodies.len() - 1)
            || (soft && d.initial_mode != AssemblyMode::Simulated)
        {
            return Err(invalid());
        }
        let members: BTreeSet<_> = d.bodies.iter().collect();
        let edges: BTreeSet<_> = d.joints.iter().collect();
        if members.len() != d.bodies.len() || edges.len() != d.joints.len() {
            return Err(invalid());
        }
        let mut dynamic = false;
        for id in &members {
            let (motion, ball, sensor) = bodies.get(*id).ok_or_else(invalid)?;
            if !owned_bodies.insert(*id)
                || *sensor
                || (!soft && *motion != Motion::Dynamic)
                || (soft && (!*ball || !matches!(motion, Motion::Dynamic | Motion::Fixed)))
            {
                return Err(invalid());
            }
            dynamic |= *motion == Motion::Dynamic;
        }
        if !dynamic {
            return Err(invalid());
        }
        let mut adjacent: BTreeMap<&String, BTreeSet<&String>> = BTreeMap::new();
        let mut pairs = BTreeSet::new();
        for id in &edges {
            let j = joints.get(*id).ok_or_else(invalid)?;
            j.validate(3)?;
            if !owned_joints.insert(*id)
                || !members.contains(&j.body1)
                || !members.contains(&j.body2)
                || !pairs.insert(if j.body1 < j.body2 {
                    (&j.body1, &j.body2)
                } else {
                    (&j.body2, &j.body1)
                })
            {
                return Err(invalid());
            }
            match (&d.kind, &j.kind) {
                (
                    AssemblyKind::Ragdoll,
                    JointKind::Fixed | JointKind::Hinge { .. } | JointKind::Spherical,
                ) => {}
                (AssemblyKind::SoftLattice, JointKind::Spring { .. })
                    if !j.contacts_enabled
                        && [&j.frame1, &j.frame2].iter().all(|f| {
                            f.position == [0., 0., 0.] && f.rotation == [0., 0., 0., 1.]
                        }) => {}
                _ => return Err(invalid()),
            }
            adjacent.entry(&j.body1).or_default().insert(&j.body2);
            adjacent.entry(&j.body2).or_default().insert(&j.body1);
        }
        let mut reached = BTreeSet::from([&d.bodies[0]]);
        let mut pending = vec![&d.bodies[0]];
        while let Some(id) = pending.pop() {
            for next in adjacent.get(id).into_iter().flatten() {
                if reached.insert(*next) {
                    pending.push(*next);
                }
            }
        }
        if reached != members {
            return Err(invalid());
        }
        if joints.values().any(|j| {
            (members.contains(&j.body1) || members.contains(&j.body2)) && !edges.contains(&j.id)
        }) {
            return Err(invalid());
        }
    }
    if owned_bodies.len() > MAX_ASSEMBLY_BODIES || owned_joints.len() > MAX_ASSEMBLY_JOINTS {
        return Err(invalid());
    }
    Ok(())
}

macro_rules! impl_assemblies {
    ($n:literal, $rotation:expr) => {
        impl World {
            pub fn select_advanced_physics(&mut self) -> Result<()> {
                self.ensure_live()?;
                if $n != 3 || self.tick != 0 || self.advanced.is_some() {
                    return Err(error("PHYSICS_ADVANCED_SELECTION", None));
                }
                self.advanced = Some(crate::assemblies::State::default());
                self.extended = true;
                Ok(())
            }
            pub fn has_advanced_physics(&self) -> bool {
                self.advanced.is_some()
            }
            pub fn assembly(&self, id: &str) -> Result<(&crate::Assembly, crate::AssemblyMode)> {
                self.ensure_live()?;
                self.advanced
                    .as_ref()
                    .and_then(|a| a.records.get(id))
                    .map(|r| (&r.definition, r.mode))
                    .ok_or_else(|| error("PHYSICS_ASSEMBLY_UNKNOWN", Some(id)))
            }
            pub fn assembly_for_body(&self, id: &str) -> Option<&str> {
                self.advanced.as_ref()?.bodies.get(id).map(String::as_str)
            }
            pub fn assembly_definitions(&self) -> BTreeMap<String, crate::Assembly> {
                self.advanced
                    .iter()
                    .flat_map(|a| a.records.iter())
                    .map(|(id, r)| (id.clone(), r.definition.clone()))
                    .collect()
            }
            pub fn define_assemblies(&mut self, definitions: &[crate::Assembly]) -> Result<()> {
                self.ensure_live()?;
                if self.tick != 0 || self.advanced.as_ref().is_none_or(|a| !a.records.is_empty()) {
                    return Err(error("PHYSICS_ADVANCED_SELECTION", None));
                }
                let infos = self
                    .ids
                    .iter()
                    .map(|(id, (h, m))| {
                        let c = &self.backend.colliders[self.backend.bodies[*h].colliders()[0]];
                        (
                            id.clone(),
                            (
                                *m,
                                c.shape().as_ball().is_some()
                                    && c.position_wrt_parent()
                                        .is_some_and(|p| p.translation == Vector::ZERO),
                                c.is_sensor(),
                            ),
                        )
                    })
                    .collect();
                crate::assemblies::validate(definitions, &infos, &self.joint_definitions())?;
                let definitions = definitions
                    .iter()
                    .cloned()
                    .map(|mut d| {
                        d.bodies.sort();
                        d.joints.sort();
                        d
                    })
                    .collect::<Vec<_>>();
                if definitions
                    .iter()
                    .flat_map(|d| &d.joints)
                    .any(|id| self.joints[id].handle.is_none())
                {
                    return Err(error("PHYSICS_ASSEMBLY_INVALID", None));
                }
                self.advanced = Some(crate::assemblies::State::from_records(
                    definitions
                        .iter()
                        .map(|d| {
                            (
                                d.id.clone(),
                                crate::assemblies::Record {
                                    definition: d.clone(),
                                    mode: crate::AssemblyMode::Simulated,
                                },
                            )
                        })
                        .collect(),
                ));
                for d in &definitions {
                    self.set_assembly_mode(&d.id, d.initial_mode);
                }
                if !definitions.is_empty() {
                    self.joint_dirty = true;
                }
                Ok(())
            }
            pub(super) fn validate_assembly_batch(&self, commands: &[Command<$n>]) -> Result<()> {
                use crate::{AssemblyKind, AssemblyMode};
                if self.advanced.is_none() || commands.is_empty() {
                    return Ok(());
                }
                let mut controlled = std::collections::BTreeSet::new();
                let removals: std::collections::BTreeSet<_> = commands
                    .iter()
                    .filter_map(|c| {
                        if let Command::Remove { id } = c {
                            Some(id.as_str())
                        } else {
                            None
                        }
                    })
                    .collect();
                for c in commands {
                    let id = match c {
                        Command::AssemblyMode { id, .. } | Command::AssemblyDrive { id, .. } => id,
                        _ => continue,
                    };
                    let (d, mode) = self.assembly(id)?;
                    if d.kind != AssemblyKind::Ragdoll || !controlled.insert(id.as_str()) {
                        return Err(error("PHYSICS_ASSEMBLY_COMMAND_CONFLICT", Some(id)));
                    }
                    if let Command::AssemblyDrive { poses, .. } = c {
                        let mut names = std::collections::BTreeSet::new();
                        if mode != AssemblyMode::Driven
                            || poses.len() != d.bodies.len()
                            || poses.iter().any(|p| {
                                !names.insert(&p.body)
                                    || !d.bodies.contains(&p.body)
                                    || !finite(&p.position, 10000.)
                                    || ($rotation)(Orientation::Quaternion(p.rotation)).is_none()
                            })
                        {
                            return Err(error("PHYSICS_ASSEMBLY_POSE_INVALID", Some(id)));
                        }
                    }
                }
                for c in commands {
                    let body = match c {
                        Command::Remove { id }
                        | Command::Velocity { id, .. }
                        | Command::Impulse { id, .. }
                        | Command::Pose { id, .. }
                        | Command::Dynamics { id, .. }
                        | Command::ColliderConfig { id, .. } => Some(id),
                        Command::JointConnected { id, .. } => {
                            if self
                                .advanced
                                .as_ref()
                                .is_some_and(|a| a.joints.contains_key(id))
                            {
                                return Err(error("PHYSICS_ASSEMBLY_JOINT_OWNED", Some(id)));
                            }
                            None
                        }
                        _ => None,
                    };
                    if let Some(id) = body {
                        if let Some(group) = self.assembly_for_body(id) {
                            let (d, mode) = self.assembly(group)?;
                            if controlled.contains(group) {
                                return Err(error("PHYSICS_ASSEMBLY_COMMAND_CONFLICT", Some(id)));
                            }
                            if matches!(c, Command::Remove { .. }) {
                                if d.bodies.iter().any(|b| !removals.contains(b.as_str())) {
                                    return Err(error("PHYSICS_ASSEMBLY_PARTIAL_REMOVE", Some(id)));
                                }
                            } else if matches!(
                                c,
                                Command::Pose { .. }
                                    | Command::Dynamics { .. }
                                    | Command::ColliderConfig { .. }
                            ) || mode == AssemblyMode::Driven
                            {
                                return Err(error("PHYSICS_ASSEMBLY_AUTHORITY", Some(id)));
                            }
                        }
                    }
                }
                Ok(())
            }
            fn set_assembly_mode(&mut self, id: &str, mode: crate::AssemblyMode) {
                let r = &self.advanced.as_ref().expect("selected").records[id];
                if r.mode == mode {
                    return;
                }
                let definition = r.definition.clone();
                let driven = mode == crate::AssemblyMode::Driven;
                for joint in &definition.joints {
                    self.set_joint_connected(joint, false);
                }
                for id in &definition.bodies {
                    let h = self.ids[id].0;
                    let body = &mut self.backend.bodies[h];
                    body.set_body_type(
                        if driven {
                            physics::RigidBodyType::KinematicVelocityBased
                        } else {
                            physics::RigidBodyType::Dynamic
                        },
                        true,
                    );
                    body.set_linvel(Vector::ZERO, true);
                    body.set_angvel(Default::default(), true);
                    self.ids.get_mut(id).expect("member").1 = if driven {
                        Motion::Kinematic
                    } else {
                        Motion::Dynamic
                    };
                }
                if !driven {
                    for joint in &definition.joints {
                        self.set_joint_connected(joint, true);
                    }
                }
                self.advanced
                    .as_mut()
                    .expect("selected")
                    .records
                    .get_mut(id)
                    .expect("assembly")
                    .mode = mode;
                self.joint_dirty = true;
            }
            fn drive_assembly(&mut self, poses: &[crate::AssemblyPose]) {
                for p in poses {
                    self.set_pose(
                        &p.body,
                        std::array::from_fn(|i| p.position[i]),
                        Orientation::Quaternion(p.rotation),
                    );
                }
            }
            fn remove_body_assembly(&mut self, id: &str) {
                let Some(group) = self.assembly_for_body(id).map(str::to_owned) else {
                    return;
                };
                let state = self.advanced.as_mut().expect("selected");
                let r = state.records.remove(&group).expect("indexed");
                for id in &r.definition.bodies {
                    state.bodies.remove(id);
                }
                for id in &r.definition.joints {
                    state.joints.remove(id);
                }
                self.joint_dirty = true;
            }
            fn assembly_body_definition(&self, id: &str) -> bool {
                self.assembly_for_body(id)
                    .and_then(|g| self.assembly(g).ok())
                    .is_some_and(|(d, _)| d.kind == crate::AssemblyKind::Ragdoll)
            }
        }
    };
}
pub(crate) use impl_assemblies;
