//! Physics Server: domain algorithms/state; ECS and authoritative scheduling belong to Runtime Systems.
//! Private backend handles stay in resident engine worlds. No I/O or guest VM.
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
mod body_birth;
mod body_config;
mod shapes;
mod joints;
mod assemblies;
mod checkpoint_advanced;
pub use assemblies::{Assembly,AssemblyKind,AssemblyMode,AssemblyPose,MAX_ASSEMBLIES,MAX_ASSEMBLY_BODIES,MAX_ASSEMBLY_JOINTS};
pub use joints::{Joint,JointFrame,JointKind,MAX_JOINTS};
pub use shapes::{ShapePart, MAX_PARTS};
mod character;
mod planar;
pub use planar::PlanarMovement;
mod definition_identity;
#[cfg(test)]
mod definition_identity_tests;
pub use body_birth::{BodyInit, ColliderConfig, DynamicsConfig};
mod checkpoint;
mod checkpoint_shapes;
mod checkpoint_joints;
mod checkpoint_extended;
mod checkpoint_body_policy;
#[cfg(test)]
mod checkpoint_body_policy_tests;
mod checkpoint_broad_phase;
#[cfg(test)]
mod checkpoint_broad_phase_tests;
mod checkpoint_contact_cache;
#[cfg(test)]
mod checkpoint_contact_cache_tests;
mod checkpoint_contact_graph;
#[cfg(test)]
mod checkpoint_contact_graph_tests;
mod checkpoint_mass;
mod checkpoint_membership;
mod checkpoint_numeric;
#[cfg(test)]
mod checkpoint_solver_bucket_tests;
mod checkpoint_solver_buckets;
mod checkpoint_state_schema;
#[cfg(test)]
mod checkpoint_state_schema_tests;
mod checkpoint_storage;
mod checkpoint_wire;
#[cfg(test)]
mod external_restore_tests;
#[cfg(test)]
mod island_counter_tests;
#[cfg(test)]
mod solver_color_release_tests;
pub use checkpoint_wire::UntrustedCheckpoint;
mod events;
mod queries;
mod terrain;
pub use ai_game_core::physics::MAX_BODIES;
pub use character::{CharacterConfig, CharacterMovement, CharacterSettings};
pub use checkpoint::Checkpoint;
pub use events::{ActiveContact, ContactEvent, ContactWork, MAX_EVENTS};
pub use queries::{MAX_QUERY_HITS, QueryFilter, QueryWork, RayHit};
pub const MAX_COMMANDS: usize = 256;
pub const FIXED_DT: f32 = 1.0 / 60.0;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum Motion {
    Fixed,
    Dynamic,
    Kinematic,
}
#[derive(Clone, Debug, PartialEq)]
pub enum Shape<const N: usize> {
    Compound { parts: Vec<ShapePart<N>> },
    Ball { radius: f32 },
    Box { half_extents: [f32; N] },
    Capsule { half_height: f32, radius: f32 },
    TriMesh { vertices: std::sync::Arc<Vec<[f32; N]>>, triangles: std::sync::Arc<Vec<[u32; 3]>> },
}
#[derive(Clone, Debug, PartialEq)]
pub struct Body<const N: usize> {
    pub id: String,
    pub motion: Motion,
    pub position: [f32; N],
    pub shape: Shape<N>,
    pub density: f32,
    pub restitution: f32,
    pub friction: f32,
    pub sensor: bool,
    pub memberships: u32,
    pub filter: u32,
}
#[derive(Clone, Debug, PartialEq)]
pub enum Command<const N: usize> {
    AssemblyMode {id:String,mode:AssemblyMode},
    AssemblyDrive {id:String,poses:Vec<AssemblyPose>},
    JointConnected {id:String,connected:bool},
    Insert(Body<N>),
    InsertConfigured(BodyInit<N>),
    Remove {
        id: String,
    },
    Velocity {
        id: String,
        value: [f32; N],
    },
    Impulse {
        id: String,
        value: [f32; N],
    },
    Dynamics {
        id: String,
        gravity_scale: f32,
        linear_damping: f32,
    },
    ColliderConfig {
        id: String,
        offset: [f32; N],
        mass: Option<f32>,
    },
    Pose {
        id: String,
        position: [f32; N],
        orientation: Orientation,
    },
}
pub use ai_game_core::physics::{BodyState, Orientation};
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Work {
    pub insertions: u64,
    pub configured_insertions: u64,
    pub removals: u64,
    pub batches: u64,
    pub steps: u64,
    pub checkpoint_captures: u64,
    pub dynamics_updates: u64,
    pub collider_updates: u64,
    pub mass_recomputations: u64,
}
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Error {
    pub code: &'static str,
    pub id: Option<String>,
}
type Result<T> = std::result::Result<T, Error>;
fn error(code: &'static str, id: Option<&str>) -> Error {
    Error {
        code,
        id: id.map(str::to_owned),
    }
}
fn finite<const N: usize>(value: &[f32; N], bound: f32) -> bool {
    value.iter().all(|v| v.is_finite() && v.abs() <= bound)
}
fn valid_id(id: &str) -> bool {
    let Some((namespace, name)) = id.split_once(':') else {
        return false;
    };
    !namespace.is_empty()
        && !name.is_empty()
        && id.len() <= 128
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"_:./-".contains(&b))
}
fn validate<const N: usize>(body: &Body<N>) -> Result<()> {
    if !valid_id(&body.id)
        || !finite(&body.position, 10000.)
        || !queries::valid_shape(&body.shape)
        || (matches!(&body.shape, Shape::TriMesh { .. }) && (body.motion != Motion::Fixed || body.sensor))
        || !body.density.is_finite()
        || !(0.01..=1000.).contains(&body.density)
        || !body.restitution.is_finite()
        || !(0.0..=1.).contains(&body.restitution)
        || !body.friction.is_finite()
        || !(0.0..=1.).contains(&body.friction)
    {
        return Err(error("PHYSICS_BODY_INVALID", Some(&body.id)));
    }
    Ok(())
}

