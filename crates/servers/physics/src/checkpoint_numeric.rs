//! Physical-value preflight on bounded CBOR values; never deserialize backend shapes.
use crate::checkpoint_storage::{arena, array, field, fields, text, uint};
use crate::{Result, error};
use ciborium::Value;
fn invalid() -> crate::Error {
    error("PHYSICS_SAVE_NUMERIC_INVALID", None)
}
fn ensure(ok: bool) -> Result<()> {
    if ok { Ok(()) } else { Err(invalid()) }
}
pub(super) fn real(v: &Value) -> Result<f64> {
    let f = v.as_float().ok_or_else(invalid)?;
    ensure(f.is_finite() && (f as f32).is_finite() && f64::from(f as f32) == f)?;
    Ok(f)
}
fn range(v: &Value, min: f32, max: f32) -> Result<()> {
    let f = real(v)?;
    ensure(f >= f64::from(min) && f <= f64::from(max))
}
pub(super) fn vector(v: &Value, n: usize) -> Result<Vec<f64>> {
    let a = array(v)?;
    ensure(a.len() == n)?;
    a.iter().map(real).collect()
}
pub(super) fn rotation(v: &Value, n: usize) -> Result<()> {
    let components = if n == 2 {
        fields(v, &["re", "im"])?
            .into_iter()
            .map(real)
            .collect::<Result<Vec<_>>>()?
    } else {
        vector(v, 4)?
    };
    ensure((components.iter().map(|x| x * x).sum::<f64>() - 1.).abs() <= 0.0001)
}
pub(super) fn pose(v: &Value, n: usize) -> Result<()> {
    if n == 3 {
        fields(v, &["translation", "rotation", "padding"])?;
        ensure(uint(field(v, "padding")?)? == 0)?;
    } else {
        fields(v, &["translation", "rotation"])?;
    }
    vector(field(v, "translation")?, n)?;
    rotation(field(v, "rotation")?, n)
}
fn floats(v: &Value) -> Result<()> {
    match v {
        Value::Float(_) => {
            real(v)?;
        }
        Value::Array(a) => {
            for v in a {
                floats(v)?;
            }
        }
        Value::Map(m) => {
            for (k, v) in m {
                floats(k)?;
                floats(v)?;
            }
        }
        Value::Tag(_, v) => floats(v)?,
        _ => (),
    }
    Ok(())
}
pub(super) fn shape(v: &Value, n: usize) -> Result<()> {
    let map = v.as_map().ok_or_else(invalid)?;
    ensure(map.len() == 1)?;
    let data = &map[0].1;
    match text(&map[0].0)? {
        "Ball" => range(fields(data, &["radius"])?[0], 0.001, 1000.),
        "Cuboid" => {
            let extents = fields(data, &["half_extents"])?[0];
            vector(extents, n)?;
            for v in array(extents)? {
                range(v, 0.001, 1000.)?;
            }
            Ok(())
        }
        "Capsule" if n == 3 => {
            let f = fields(data, &["segment", "radius"])?;
            range(f[1], 0.001, 1000.)?;
            let s = fields(f[0], &["a", "b"])?;
            let a = vector(s[0], 3)?;
            let b = vector(s[1], 3)?;
            ensure(a[0] == 0. && a[2] == 0. && b[0] == 0. && b[2] == 0. && a[1] == -b[1])?;
            range(&array(s[1])?[1], 0.001, 1000.)
        }
        _ => Err(invalid()),
    }
}
fn serialized(value: &impl serde::Serialize) -> Result<Value> {
    Value::serialized(value).map_err(|_| invalid())
}
pub(super) fn validate(value: &Value, dimension: u8) -> Result<()> {validate_policy(value,dimension,false)}
pub(super) fn validate_policy(value:&Value,dimension:u8,extended:bool)->Result<()> {
    let n = usize::from(dimension);
    ensure(n == 2 || n == 3)?;
    let root = array(value)?;
    ensure(root.len() == 6)?;
    let backend = &root[3];
    fields(
        backend,
        &[
            "gravity",
            "integration_parameters",
            "islands",
            "broad_phase",
            "narrow_phase",
            "bodies",
            "colliders",
            "impulse_joints",
            "multibody_joints",
            "soft_bodies",
        ],
    )?;
    floats(backend)?;
    // Configuration is engine-owned, never selectable by a save file.
    let expected = if n == 2 {
        serialized(&rapier2d::prelude::PhysicsWorld::default())?
    } else {
        serialized(&rapier3d::prelude::PhysicsWorld::default())?
    };
    for name in [
        "integration_parameters",
        "impulse_joints",
        "multibody_joints",
        "soft_bodies",
    ] {
        if !(extended && name=="impulse_joints"){ensure(field(backend, name)? == field(&expected, name)?)?;}
    }
    let gravity = field(backend, "gravity")?;
    vector(gravity, n)?;
    for v in array(gravity)? {
        range(v, -1000., 1000.)?;
    }
    for body in arena(field(field(backend, "bodies")?, "bodies")?)?.values() {
        let p = field(body, "pos")?;
        pose(field(p, "position")?, n)?;
        pose(field(p, "next_position")?, n)?;
        let damping = fields(
            field(body, "damping")?,
            &["linear_damping", "angular_damping"],
        )?;
        range(damping[0], 0., 1000.)?;
        range(damping[1], 0., 0.)?;
        range(
            field(field(body, "forces")?, "gravity_scale")?,
            -1000.,
            1000.,
        )?;
        for name in ["additional_solver_iterations", "additional_pgs_iterations"] {
            ensure(uint(field(body, name)?)? == 0)?;
        }
        let soft = fields(field(body, "soft_body")?, &["index", "generation"])?;
        ensure(soft.iter().all(|v| uint(v).ok() == Some(u32::MAX as u64)))?;
        ensure(uint(field(body, "soft_cluster")?)? == u32::MAX as u64)?;
        range(field(body, "soft_motion_margin")?, 0., 0.)?;
        for name in ["vels", "ccd_vels"] {
            let v = field(body, name)?;
            vector(field(v, "linvel")?, n)?;
            if n == 2 {
                real(field(v, "angvel")?)?;
            } else {
                vector(field(v, "angvel")?, 3)?;
            }
        }
    }
    for collider in arena(field(field(backend, "colliders")?, "colliders")?)?.values() {
        if extended {crate::checkpoint_shapes::validate(field(collider,"shape")?,n)?;}else{shape(field(collider, "shape")?, n)?;}
        pose(field(collider, "pos")?, n)?;
        let parent = field(field(collider, "parent")?, "pos_wrt_parent")?;
        pose(parent, n)?;
        for v in array(field(parent, "translation")?)? {
            range(v, -1000., 1000.)?;
        }
        let material = field(collider, "material")?;
        range(field(material, "friction")?, 0., 1.)?;
        range(field(material, "restitution")?, 0., 1.)?;
        for name in ["friction_combine_rule", "restitution_combine_rule"] {
            ensure(text(field(material, name)?)? == "Average")?;
        }
        let mass = field(collider, "mprops")?.as_map().ok_or_else(invalid)?;
        ensure(mass.len() == 1 && matches!(text(&mass[0].0)?, "Density" | "Mass"))?;
        range(&mass[0].1, 0.01, 1000.)?;
        range(field(collider, "contact_skin")?, 0., 0.)?;
        ensure(field(collider, "deformable_mesh_ref")?.is_null())?;
    }
    Ok(())
}
