//! Re-derive mass from admitted primitives instead of trusting stored solver tensors.
use crate::checkpoint_storage::{arena, array, field, handle, text, uint};
use crate::{Result, error};
use ciborium::Value;
fn invalid() -> crate::Error {
    error("PHYSICS_SAVE_MASS_INVALID", None)
}
fn serialized(v: &impl serde::Serialize) -> Result<Value> {
    Value::serialized(v).map_err(|_| invalid())
}
fn scalar(v: &Value) -> Result<f32> {
    v.as_float().map(|x| x as f32).ok_or_else(invalid)
}
fn same(a: &Value, b: &Value) -> Result<bool> {
    // Value equality treats +0 and -0 as equal; compare their serialized forms
    // so that a saved derived field is never silently canonicalized.
    let mut left = Vec::new();
    let mut right = Vec::new();
    ciborium::into_writer(a, &mut left).map_err(|_| invalid())?;
    ciborium::into_writer(b, &mut right).map_err(|_| invalid())?;
    Ok(left == right)
}

macro_rules! dimension {
    ($name:ident,$backend:ident,$cuboid:expr) => {
        fn $name(body: &Value, collider: &Value) -> Result<()> {
            use $backend::prelude::*;
            // These fixed-size poses have already passed numeric/rotation validation.
            let pose: Pose = field(field(body, "pos")?, "position")?
                .deserialized()
                .map_err(|_| invalid())?;
            let relative: Pose = field(field(collider, "parent")?, "pos_wrt_parent")?
                .deserialized()
                .map_err(|_| invalid())?;
            let rigid = match text(field(body, "body_type")?)? {
                "Fixed" => RigidBodyBuilder::fixed(),
                "Dynamic" => RigidBodyBuilder::dynamic(),
                "KinematicVelocityBased" => RigidBodyBuilder::kinematic_velocity_based(),
                _ => return Err(invalid()),
            }
            .pose(pose);
            let shape = field(collider, "shape")?.as_map().ok_or_else(invalid)?;
            if shape.len() != 1 {
                return Err(invalid());
            }
            let data = &shape[0].1;
            let mut builder = match text(&shape[0].0)? {
                "Compound" => ColliderBuilder::new(crate::checkpoint_shapes::$name(field(collider,"shape")?)?),
                "Ball" => ColliderBuilder::ball(scalar(field(data, "radius")?)?),
                "Cuboid" => {
                    let extents = array(field(data, "half_extents")?)?
                        .iter()
                        .map(scalar)
                        .collect::<Result<Vec<_>>>()?;
                    ($cuboid)(&extents)
                }
                "Capsule" => {
                    let half_height = scalar(&array(field(field(data, "segment")?, "b")?)?[1])?;
                    ColliderBuilder::capsule_y(half_height, scalar(field(data, "radius")?)?)
                }
                _ => return Err(invalid()),
            }
            .position(relative);
            let source = field(collider, "mprops")?.as_map().ok_or_else(invalid)?;
            if source.len() != 1 {
                return Err(invalid());
            }
            builder = match text(&source[0].0)? {
                "Density" => builder.density(scalar(&source[0].1)?),
                "Mass" => builder.mass(scalar(&source[0].1)?),
                _ => return Err(invalid()),
            };
            let mut bodies = RigidBodySet::new();
            let mut colliders = ColliderSet::new();
            let bh = bodies.insert(rigid);
            let ch = colliders.insert_with_parent(builder, bh, &mut bodies);
            if !same(
                &serialized(colliders[ch].position())?,
                field(collider, "pos")?,
            )? {
                return Err(invalid());
            }
            let cold = serialized(bodies[bh].mass_properties())?;
            bodies[bh].recompute_mass_properties_from_colliders(&colliders);
            let derived = serialized(bodies[bh].mass_properties())?;
            let stored = field(body, "mprops")?;
            let pending =
                uint(field(body, "changes")?)? & RigidBodyChanges::COLLIDERS.bits() as u64 != 0;
            if !same(stored, &derived)? && !(pending && same(stored, &cold)?) {
                return Err(invalid());
            }
            let derived_body = serialized(&bodies[bh])?;
            if !same(
                field(field(body, "ccd")?, "ccd_thickness")?,
                field(field(&derived_body, "ccd")?, "ccd_thickness")?,
            )? {
                return Err(error("PHYSICS_SAVE_BODY_POLICY_INVALID", None));
            }
            Ok(())
        }
    };
}
dimension!(two, rapier2d, |v: &[f32]| {
    rapier2d::prelude::ColliderBuilder::cuboid(v[0], v[1])
});
dimension!(three, rapier3d, |v: &[f32]| {
    rapier3d::prelude::ColliderBuilder::cuboid(v[0], v[1], v[2])
});

pub(super) fn validate(value: &Value, dimension: u8) -> Result<()> {
    let backend = &array(value)?[3];
    let bodies = arena(field(field(backend, "bodies")?, "bodies")?)?;
    let colliders = arena(field(field(backend, "colliders")?, "colliders")?)?;
    for body in bodies.values() {
        let ch = handle(&array(field(body, "colliders")?)?[0])?;
        let collider = colliders.get(&ch).ok_or_else(invalid)?;
        match dimension {
            2 => two(body, collider)?,
            3 => three(body, collider)?,
            _ => return Err(invalid()),
        }
    }
    Ok(())
}