macro_rules! dimension {
    ($name:ident, $backend:ident, $n:literal, $cuboid:expr, $rotation:expr, $orientation:expr) => {
        pub mod $name {
            use super::*;
            events::collision_collector!($backend);
            use $backend::prelude::{
                ColliderBuilder, Group, InteractionGroups, InteractionTestMode, PhysicsWorld,
                RigidBodyBuilder, RigidBodyHandle, Vector,
            };
            /// Canonical backend orientation without constructing a solver world.
            /// # Errors
            /// Rejects an invalid orientation or a mismatched dimension.
            pub fn canonical_orientation(value: Orientation) -> Result<Orientation> {
                ($rotation)(value)
                    .map(|rotation| ($orientation)(&rotation))
                    .ok_or_else(|| error("PHYSICS_POSE_INVALID", None))
            }
            /// Session-owned world. Stable IDs are looked up in O(log bodies).
            pub struct World {
                pub(super) backend: PhysicsWorld,
                pub(super) joints: BTreeMap<String,crate::joints::Record<physics::ImpulseJointHandle>>,
                pub(super) joints_by_body: BTreeMap<String,std::collections::BTreeSet<String>>,
                pub(super) extended: bool,
                pub(super) advanced: Option<crate::assemblies::State>,
                pub(super) joint_dirty:bool,
                pub(super) compound_parts:BTreeMap<String,Vec<String>>,
                pub(super) ids: BTreeMap<String, (RigidBodyHandle, Motion)>,
                capacity: usize,
                tick: u64,
                pub(super) work: Work,
                checkpoint_captures: std::cell::Cell<u64>,
                collider_names: BTreeMap<(u32, u32), String>,
                retired: Vec<(u32, u32)>,
                failed: bool,
                query_work: std::cell::Cell<QueryWork>,
                contact_work: std::cell::Cell<ContactWork>,
            }
            impl std::fmt::Debug for World {
                fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
                    f.debug_struct("PhysicsWorld")
                        .field("bodies", &self.ids.len())
                        .field("tick", &self.tick)
                        .finish_non_exhaustive()
                }
            }
            impl World {
                pub fn new(gravity: [f32; $n], capacity: usize) -> Result<Self> {
                    if capacity == 0 || capacity > MAX_BODIES || !finite(&gravity, 1000.) {
                        return Err(error("PHYSICS_CONFIG_INVALID", None));
                    }
                    let mut backend = PhysicsWorld::new();
                    backend.gravity = Vector::from_array(gravity);
                    backend.integration_parameters.dt = FIXED_DT;
                    Ok(Self {
                        backend,
                        joints:BTreeMap::new(),joints_by_body:BTreeMap::new(),extended:false,advanced:None,joint_dirty:false,compound_parts:BTreeMap::new(),
                        ids: BTreeMap::new(),
                        capacity,
                        tick: 0,
                        work: Work::default(),
                        checkpoint_captures: std::cell::Cell::default(),
                        collider_names: BTreeMap::new(),
                        retired: Vec::new(),
                        failed: false,
                        query_work: std::cell::Cell::default(),
                        contact_work: std::cell::Cell::default(),
                    })
                }
                pub fn tick(&self) -> u64 {
                    self.tick
                }
                pub fn capacity(&self) -> usize {
                    self.capacity
                }
                /// Cold definition identity; no live positions, contacts or handles.
                pub fn world_definition_fingerprint(&self) -> Result<[u8; 32]> {
                    self.ensure_live()?;
                    crate::definition_identity::fingerprint(&(
                        "physics-world-definition/1",
                        $n,
                        self.capacity,
                        &self.backend.gravity,
                        &self.backend.integration_parameters,
                    ))
                }
                /// Cold source-admission identity for immutable authored fields.
                /// Work is bounded by one supported primitive body/collider pair.
                pub fn body_definition_fingerprint(&self, id: &str) -> Result<[u8; 32]> {
                    self.ensure_live()?;
                    let (handle, _) = self
                        .ids
                        .get(id)
                        .ok_or_else(|| error("PHYSICS_BODY_UNKNOWN", Some(id)))?;
                    let body = &self.backend.bodies[*handle];
                    let collider = &self.backend.colliders[body.colliders()[0]];
                    let fingerprint=if self.assembly_body_definition(id){crate::definition_identity::body_with_motion($n,body,collider,Some("Dynamic"))?}else{crate::definition_identity::body($n,body,collider)?};
                    match self.compound_parts.get(id){Some(parts)=>crate::definition_identity::fingerprint(&("physics-compound-definition/1",fingerprint,parts)),None=>Ok(fingerprint)}
                }
                pub fn len(&self) -> usize {
                    self.ids.len()
                }
                pub fn is_empty(&self) -> bool {
                    self.ids.is_empty()
                }
                pub fn work(&self) -> Work {
                    let mut work = self.work;
                    work.checkpoint_captures = self.checkpoint_captures.get();
                    work
                }
                /// Explicit cold-path capture; never called by ordinary step or command batches.
                pub fn checkpoint(&self) -> Result<Checkpoint> {
                    self.ensure_live()?;
                    if self.joint_dirty {return Err(error("PHYSICS_CHECKPOINT_PENDING_JOINTS",None));}
                    let base=(self.tick,self.capacity,&self.ids,&self.backend,&self.collider_names,&self.retired);
                    let saved=if let Some(a)=&self.advanced {checkpoint::capture_advanced($n,&(base,&self.joints,&self.compound_parts,&a.records))?}else if self.extended {checkpoint::capture_extended($n,&(base,&self.joints,&self.compound_parts))?}else{checkpoint::capture($n,&base)?};
                    self.checkpoint_captures
                        .set(self.checkpoint_captures.get() + 1);
                    Ok(saved)
                }
                /// Admit a bounded v2 external container into a fresh world after
                /// semantic preflight and an exact canonical backend roundtrip.
                pub fn restore_untrusted(input: &UntrustedCheckpoint) -> Result<Self> {
                    let admitted = checkpoint::external_candidate($n, input)?;
                    let candidate = Self::restore(&admitted)?;
                    if candidate.checkpoint()?.payload() != admitted.payload() {
                        return Err(error("PHYSICS_SAVE_NONCANONICAL", None));
                    }
                    Ok(candidate)
                }
                /// Restore an opaque engine-issued checkpoint. External data must
                /// use restore_untrusted and its full semantic admission contract.
                pub fn restore(saved: &Checkpoint) -> Result<Self> {
                    type Base=(u64,usize,BTreeMap<String,(RigidBodyHandle,Motion)>,PhysicsWorld,BTreeMap<(u32,u32),String>,Vec<(u32,u32)>);
                    type JointRecords=BTreeMap<String,crate::joints::Record<physics::ImpulseJointHandle>>;
                    let (base,joints,compound_parts,advanced):(Base,JointRecords,BTreeMap<String,Vec<String>>,Option<crate::assemblies::State>)=if saved.policy()==4{let (b,j,c,a):(Base,JointRecords,BTreeMap<String,Vec<String>>,BTreeMap<String,crate::assemblies::Record>)=checkpoint::restore($n,saved)?;(b,j,c,Some(crate::assemblies::State::from_records(a)))}else if saved.policy()==3{let (b,j,c)=checkpoint::restore($n,saved)?;(b,j,c,None)}else{(checkpoint::restore($n,saved)?,BTreeMap::new(),BTreeMap::new(),None)};
                    let (tick,capacity,ids,backend,collider_names,retired)=base;
                    let mut joints_by_body:BTreeMap<String,std::collections::BTreeSet<String>>=BTreeMap::new();
                    for (id,r) in &joints {for body in [&r.definition.body1,&r.definition.body2]{joints_by_body.entry(body.clone()).or_default().insert(id.clone());}}
                    if capacity == 0
                        || capacity > MAX_BODIES
                        || ids.len() > capacity
                        || ids.len() != backend.bodies.len()
                        || backend.integration_parameters.dt != FIXED_DT
                        || tick > 9_007_199_254_740_991
                    {
                        return Err(error("PHYSICS_CHECKPOINT_INVALID", None));
                    }
                    for (id, (handle, _)) in &ids {
                        if !valid_id(id) || backend.bodies.get(*handle).is_none() {
                            return Err(error("PHYSICS_CHECKPOINT_INVALID", Some(id)));
                        }
                    }
                    Ok(Self {
                        backend,
                        joints,joints_by_body,extended:saved.policy()>=3,advanced,joint_dirty:false,compound_parts,
                        ids,
                        capacity,
                        tick,
                        work: Work::default(),
                        checkpoint_captures: std::cell::Cell::default(),
                        collider_names,
                        retired,
                        failed: false,
                        query_work: std::cell::Cell::default(),
                        contact_work: std::cell::Cell::default(),
                    })
                }
                fn ensure_live(&self) -> Result<()> {
                    if self.failed {
                        Err(error("PHYSICS_WORLD_FAILED", None))
                    } else {
                        Ok(())
                    }
                }
                pub fn read(&self, id: &str) -> Result<BodyState<$n>> {
                    self.ensure_live()?;
                    let (handle, _) = self
                        .ids
                        .get(id)
                        .ok_or_else(|| error("PHYSICS_BODY_UNKNOWN", Some(id)))?;
                    let body = &self.backend.bodies[*handle];
                    Ok(BodyState {
                        position: body.translation().to_array(),
                        velocity: body.linvel().to_array(),
                        orientation: ($orientation)(body.rotation()),
                    })
                }
                /// World-space bounds of the admitted collider; no backend handles escape.
                pub fn body_bounds(&self, id: &str) -> Result<([f32; $n], [f32; $n])> {
                    self.ensure_live()?;
                    let (handle, _) = self.ids.get(id).ok_or_else(|| error("PHYSICS_BODY_UNKNOWN", Some(id)))?;
                    let collider = self.backend.bodies[*handle].colliders()[0];
                    let aabb = self.backend.colliders[collider].compute_aabb();
                    Ok((aabb.mins.to_array(), aabb.maxs.to_array()))
                }
                /// Cold binding discovery; backend handles remain private.
                pub fn motion(&self, id: &str) -> Result<Motion> {
                    self.ensure_live()?;
                    self.ids
                        .get(id)
                        .map(|(_, motion)| *motion)
                        .ok_or_else(|| error("PHYSICS_BODY_UNKNOWN", Some(id)))
                }
                /// Read-only admission for deferred commands. O(C log(B+C)) work and
                /// O(C) touched-ID storage, C <= MAX_COMMANDS; no solver snapshot.
                /// Success is not a reservation: apply revalidates against its current world.
                pub fn validate_commands(&self, commands: &[Command<$n>]) -> Result<()> {
                    self.ensure_live()?;
                    if commands.len() > MAX_COMMANDS {
                        return Err(error("PHYSICS_COMMAND_LIMIT", None));
                    }
                    if self.retired.len()
                        + commands
                            .iter()
                            .filter(|c| matches!(c, Command::Remove { .. }))
                            .count()
                        > MAX_BODIES
                    {
                        return Err(error("PHYSICS_RETIRED_LIMIT", None));
                    }
                    self.validate_assembly_batch(commands)?;
                    let mut touched: BTreeMap<&str, Option<Motion>> = BTreeMap::new();
                    let mut count = self.ids.len();
                    let mut removed_bodies=std::collections::BTreeSet::new();
                    for command in commands {
                        let id = match command {
                            Command::Insert(body)
                            | Command::InsertConfigured(BodyInit { body, .. }) => body.id.as_str(),
                            Command::AssemblyMode {id,..}|Command::AssemblyDrive{id,..}|Command::JointConnected {id,..}
                            | Command::Remove { id }
                            | Command::Velocity { id, .. }
                            | Command::Pose { id, .. }
                            | Command::Dynamics { id, .. }
                            | Command::ColliderConfig { id, .. }
                            | Command::Impulse { id, .. } => id.as_str(),
                        };
                        let motion = touched
                            .get(id)
                            .copied()
                            .unwrap_or_else(|| self.ids.get(id).map(|(_, motion)| *motion));
                        match command {
                            Command::AssemblyMode{id,..}|Command::AssemblyDrive{id,..}=>{self.assembly(id)?;}
                            Command::JointConnected {..}=>{
                                let (d,_)=self.joint(id)?;
                                if [&d.body1,&d.body2].iter().any(|body|removed_bodies.contains(body.as_str())||touched.get(body.as_str()).is_some_and(Option::is_none)){return Err(error("PHYSICS_JOINT_ENDPOINT_REMOVED",Some(id)));}
                            }
                            Command::ColliderConfig { offset, mass, .. } => {
                                let motion = motion
                                    .ok_or_else(|| error("PHYSICS_BODY_UNKNOWN", Some(id)))?;
                                if mass.is_some() && motion != Motion::Dynamic {
                                    return Err(error("PHYSICS_MOTION_INVALID", Some(id)));
                                }
                                if !finite(offset, 1000.)
                                    || mass.is_some_and(|mass| {
                                        !mass.is_finite() || !(0.01..=1000.).contains(&mass)
                                    })
                                {
                                    return Err(error("PHYSICS_COLLIDER_CONFIG_INVALID", Some(id)));
                                }
                            }
                            Command::Dynamics {
                                gravity_scale,
                                linear_damping,
                                ..
                            } => {
                                let motion = motion
                                    .ok_or_else(|| error("PHYSICS_BODY_UNKNOWN", Some(id)))?;
                                if motion != Motion::Dynamic {
                                    return Err(error("PHYSICS_MOTION_INVALID", Some(id)));
                                }
                                if !gravity_scale.is_finite()
                                    || gravity_scale.abs() > 1000.
                                    || !linear_damping.is_finite()
                                    || !(0.0..=1000.).contains(linear_damping)
                                {
                                    return Err(error("PHYSICS_DYNAMICS_INVALID", Some(id)));
                                }
                            }
                            Command::Pose {
                                position,
                                orientation,
                                ..
                            } => {
                                if motion.is_none() {
                                    return Err(error("PHYSICS_BODY_UNKNOWN", Some(id)));
                                }
                                if !finite(position, 10000.) || ($rotation)(*orientation).is_none()
                                {
                                    return Err(error("PHYSICS_POSE_INVALID", Some(id)));
                                }
                            }
                            Command::Insert(body)
                            | Command::InsertConfigured(BodyInit { body, .. }) => {
                                if let Command::InsertConfigured(init) = command {
                                    init.validate()?;
                                    if ($rotation)(init.orientation).is_none() {
                                        return Err(error("PHYSICS_POSE_INVALID", Some(id)));
                                    }
                                } else {
                                    validate(body)?;
                                }
                                if motion.is_some() {
                                    return Err(error("PHYSICS_BODY_EXISTS", Some(id)));
                                }
                                count += 1;
                                if count > self.capacity {
                                    return Err(error("PHYSICS_BODY_LIMIT", Some(id)));
                                }
                                touched.insert(id, Some(body.motion));
                            }
                            Command::Remove { .. } => {
                                if motion.is_none() {
                                    return Err(error("PHYSICS_BODY_UNKNOWN", Some(id)));
                                }
                                touched.insert(id, None);removed_bodies.insert(id);
                                count -= 1;
                            }
                            Command::Velocity { value, .. } | Command::Impulse { value, .. } => {
                                let motion = motion
                                    .ok_or_else(|| error("PHYSICS_BODY_UNKNOWN", Some(id)))?;
                                if motion == Motion::Fixed
                                    || (matches!(command, Command::Impulse { .. })
                                        && motion != Motion::Dynamic)
                                {
                                    return Err(error("PHYSICS_MOTION_INVALID", Some(id)));
                                }
                                if !finite(value, 1000.) {
                                    return Err(error("PHYSICS_VECTOR_INVALID", Some(id)));
                                }
                            }
                        }
                    }
                    Ok(())
                }
                fn set_pose(&mut self,id:&str,position:[f32;$n],orientation:Orientation) {
                                let body = &mut self.backend.bodies[self.ids[id].0];
                                let position = Vector::from_array(position);
                                // An unchanged backend orientation must not drift through
                                // repeated normalization (e.g. character translation only).
                                let rotation = if orientation == ($orientation)(body.rotation()) {
                                    *body.rotation()
                                } else {
                                    ($rotation)(orientation).expect("preflighted rotation")
                                };
                                if body.translation() == position && *body.rotation() == rotation {
                                    return;
                                }
                                body.set_translation(position, true);
                                body.set_rotation(rotation, true);
                                for handle in body.colliders() {
                                    let collider = &mut self.backend.colliders[*handle];
                                    collider.set_position(
                                        *body.position()
                                            * *collider
                                                .position_wrt_parent()
                                                .expect("attached collider"),
                                    );
                                    self.backend.broad_phase.set_aabb(
                                        &self.backend.integration_parameters,
                                        *handle,
                                        collider.compute_aabb(),
                                    );
                                    let mut work = self.query_work.get();
                                    work.pose_leaf_updates += 1;
                                    self.query_work.set(work);
                                }
                }
                /// Validate once, then mutate the backend; no whole-world copy.
                pub fn apply(&mut self, commands: &[Command<$n>]) -> Result<()> {
                    self.validate_commands(commands)?;
                    for command in commands {
                        match command {
                            Command::AssemblyMode{id,mode}=>self.set_assembly_mode(id,*mode),
                            Command::AssemblyDrive{poses,..}=>self.drive_assembly(poses),
                            Command::JointConnected{id,connected}=>self.set_joint_connected(id,*connected),
                            Command::ColliderConfig { id, offset, mass } => {
                                self.configure_collider(id, *offset, *mass);
                            }
                            Command::Dynamics {
                                id,
                                gravity_scale,
                                linear_damping,
                            } => {
                                let body = &self.backend.bodies[self.ids[id].0];
                                if body.gravity_scale() != *gravity_scale
                                    || body.linear_damping() != *linear_damping
                                {
                                    let body = &mut self.backend.bodies[self.ids[id].0];
                                    body.set_gravity_scale(*gravity_scale, true);
                                    body.set_linear_damping(*linear_damping);
                                    body.wake_up(true);
                                    self.work.dynamics_updates += 1;
                                }
                            }
                            Command::Pose {
                                id,
                                position,
                                orientation,
                            } => {
                                self.set_pose(id,*position,*orientation);
                            }
                            Command::Insert(body)
                            | Command::InsertConfigured(BodyInit { body, .. }) => {
                                let mut rigid = match body.motion {
                                    Motion::Fixed => RigidBodyBuilder::fixed(),
                                    Motion::Dynamic => RigidBodyBuilder::dynamic(),
                                    Motion::Kinematic => {
                                        RigidBodyBuilder::kinematic_velocity_based()
                                    }
                                }
                                .translation(Vector::from_array(body.position));
                                let mut collider = Self::collider_shape(&body.shape).map_err(|e|error(e.code,Some(&body.id)))?
                                .density(body.density)
                                .restitution(body.restitution)
                                .friction(body.friction)
                                .sensor(body.sensor)
                                .active_events(physics::ActiveEvents::COLLISION_EVENTS)
                                .collision_groups(InteractionGroups::new(
                                    Group::from_bits_retain(body.memberships),
                                    Group::from_bits_retain(body.filter),
                                    InteractionTestMode::And,
                                ));
                                if let Command::InsertConfigured(init) = command {
                                    rigid = rigid
                                        .pose(physics::Pose::from_parts(
                                            Vector::from_array(body.position),
                                            ($rotation)(init.orientation)
                                                .expect("preflighted rotation"),
                                        ))
                                        .linvel(Vector::from_array(init.velocity));
                                    if let Some(config) = init.dynamics {
                                        rigid = rigid
                                            .gravity_scale(config.gravity_scale)
                                            .linear_damping(config.linear_damping);
                                    }
                                    if let Some(config) = init.collider {
                                        collider =
                                            collider.translation(Vector::from_array(config.offset));
                                        if let Some(mass) = config.mass {
                                            collider = collider.mass(mass);
                                        }
                                    }
                                    self.work.configured_insertions += 1;
                                }
                                if let Shape::Compound{parts}=&body.shape{self.extended=true;self.compound_parts.insert(body.id.clone(),parts.iter().map(|p|p.id.clone()).collect());}
                                let (handle, collider) = self.backend.insert(rigid, collider);
                                self.backend.broad_phase.set_aabb(
                                    &self.backend.integration_parameters,
                                    collider,
                                    self.backend.colliders[collider].compute_aabb(),
                                );
                                let mut query_work = self.query_work.get();
                                query_work.insertion_leaf_updates += 1;
                                self.query_work.set(query_work);
                                self.collider_names
                                    .insert(collider.into_raw_parts(), body.id.clone());
                                self.ids.insert(body.id.clone(), (handle, body.motion));
                                self.work.insertions += 1;
                            }
                            Command::Remove { id } => {
                                self.remove_body_assembly(id);
                                self.remove_body_joints(id);self.compound_parts.remove(id);
                                let (handle, _) = self.ids.remove(id).expect("preflighted removal");
                                for collider in self.backend.bodies[handle].colliders() {
                                    self.retired.push(collider.into_raw_parts());
                                }
                                self.backend.remove_body(handle);
                                self.work.removals += 1;
                            }
                            Command::Velocity { id, value } => {
                                self.backend.bodies[self.ids[id].0]
                                    .set_linvel(Vector::from_array(*value), true);
                            }
                            Command::Impulse { id, value } => {
                                self.backend.bodies[self.ids[id].0]
                                    .apply_impulse(Vector::from_array(*value), true);
                            }
                        }
                    }
                    if !commands.is_empty() {
                        self.work.batches += 1;
                    }
                    Ok(())
                }
                /// Traverse the committed resident narrow-phase graph. Sleeping
                /// solid contacts and true sensor intersections are retained.
                /// No solver checkpoint, secondary pair table or body snapshot.
                pub fn active_contacts(&self) -> Result<Vec<ActiveContact>> {
                    let mut work = self.contact_work.get();
                    work.active_contact_scans += 1;
                    self.contact_work.set(work);
                    self.ensure_live()?;
                    let mut active = Vec::new();
                    let mut add = |first: $backend::prelude::ColliderHandle,
                                   second: $backend::prelude::ColliderHandle,
                                   sensor: bool|
                     -> Result<()> {
                        if active.len() == MAX_EVENTS {
                            return Err(error("PHYSICS_EVENT_LIMIT", None));
                        }
                        let a = self
                            .collider_names
                            .get(&first.into_raw_parts())
                            .ok_or_else(|| error("PHYSICS_EVENT_IDENTITY", None))?;
                        let b = self
                            .collider_names
                            .get(&second.into_raw_parts())
                            .ok_or_else(|| error("PHYSICS_EVENT_IDENTITY", None))?;
                        let (a, b) = if a <= b { (a, b) } else { (b, a) };
                        active.push(ActiveContact {
                            a: a.clone(),
                            b: b.clone(),
                            sensor,
                        });
                        Ok(())
                    };
                    for pair in self.backend.contact_pairs() {
                        let mut work = self.contact_work.get();
                        work.contact_pair_candidates += 1;
                        self.contact_work.set(work);
                        if pair.has_any_active_contact() {
                            add(pair.collider1, pair.collider2, false)?;
                        }
                    }
                    for (first, _, second, _, intersecting) in self.backend.intersection_pairs() {
                        let mut work = self.contact_work.get();
                        work.intersection_pair_candidates += 1;
                        self.contact_work.set(work);
                        if intersecting {
                            add(first, second, true)?;
                        }
                    }
                    active.sort();
                    if active.windows(2).any(|pair| pair[0] == pair[1]) {
                        return Err(error("PHYSICS_EVENT_IDENTITY", None));
                    }
                    let mut work = self.contact_work.get();
                    work.active_contacts_returned += active.len() as u64;
                    self.contact_work.set(work);
                    Ok(active)
                }
                pub fn contact_work(&self) -> ContactWork {
                    self.contact_work.get()
                }
                pub fn step(&mut self, expected_tick: u64) -> Result<Vec<ContactEvent>> {
                    self.ensure_live()?;
                    if expected_tick != self.tick {
                        return Err(error("PHYSICS_TICK_CONFLICT", None));
                    }
                    if self.tick >= 9_007_199_254_740_991 {
                        return Err(error("PHYSICS_TICK_LIMIT", None));
                    }
                    let collector = Collector {
                        names: &self.collider_names,
                        result: std::sync::Mutex::new((Vec::new(), None)),
                    };
                    self.backend.step_with_events(&(), &collector);
                    self.joint_dirty=false;
                    let (mut events, failure) = collector
                        .result
                        .into_inner()
                        .expect("single-threaded physics events");
                    if let Some(code) = failure {
                        self.failed = true;
                        return Err(error(code, None));
                    }
                    events.sort();
                    for key in self.retired.drain(..) {
                        self.collider_names.remove(&key);
                    }
                    self.tick += 1;
                    self.work.steps += 1;
                    let mut work = self.contact_work.get();
                    work.changed_events_returned += events.len() as u64;
                    self.contact_work.set(work);
                    Ok(events)
                }
            }
            queries::impl_queries!($n, $cuboid);
            shapes::impl_shapes!($n, $cuboid, $rotation);
            joints::impl_joints!($n,$rotation);
            assemblies::impl_assemblies!($n,$rotation);
            body_config::impl_config!($n);
        }
    };
}
dimension!(
    two,
    rapier2d,
    2,
    |v: [f32; 2]| { rapier2d::prelude::ColliderBuilder::cuboid(v[0], v[1]) },
    |v: Orientation| match v {
        Orientation::Angle(angle) if angle.is_finite() && angle.abs() <= std::f32::consts::TAU =>
            Some(rapier2d::math::Rotation::from_angle(angle)),
        _ => None,
    },
    |v: &rapier2d::math::Rotation| Orientation::Angle(v.angle())
);
dimension!(
    three,
    rapier3d,
    3,
    |v: [f32; 3]| { rapier3d::prelude::ColliderBuilder::cuboid(v[0], v[1], v[2]) },
    |v: Orientation| match v {
        Orientation::Quaternion(q)
            if finite(&q, 1.) && (q.iter().map(|v| v * v).sum::<f32>() - 1.).abs() <= 0.0001 =>
            Some(rapier3d::math::Rotation::from_array(q).normalize()),
        _ => None,
    },
    |v: &rapier3d::math::Rotation| Orientation::Quaternion(v.to_array())
);

