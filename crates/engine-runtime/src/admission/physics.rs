//! Cold, versioned solver source. No backend handles or unchecked checkpoint bytes.
use super::{ComponentKey, ComponentValidator, ExecutionError, NativeExecution, error};
use ai_game_physics::{Body, Command, Motion, Orientation, Shape};
use serde::Deserialize;
mod component_pose;
pub(crate) mod prefabs;
use component_pose::ComponentPhysicsWorld;
pub use prefabs::PhysicsPrefabSource;

#[derive(Debug, Deserialize, serde::Serialize)]
#[serde(tag = "version", deny_unknown_fields)]
pub enum PhysicsSource {
    #[serde(rename = "native-physics/1")]
    V1 { world: PhysicsWorldSource },
    #[serde(rename = "native-physics/2")]
    V2 { world: PhysicsWorldSource },
    #[serde(rename = "native-physics/3")]
    V3 { world: ComponentPhysicsWorld },
    #[serde(rename = "native-physics/4")]
    V4 { world: ComponentPhysicsWorld },
    #[serde(rename = "native-physics/5")]
    V5 { world: ComponentPhysicsWorld, joints: Vec<ai_game_physics::Joint> },
    #[serde(rename = "native-physics/6")]
    V6 {world:ComponentPhysicsWorld,joints:Vec<ai_game_physics::Joint>,assemblies:Vec<ai_game_physics::Assembly>},
    #[serde(skip)]
    PreparedV6 {world:PhysicsWorldSource,joints:Vec<ai_game_physics::Joint>,assemblies:Vec<ai_game_physics::Assembly>},
    #[serde(skip)]
    PreparedV5 { world: PhysicsWorldSource, joints: Vec<ai_game_physics::Joint> },
}

#[derive(Debug, Deserialize, serde::Serialize)]
#[serde(tag = "dimension", deny_unknown_fields)]
pub enum PhysicsWorldSource {
    #[serde(rename = "2d")]
    Two {
        gravity: [f32; 2],
        capacity: usize,
        bodies: Vec<PhysicsBody<2>>,
    },
    #[serde(rename = "3d")]
    Three {
        gravity: [f32; 3],
        capacity: usize,
        bodies: Vec<PhysicsBody<3>>,
    },
}

#[derive(Debug, Deserialize, serde::Serialize)]
#[serde(rename_all = "snake_case")]
pub enum PhysicsMotion {
    Fixed,
    Dynamic,
    Kinematic,
}

#[derive(Debug, Deserialize, serde::Serialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum PhysicsOrientation {
    Angle { radians: f32 },
    Quaternion { xyzw: [f32; 4] },
}

#[derive(Debug, Deserialize, serde::Serialize)]
#[serde(
    tag = "kind",
    rename_all = "snake_case",
    deny_unknown_fields,
    bound(
        deserialize = "[f32; N]: Deserialize<'de>",
        serialize = "[f32; N]: serde::Serialize"
    )
)]
pub enum PhysicsShape<const N: usize> {
    Compound { parts: Vec<PhysicsPart<N>> },
    Ball { radius: f32 },
    Box { half_extents: [f32; N] },
    Capsule { half_height: f32, radius: f32 },
    Heightfield { surface: ai_game_core::terrain::Surface, component: ComponentKey },
}

#[derive(Debug, Deserialize, serde::Serialize)]
#[serde(deny_unknown_fields,bound(deserialize="[f32; N]: Deserialize<'de>",serialize="[f32; N]: serde::Serialize"))]
pub struct PhysicsPart<const N:usize> {
    id:String, position:[f32;N], orientation:PhysicsOrientation, shape:Primitive<N>,
}
#[derive(Debug, Deserialize, serde::Serialize)]
#[serde(tag="kind",rename_all="snake_case",deny_unknown_fields,bound(deserialize="[f32; N]: Deserialize<'de>",serialize="[f32; N]: serde::Serialize"))]
pub enum Primitive<const N:usize>{Ball{radius:f32},Box{half_extents:[f32;N]},Capsule{half_height:f32,radius:f32}}
impl<const N:usize> PhysicsPart<N>{
    fn into_server(self)->ai_game_physics::ShapePart<N>{ai_game_physics::ShapePart{
        id:self.id,position:self.position,orientation:match self.orientation{PhysicsOrientation::Angle{radians}=>Orientation::Angle(radians),PhysicsOrientation::Quaternion{xyzw}=>Orientation::Quaternion(xyzw)},
        shape:match self.shape{Primitive::Ball{radius}=>Shape::Ball{radius},Primitive::Box{half_extents}=>Shape::Box{half_extents},Primitive::Capsule{half_height,radius}=>Shape::Capsule{half_height,radius}}
    }}
}

