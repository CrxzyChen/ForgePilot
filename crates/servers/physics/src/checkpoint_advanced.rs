//! Explicit /4 admission; no relaxation of the /2 or /3 state policies.
use crate::checkpoint_storage::{arena, array, field, fields, handle, text};
use crate::{AssemblyKind, AssemblyMode, Motion, Result, error};
use ciborium::Value;
use std::collections::{BTreeMap, BTreeSet};
fn invalid() -> crate::Error {
    error("PHYSICS_SAVE_ASSEMBLY_INVALID", None)
}
fn ensure(ok: bool) -> Result<()> {
    if ok { Ok(()) } else { Err(invalid()) }
}

pub(super) fn validate(bytes: &[u8], dimension: u8) -> Result<()> {
    ensure(dimension == 3)?;
    let value: Value = ciborium::from_reader(bytes).map_err(|_| invalid())?;
    let wrapper = array(&value)?;
    ensure(wrapper.len() == 4)?;
    let base = &wrapper[0];
    crate::checkpoint_storage::validate_value(base)?;
    crate::checkpoint_numeric::validate_policy(base, dimension, true)?;
    crate::checkpoint_body_policy::validate(base, dimension)?;
    crate::checkpoint_mass::validate(base, dimension)?;
    crate::checkpoint_membership::validate(base)?;
    let controlled = assemblies(base, &wrapper[1], &wrapper[3])?;
    crate::checkpoint_joints::validate_advanced(
        base,
        &wrapper[1],
        &wrapper[2],
        dimension,
        &controlled,
    )?;
    crate::checkpoint_contact_graph::validate_policy(base, true)?;
    crate::checkpoint_solver_buckets::validate(base)?;
    crate::checkpoint_contact_cache::validate_policy(base, dimension, true)?;
    crate::checkpoint_broad_phase::validate(base, dimension)?;
    crate::checkpoint_state_schema::validate(base, dimension)
}
fn assemblies(base: &Value, joint_records: &Value, records: &Value) -> Result<BTreeSet<String>> {
    let raw = records.as_map().ok_or_else(invalid)?;
    ensure(raw.len() <= crate::MAX_ASSEMBLIES)?;
    let mut decoded = BTreeMap::<String, crate::assemblies::Record>::new();
    for (id, v) in raw {
        let id = text(id)?;
        fields(v, &["definition", "mode"])?;
        let d = field(v, "definition")?;
        fields(d, &["id", "kind", "bodies", "joints", "initial_mode"])?;
        ensure(
            array(field(d, "bodies")?)?.len() <= 64 && array(field(d, "joints")?)?.len() <= 256,
        )?;
        let r: crate::assemblies::Record = v.deserialized().map_err(|_| invalid())?;
        ensure(r.definition.id == id && decoded.insert(id.into(), r).is_none())?;
    }
    let root = array(base)?;
    let backend = &root[3];
    let bodies = arena(field(field(backend, "bodies")?, "bodies")?)?;
    let colliders = arena(field(field(backend, "colliders")?, "colliders")?)?;
    let mut infos = BTreeMap::new();
    let mut body_values = BTreeMap::new();
    for (id, v) in root[2].as_map().ok_or_else(invalid)? {
        let id = text(id)?;
        let a = array(v)?;
        ensure(a.len() == 2)?;
        let body = bodies.get(&handle(&a[0])?).ok_or_else(invalid)?;
        let attached = array(field(body, "colliders")?)?;
        ensure(attached.len() == 1)?;
        let collider = colliders.get(&handle(&attached[0])?).ok_or_else(invalid)?;
        let shape = field(collider, "shape")?.as_map().ok_or_else(invalid)?;
        let motion: Motion = a[1].deserialized().map_err(|_| invalid())?;
        let centered = crate::checkpoint_numeric::vector(
            field(
                field(field(collider, "parent")?, "pos_wrt_parent")?,
                "translation",
            )?,
            3,
        )?
        .iter()
        .all(|v| *v == 0.);
        infos.insert(
            id.to_owned(),
            (
                motion,
                centered && shape.len() == 1 && shape[0].0.as_text() == Some("Ball"),
                text(field(collider, "coll_type")?)? == "Sensor",
            ),
        );
        body_values.insert(id.to_owned(), *body);
    }
    let mut joints = BTreeMap::new();
    let mut connected = BTreeMap::new();
    let raw_joints = joint_records.as_map().ok_or_else(invalid)?;
    ensure(raw_joints.len() <= crate::MAX_JOINTS)?;
    for (id, v) in raw_joints {
        let id = text(id)?;
        fields(v, &["definition", "handle"])?;
        let d: crate::Joint = field(v, "definition")?
            .deserialized()
            .map_err(|_| invalid())?;
        ensure(d.id == id && joints.insert(id.to_owned(), d).is_none())?;
        connected.insert(id.to_owned(), !field(v, "handle")?.is_null());
    }
    let mut controlled = BTreeSet::new();
    for r in decoded.values() {
        let driven = r.mode == AssemblyMode::Driven;
        ensure(!driven || r.definition.kind == AssemblyKind::Ragdoll)?;
        for id in &r.definition.bodies {
            let info = infos.get_mut(id).ok_or_else(invalid)?;
            if r.definition.kind == AssemblyKind::Ragdoll {
                ensure(
                    info.0
                        == if driven {
                            Motion::Kinematic
                        } else {
                            Motion::Dynamic
                        },
                )?;
                if driven {
                    let body = body_values[id];
                    let velocity = field(body, "vels")?;
                    ensure(
                        crate::checkpoint_numeric::vector(field(velocity, "linvel")?, 3)?
                            .iter()
                            .all(|v| *v == 0.)
                            && crate::checkpoint_numeric::vector(field(velocity, "angvel")?, 3)?
                                .iter()
                                .all(|v| *v == 0.),
                    )?;
                    controlled.insert(id.clone());
                }
                info.0 = Motion::Dynamic;
            }
        }
        for id in &r.definition.joints {
            ensure(connected.get(id) == Some(&!driven))?;
        }
    }
    crate::assemblies::validate(
        &decoded
            .values()
            .map(|r| r.definition.clone())
            .collect::<Vec<_>>(),
        &infos,
        &joints,
    )
    .map_err(|_| invalid())?;
    Ok(controlled)
}