#[cfg(test)]
mod active_contact_tests;
#[cfg(test)]
mod compound_joint_tests;
#[cfg(test)]
mod body_birth_tests;
#[cfg(test)]
mod body_config_tests;
#[cfg(test)]
mod capsule_tests;
#[cfg(test)]
mod character_slope_tests;
#[cfg(test)]
mod character_tests;
#[cfg(test)]
mod command_preflight_tests;
#[cfg(test)]
mod contact_work_tests;
#[cfg(test)]
mod dynamics_tests;
#[cfg(test)]
mod query_tests;
#[cfg(test)]
mod tests;

/// The implemented subset, not device or performance qualification.
pub fn capability_declaration() -> ai_game_core::capabilities::Declaration {
    ai_game_core::capabilities::Declaration {
        id: "server:physics-basic", contract: 1, provider: "ai-game-physics",
        scope: "2D/3D rigid bodies, existing shapes/queries/character controller; no compound bodies or joints",
        sdk: ai_game_core::capabilities::SdkAccess::Exposed,
        requires: &[],
    }
}

/// Additive capability; existing physics-basic/1 remains unchanged.
pub fn compound_joint_capability_declaration()->ai_game_core::capabilities::Declaration {
    ai_game_core::capabilities::Declaration{id:"server:physics-compound-joints",contract:1,provider:"ai-game-physics",scope:"native-scene-physics/3: bounded primitive compounds and fixed/hinge/distance joints in 2D/3D; committed-boundary solver saves /3; no joint prefabs, streaming endpoints, motors or multibody joints",sdk:ai_game_core::capabilities::SdkAccess::Exposed,requires:&[("server:physics-basic",1)]}
}

#[cfg(test)]
mod compound_joint_checkpoint_tests;

#[cfg(test)]
mod planar_tests;

#[cfg(test)]
mod assembly_tests;

/// Explicit bounded 3D assemblies; not full soft-mesh, vehicle or device qualification.
pub fn assembly_capability_declaration()->ai_game_core::capabilities::Declaration {
    ai_game_core::capabilities::Declaration{id:"server:physics-assemblies",contract:1,provider:"ai-game-physics",scope:"native-scene-physics/4: 3D rigid-bone ragdoll authority, spherical/spring joints and nodal spring soft bodies; complete solver saves /4; no skinned retargeting, cloth mesh, FEM, tearing, vehicles or streaming assemblies",sdk:ai_game_core::capabilities::SdkAccess::Exposed,requires:&[("server:physics-compound-joints",1)]}
}