#[derive(Debug, Deserialize, serde::Serialize)]
#[serde(
    deny_unknown_fields,
    bound(
        deserialize = "[f32; N]: Deserialize<'de>",
        serialize = "[f32; N]: serde::Serialize"
    )
)]
pub struct PhysicsBody<const N: usize> {
    id: String,
    transform: ComponentKey,
    motion: PhysicsMotion,
    position: [f32; N],
    velocity: [f32; N],
    orientation: PhysicsOrientation,
    shape: PhysicsShape<N>,
    density: f32,
    restitution: f32,
    friction: f32,
    sensor: bool,
    memberships: u32,
    filter: u32,
    dynamics: Option<PhysicsDynamics>,
    collider: Option<PhysicsCollider<N>>,
}

#[derive(Debug, Deserialize, serde::Serialize)]
#[serde(
    deny_unknown_fields,
    bound(
        deserialize = "[f32; N]: Deserialize<'de>",
        serialize = "[f32; N]: serde::Serialize"
    )
)]
pub struct PhysicsCollider<const N: usize> {
    offset: [f32; N],
    mass: Option<f32>,
}

#[derive(Debug, Deserialize, serde::Serialize)]
#[serde(deny_unknown_fields)]
pub struct PhysicsDynamics {
    gravity_scale: f32,
    linear_damping: f32,
}

fn backend(e: ai_game_physics::Error) -> ExecutionError {
    error(
        e.code,
        format!(
            "Physics source body: {}",
            e.id.unwrap_or_else(|| "<world>".into())
        ),
    )
}

impl<const N: usize> PhysicsBody<N> {
    fn commands(
        self,
        dynamics_selected: bool,
        compound_selected: bool,
    ) -> Result<(ComponentKey, Vec<Command<N>>), ExecutionError> {
        let motion = match self.motion {
            PhysicsMotion::Fixed => Motion::Fixed,
            PhysicsMotion::Dynamic => Motion::Dynamic,
            PhysicsMotion::Kinematic => Motion::Kinematic,
        };
        if self.dynamics.is_some() != (dynamics_selected && motion == Motion::Dynamic) {
            return Err(error(
                "SDK_PHYSICS_DYNAMICS_SELECTION",
                "native-physics/2 requires dynamics on dynamic bodies only; /1 has no dynamics selection".into(),
            ));
        }
        if !dynamics_selected && self.collider.is_some() {
            return Err(error(
                "SDK_PHYSICS_COLLIDER_SELECTION",
                "Collider configuration requires native-physics/2".into(),
            ));
        }
        if motion == Motion::Fixed && self.velocity.iter().any(|v| *v != 0.) {
            return Err(error(
                "PHYSICS_MOTION_INVALID",
                "Fixed source body has velocity".into(),
            ));
        }
        let orientation = match self.orientation {
            PhysicsOrientation::Angle { radians } => Orientation::Angle(radians),
            PhysicsOrientation::Quaternion { xyzw } => Orientation::Quaternion(xyzw),
        };
        let shape = match self.shape {
            PhysicsShape::Compound { parts } => {
                if !compound_selected {return Err(error("SDK_PHYSICS_COMPOUND_SELECTION","Compound shapes require native-physics/5".into()));}
                Shape::Compound{parts:parts.into_iter().map(PhysicsPart::into_server).collect()}
            },
            PhysicsShape::Heightfield { surface, .. } => {
                if N != 3 || motion != Motion::Fixed || self.sensor
                    || !matches!(orientation,Orientation::Quaternion([0.,0.,0.,1.]))
                    || self.collider.as_ref().is_some_and(|c|c.offset.iter().any(|v|*v!=0.) || c.mass.is_some()) {
                    return Err(error("TERRAIN_PHYSICS_COMPOSITION",self.id));
                }
                let mesh=surface.prepare().map_err(|e|error(e,e.into()))?.geometry();
                Shape::TriMesh { vertices: std::sync::Arc::new(mesh.vertices.into_iter().map(|v|std::array::from_fn(|i|v[i])).collect()),
                    triangles:std::sync::Arc::new(mesh.triangles) }
            },
            PhysicsShape::Ball { radius } => Shape::Ball { radius },
            PhysicsShape::Box { half_extents } => Shape::Box { half_extents },
            PhysicsShape::Capsule {
                half_height,
                radius,
            } => Shape::Capsule {
                half_height,
                radius,
            },
        };
        let commands = vec![Command::InsertConfigured(ai_game_physics::BodyInit {
            body: Body {
                id: self.id,
                motion,
                position: self.position,
                shape,
                density: self.density,
                restitution: self.restitution,
                friction: self.friction,
                sensor: self.sensor,
                memberships: self.memberships,
                filter: self.filter,
            },
            orientation,
            velocity: self.velocity,
            collider: self
                .collider
                .map(|collider| ai_game_physics::ColliderConfig {
                    offset: collider.offset,
                    mass: collider.mass,
                }),
            dynamics: self
                .dynamics
                .map(|dynamics| ai_game_physics::DynamicsConfig {
                    gravity_scale: dynamics.gravity_scale,
                    linear_damping: dynamics.linear_damping,
                }),
        })];
        Ok((self.transform, commands))
    }
}

