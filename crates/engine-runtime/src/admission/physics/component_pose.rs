//! Explicit /3 cold compilation: transform components are the only pose source.
use super::{
    ComponentKey, ComponentValidator, ExecutionError, PhysicsBody, PhysicsCollider,
    PhysicsDynamics, PhysicsMotion, PhysicsOrientation, PhysicsShape, PhysicsWorldSource, error,
};
use crate::native_components::{observation::CommittedComponent, PhysicsTransform, ResidentComponents};
use ai_game_physics::{BodyState, Orientation};
use serde::Deserialize;
use serde_json::Value;
use std::collections::BTreeSet;

#[derive(Debug, Deserialize, serde::Serialize)]
#[serde(tag = "dimension", deny_unknown_fields)]
pub enum ComponentPhysicsWorld {
    #[serde(rename = "2d")]
    Two {
        gravity: [f32; 2],
        capacity: usize,
        bodies: Vec<ComponentBody<2>>,
    },
    #[serde(rename = "3d")]
    Three {
        gravity: [f32; 3],
        capacity: usize,
        bodies: Vec<ComponentBody<3>>,
    },
}

#[derive(Debug, Deserialize, serde::Serialize)]
#[serde(
    deny_unknown_fields,
    bound(
        deserialize = "[f32; N]: Deserialize<'de>",
        serialize = "[f32; N]: serde::Serialize"
    )
)]
pub struct ComponentBody<const N: usize> {
    id: String,
    pub(super) transform: ComponentKey,
    motion: PhysicsMotion,
    velocity: [f32; N],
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

fn invalid() -> ExecutionError {
    error(
        "SDK_PHYSICS_COMPONENT_POSE_INVALID",
        "Expected bounded finite position and degree rotation on the bound transform".into(),
    )
}
fn number(value: &Value, pointer: &str, bound: f64) -> Result<f64, ExecutionError> {
    value
        .pointer(pointer)
        .and_then(Value::as_f64)
        .filter(|v| v.is_finite() && v.abs() <= bound)
        .ok_or_else(invalid)
}
fn angle(value: &Value, pointer: &str) -> Result<f64, ExecutionError> {
    Ok(number(value, pointer, 1_000_000.)?
        .rem_euclid(360.)
        .to_radians())
}
fn orientation(value: &Value, dimension: usize) -> Result<Orientation, ExecutionError> {
    if dimension == 2 {
        return Ok(Orientation::Angle(angle(value, "/rotation")? as f32));
    }
    let (sx, cx) = (angle(value, "/rotation/x")? * 0.5).sin_cos();
    let (sy, cy) = (angle(value, "/rotation/y")? * 0.5).sin_cos();
    let (sz, cz) = (angle(value, "/rotation/z")? * 0.5).sin_cos();
    Ok(Orientation::Quaternion([
        (sx * cy * cz - cx * sy * sz) as f32,
        (cx * sy * cz + sx * cy * sz) as f32,
        (cx * cy * sz - sx * sy * cz) as f32,
        (cx * cy * cz + sx * sy * sz) as f32,
    ]))
}
impl<const N: usize> ComponentBody<N> {
    pub(super) fn compile(
        self,
        component: CommittedComponent<'_>,
        canonical: fn(Orientation) -> Result<Orientation, ai_game_physics::Error>,
    ) -> Result<(PhysicsBody<N>, BodyState<N>), ExecutionError> {
        let kind = if N == 2 {
            "core:transform2d"
        } else {
            "core:transform3d"
        };
        if !component.enabled || component.component_type.as_deref() != Some(kind) {
            return Err(error(
                "SDK_PHYSICS_TARGET_UNSUPPORTED",
                "Physics requires an enabled matching transform".into(),
            ));
        }
        let mut position = [0.; N];
        for (i, axis) in ["x", "y", "z"].iter().take(N).enumerate() {
            position[i] = number(&component.value, &format!("/position/{axis}"), 10000.)? as f32;
        }
        let raw = orientation(&component.value, N)?;
        let projected = canonical(raw).map_err(super::backend)?;
        let orientation = match raw {
            Orientation::Angle(radians) => PhysicsOrientation::Angle { radians },
            Orientation::Quaternion(xyzw) => PhysicsOrientation::Quaternion { xyzw },
        };
        Ok((
            PhysicsBody {
                id: self.id,
                transform: self.transform,
                motion: self.motion,
                position,
                velocity: self.velocity,
                orientation,
                shape: self.shape,
                density: self.density,
                restitution: self.restitution,
                friction: self.friction,
                sensor: self.sensor,
                memberships: self.memberships,
                filter: self.filter,
                dynamics: self.dynamics,
                collider: self.collider,
            },
            BodyState {
                position,
                velocity: [0.; N],
                orientation: projected,
            },
        ))
    }
}

pub(super) fn prepare<V: ComponentValidator>(
    source: ComponentPhysicsWorld,
    components: ResidentComponents<V>,
    owned: &BTreeSet<ComponentKey>,
) -> Result<(PhysicsWorldSource, ResidentComponents<V>), ExecutionError> {
    macro_rules! compile {
        ($dimension:ident, $variant:ident, $gravity:expr, $capacity:expr, $bodies:expr) => {{
            let mut bodies = $bodies;
            if bodies.len() > $capacity || bodies.len() > ai_game_physics::MAX_BODIES {
                return Err(error("PHYSICS_CAPACITY", "Too many source bodies".into()));
            }
            bodies.sort_by(|a, b| a.id.cmp(&b.id));
            let mut compiled = Vec::with_capacity(bodies.len());
            let mut updates = Vec::with_capacity(bodies.len());
            for body in bodies {
                let component = components
                    .inspect_committed_component(&body.transform)
                    .map_err(|e| error(e.code, e.detail))?.ok_or_else(|| {
                    error("SDK_COMPONENT_MISSING", "Missing bound transform".into())
                })?;
                let key = body.transform.clone();
                let (body, pose) = body.compile(
                    component,
                    ai_game_physics::$dimension::canonical_orientation,
                )?;
                compiled.push(body);
                updates.push(PhysicsTransform::$variant(key, pose));
            }
            let components = components
                .with_initial_physics_poses(updates, owned)
                .map_err(|e| error(e.code, e.detail))?;
            Ok((
                PhysicsWorldSource::$variant {
                    gravity: $gravity,
                    capacity: $capacity,
                    bodies: compiled,
                },
                components,
            ))
        }};
    }
    match source {
        ComponentPhysicsWorld::Two {
            gravity,
            capacity,
            bodies,
        } => compile!(two, Two, gravity, capacity, bodies),
        ComponentPhysicsWorld::Three {
            gravity,
            capacity,
            bodies,
        } => compile!(three, Three, gravity, capacity, bodies),
    }
}
