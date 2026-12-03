//! Semantic joint definitions and bounded lifetime; backend handles stay private.
use crate::{Orientation, Result, error, valid_id};
use serde::{Deserialize, Serialize};
pub const MAX_JOINTS: usize = 8192;
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct JointFrame {
    pub position: Vec<f32>,
    pub rotation: Vec<f32>,
}
impl JointFrame {
    pub(crate) fn orientation(&self, n: usize) -> Option<Orientation> {
        match (n, self.rotation.as_slice()) {
            (2, [a]) => Some(Orientation::Angle(*a)),
            (3, [x, y, z, w]) => Some(Orientation::Quaternion([*x, *y, *z, *w])),
            _ => None,
        }
    }
    fn valid(&self, n: usize) -> bool {
        self.position.len() == n
            && self
                .position
                .iter()
                .all(|x| x.is_finite() && x.abs() <= 1000.)
            && self
                .orientation(n)
                .is_some_and(|q| crate::shapes::orientation(q, n))
    }
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case", deny_unknown_fields)]
pub enum JointKind {
    Fixed,
    Spherical,
    Spring { length:f32, stiffness:f32, damping:f32 },
    Hinge { limits: Option<[f32; 2]> },
    Distance { length: f32 },
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Joint {
    pub id: String,
    pub body1: String,
    pub body2: String,
    pub frame1: JointFrame,
    pub frame2: JointFrame,
    pub kind: JointKind,
    pub contacts_enabled: bool,
}
impl Joint {
    pub(crate) fn advanced(&self)->bool{matches!(self.kind,JointKind::Spherical|JointKind::Spring{..})}
    pub fn validate(&self, n: usize) -> Result<()> {
        let kind = match self.kind {
            JointKind::Fixed => true,
            JointKind::Spherical => n==3,
            JointKind::Spring{length,stiffness,damping} => n==3 && length.is_finite() && (0.001..=1000.).contains(&length) && stiffness.is_finite() && (0.01..=10000.).contains(&stiffness) && damping.is_finite() && (0.0..=1000.).contains(&damping),
            JointKind::Hinge { limits } => limits.is_none_or(|[lo, hi]| {
                lo.is_finite()
                    && hi.is_finite()
                    && lo >= -std::f32::consts::PI
                    && hi <= std::f32::consts::PI
                    && lo <= hi
            }),
            JointKind::Distance { length } => {
                length.is_finite() && (0.001..=1000.).contains(&length)
            }
        };
        if !valid_id(&self.id)
            || !valid_id(&self.body1)
            || !valid_id(&self.body2)
            || self.body1 == self.body2
            || !self.frame1.valid(n)
            || !self.frame2.valid(n)
            || !kind
        {
            return Err(error("PHYSICS_JOINT_INVALID", Some(&self.id)));
        }
        Ok(())
    }
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub(super) struct Record<H> {
    pub definition: Joint,
    pub handle: Option<H>,
}
macro_rules! impl_joints {
    ($n:literal,$rotation:expr) => {
        impl World {
            /// Explicit source selection, including an empty extended world.
            pub fn select_compound_joints(&mut self) -> Result<()> {
                self.ensure_live()?;
                if self.tick != 0 { return Err(error("PHYSICS_SOURCE_NOT_COLD", None)); }
                self.extended = true;
                Ok(())
            }
            pub fn has_compound_joints(&self) -> bool {
                self.extended
            }
            /// Cold immutable definitions; live connection state stays in Server.
            pub fn joint_definitions(&self) -> std::collections::BTreeMap<String, crate::Joint> {
                self.joints
                    .iter()
                    .map(|(id, r)| (id.clone(), r.definition.clone()))
                    .collect()
            }

            /// Cold identity only; this digest is not a restorable checkpoint.
            pub fn cold_source_fingerprint(&self) -> Result<[u8; 32]> {
                self.ensure_live()?;
                if self.tick != 0 {
                    return Err(error("PHYSICS_SOURCE_NOT_COLD", None));
                }
                let original=(
                    (
                        self.tick,
                        self.capacity,
                        &self.ids,
                        &self.backend,
                        &self.collider_names,
                        &self.retired,
                    ),
                    &self.joints,
                    &self.compound_parts,
                );
                if let Some(a)=&self.advanced{crate::definition_identity::fingerprint(&(original,&a.records))}else{crate::definition_identity::fingerprint(&original)}
            }
            pub fn joint_count(&self) -> usize {
                self.joints.len()
            }
            pub fn joint(&self, id: &str) -> Result<(&crate::Joint, bool)> {
                self.ensure_live()?;
                self.joints
                    .get(id)
                    .map(|r| (&r.definition, r.handle.is_some()))
                    .ok_or_else(|| error("PHYSICS_JOINT_UNKNOWN", Some(id)))
            }
            /// Cold immutable definitions, admitted as a whole before insertion.
            pub fn define_joints(&mut self, definitions: &[crate::Joint]) -> Result<()> {
                self.ensure_live()?;
                if self.tick != 0 { return Err(error("PHYSICS_SOURCE_NOT_COLD", None)); }
                if definitions.len() > MAX_COMMANDS
                    || self.joints.len() + definitions.len() > crate::MAX_JOINTS
                {
                    return Err(error("PHYSICS_JOINT_LIMIT", None));
                }
                let mut seen = std::collections::BTreeSet::new();
                for d in definitions {
                    d.validate($n)?;
                    if d.advanced() && !self.has_advanced_physics(){return Err(error("PHYSICS_ADVANCED_SELECTION",Some(&d.id)));}
                    if self.assembly_for_body(&d.body1).is_some() || self.assembly_for_body(&d.body2).is_some(){return Err(error("PHYSICS_ASSEMBLY_JOINT_OWNED",Some(&d.id)));}
                    if self.joints.contains_key(&d.id) || !seen.insert(&d.id) {
                        return Err(error("PHYSICS_JOINT_EXISTS", Some(&d.id)));
                    }
                    let a = self.motion(&d.body1)?;
                    let b = self.motion(&d.body2)?;
                    if a != Motion::Dynamic && b != Motion::Dynamic {
                        return Err(error("PHYSICS_JOINT_MOTION", Some(&d.id)));
                    }
                }
                for d in definitions {
                    let handle = self.insert_joint_backend(d);
                    for body in [&d.body1, &d.body2] {
                        self.joints_by_body
                            .entry(body.clone())
                            .or_default()
                            .insert(d.id.clone());
                    }
                    self.joints.insert(
                        d.id.clone(),
                        crate::joints::Record {
                            definition: d.clone(),
                            handle: Some(handle),
                        },
                    );
                }
                if !definitions.is_empty() {
                    self.extended = true;
                    self.joint_dirty = true;
                }
                Ok(())
            }
            pub(super) fn joint_data(d: &crate::Joint) -> physics::GenericJoint {
                use physics::{GenericJointBuilder, JointAxesMask, JointAxis};
                let mut b = match d.kind {
                    crate::JointKind::Spherical => GenericJointBuilder::new(JointAxesMask::LIN_AXES),
                    crate::JointKind::Spring{length,stiffness,damping} => GenericJointBuilder::new(JointAxesMask::empty()).coupled_axes(JointAxesMask::LIN_AXES).motor_position(JointAxis::LinX,length,stiffness,damping).motor_model(JointAxis::LinX,physics::MotorModel::ForceBased),
                    crate::JointKind::Fixed => {
                        GenericJointBuilder::new(JointAxesMask::LOCKED_FIXED_AXES)
                    }
                    crate::JointKind::Hinge { limits } => {
                        let b = GenericJointBuilder::new(JointAxesMask::LOCKED_REVOLUTE_AXES);
                        if let Some(limits) = limits {
                            b.limits(JointAxis::AngX, limits)
                        } else {
                            b
                        }
                    }
                    crate::JointKind::Distance { length } => {
                        GenericJointBuilder::new(JointAxesMask::empty())
                            .coupled_axes(JointAxesMask::LIN_AXES)
                            .limits(JointAxis::LinX, [length, length])
                    }
                };
                let frame = |f: &crate::JointFrame| {
                    physics::Pose::from_parts(
                        Vector::from_array(std::array::from_fn(|i| f.position[i])),
                        ($rotation)(f.orientation($n).expect("admitted frame"))
                            .expect("admitted rotation"),
                    )
                };
                b = b
                    .local_frame1(frame(&d.frame1))
                    .local_frame2(frame(&d.frame2))
                    .contacts_enabled(d.contacts_enabled);
                b.build()
            }
            fn insert_joint_backend(&mut self, d: &crate::Joint) -> physics::ImpulseJointHandle {
                self.backend.impulse_joints.insert(
                    self.ids[&d.body1].0,
                    self.ids[&d.body2].0,
                    Self::joint_data(d),
                    true,
                )
            }
            fn set_joint_connected(&mut self, id: &str, connected: bool) {
                let r = &self.joints[id];
                if connected == r.handle.is_some() {
                    return;
                }
                let definition = r.definition.clone();
                let handle = r.handle;
                self.joint_dirty = true;
                let new = if connected {
                    Some(self.insert_joint_backend(&definition))
                } else {
                    self.backend
                        .impulse_joints
                        .remove(handle.expect("connected"), true);
                    None
                };
                self.joints.get_mut(id).expect("admitted joint").handle = new;
            }
            fn remove_body_joints(&mut self, body: &str) {
                for id in self.joints_by_body.remove(body).unwrap_or_default() {
                    let r = self.joints.remove(&id).expect("indexed joint");
                    if let Some(h) = r.handle {
                        self.joint_dirty = true;
                        self.backend.impulse_joints.remove(h, true);
                    }
                    let other = if r.definition.body1 == body {
                        &r.definition.body2
                    } else {
                        &r.definition.body1
                    };
                    if let Some(ids) = self.joints_by_body.get_mut(other) {
                        ids.remove(&id);
                        if ids.is_empty() {
                            self.joints_by_body.remove(other);
                        }
                    }
                }
            }
        }
    };
}
pub(crate) use impl_joints;