impl PhysicsSource {
    pub(super) fn prepare<V: ComponentValidator>(
        self,
        components: super::ResidentComponents<V>,
        engine_owned: &super::BTreeSet<ComponentKey>,
    ) -> Result<(Self, super::ResidentComponents<V>, bool), ExecutionError> {
        match self {
            Self::V3 { world } => {
                let (world, components) = component_pose::prepare(world, components, engine_owned)?;
                Ok((Self::V2 { world }, components, false))
            }
            Self::V4 { world } => {
                let (world, components) = component_pose::prepare(world, components, engine_owned)?;
                Ok((Self::V2 { world }, components, true))
            }
            Self::V6{world,joints,assemblies}=>{
                if !matches!(&world,ComponentPhysicsWorld::Three{..}){return Err(error("PHYSICS_ADVANCED_SELECTION","Advanced assemblies require 3D".into()));}
                let (world,components)=component_pose::prepare(world,components,engine_owned)?;Ok((Self::PreparedV6{world,joints,assemblies},components,true))
            }
            Self::V5{world,joints} => {
                let (world,components)=component_pose::prepare(world,components,engine_owned)?;
                Ok((Self::PreparedV5{world,joints},components,true))
            }
            source => Ok((source, components, false)),
        }
    }
    /// Install a fully private candidate. Failure never publishes a partial solver.
    /// # Errors
    /// Rejects invalid bodies, source/component disagreement or missing ownership.
    pub fn install<V: ComponentValidator + 'static>(
        self,
        execution: NativeExecution<V>,
        residency: Option<crate::native_execution::PhysicsResidencySource>,
    ) -> Result<NativeExecution<V>, ExecutionError> {
        self.install_observed(execution, residency, &mut |_| {})
    }
    pub(super) fn install_observed<V: ComponentValidator + 'static>(
        self, execution: NativeExecution<V>,
        residency: Option<crate::native_execution::PhysicsResidencySource>,
        observed: &mut impl FnMut(&'static str),
    ) -> Result<NativeExecution<V>, ExecutionError> {
        let (world_source, dynamics_selected, compound_selected, mut joints, assemblies) = match self {
            Self::V1 { world } => (world, false, false, Vec::new(), None),
            Self::V2 { world } => (world, true, false, Vec::new(), None),
            Self::PreparedV5 {world,joints} => (world,true,true,joints,None),
            Self::PreparedV6{world,joints,assemblies}=>(world,true,true,joints,Some(assemblies)),
            Self::V3 { .. } | Self::V4 { .. } | Self::V5 { .. } | Self::V6{..} => {
                return Err(error(
                    "SDK_PHYSICS_PREPARATION_REQUIRED",
                    "Component poses must be prepared by NativeProgram before execution".into(),
                ));
            }
        };
        if joints.len()>ai_game_physics::MAX_JOINTS {return Err(error("PHYSICS_JOINT_LIMIT","Too many source joints".into()));}
        if !joints.is_empty() && residency.is_some(){return Err(error("SDK_PHYSICS_JOINT_RESIDENCY_UNSUPPORTED","Joint endpoints must remain resident".into()));}
        if assemblies.is_some()&&residency.is_some(){return Err(error("SDK_PHYSICS_ASSEMBLY_RESIDENCY_UNSUPPORTED","Assemblies require resident endpoints".into()));}
        joints.sort_by(|a,b|a.id.cmp(&b.id));
        macro_rules! install {
            ($dimension:ident, $method:ident, $residency_method:ident, $gravity:expr, $capacity:expr, $bodies:expr) => {{
                let mut bodies = $bodies;
                if bodies.len() > $capacity || bodies.len() > ai_game_physics::MAX_BODIES {
                    return Err(error("PHYSICS_CAPACITY", "Too many source bodies".into()));
                }
                bodies.sort_by(|a, b| a.id.cmp(&b.id));
                let mut world = ai_game_physics::$dimension::World::new($gravity, $capacity)
                    .map_err(backend)?;
                let mut bindings = Vec::with_capacity(bodies.len());
                let mut terrain=Vec::new();
                let mut definitions=Vec::new();
                for body in bodies {
                    let id = body.id.clone();
                    if let PhysicsShape::Heightfield{surface,component}=&body.shape {
                        if component.object!=id || body.position.len() != 3 {return Err(error("TERRAIN_PHYSICS_COMPOSITION",id));}
                        terrain.push((id.clone(),component.clone(),std::array::from_fn(|i|body.position.get(i).copied().unwrap_or(0.)),surface.clone()));
                    }
                    let (key, commands) = body.commands(dynamics_selected,compound_selected)?;
                    if residency.is_some() { for command in &commands { if let Command::InsertConfigured(body) = command { definitions.push(body.clone()); } } }
                    world.apply(&commands).map_err(backend)?;
                    bindings.push((id, key));
                }
                if compound_selected {world.select_compound_joints().map_err(backend)?;}
                if assemblies.is_some(){world.select_advanced_physics().map_err(backend)?;}
                for batch in joints.chunks(ai_game_physics::MAX_COMMANDS){world.define_joints(batch).map_err(backend)?;}
                if let Some(definitions)=&assemblies{world.define_assemblies(definitions).map_err(backend)?;}
                observed("runtime-physics-source-bodies");
                let mut execution=execution.$method(world, bindings, observed)?;
                observed("runtime-physics-bindings");
                execution=execution.with_terrain_surfaces(terrain)?;
                observed("runtime-physics-terrain");
                if let Some(source)=residency {execution.$residency_method(source,definitions,observed)?;}
                observed("runtime-physics-residency");
                Ok(execution)
            }};
        }
        match world_source {
            PhysicsWorldSource::Two {
                gravity,
                capacity,
                bodies,
            } => install!(two, with_physics2d_observed, install_residency2d, gravity, capacity, bodies),
            PhysicsWorldSource::Three {
                gravity,
                capacity,
                bodies,
            } => install!(three, with_physics3d_observed, install_residency3d, gravity, capacity, bodies),
        }
    }
}

/// # Errors
/// Component-only checkpoints cannot reconstruct a source-selected solver.
pub fn validate_physics_restore(source: Option<&PhysicsSource>) -> Result<(), ExecutionError> {
    if source.is_some() {
        Err(error(
            "SDK_PHYSICS_SAVE_UNAVAILABLE",
            "Complete solver persistence is not installed".into(),
        ))
    } else {
        Ok(())
    }
}
