//! /3 joint graph admission, before deserializing any backend world.
use crate::checkpoint_storage::{arena, array, field, fields, handle, text, uint};
use crate::{Result, error};
use ciborium::Value;
use std::collections::{BTreeMap, BTreeSet};
type Handle = (u32, u32);
const END: u64 = u32::MAX as u64;
fn invalid() -> crate::Error {
    error("PHYSICS_SAVE_JOINT_INVALID", None)
}
fn ensure(ok: bool) -> Result<()> {
    if ok { Ok(()) } else { Err(invalid()) }
}
fn pair(v: &Value) -> Result<[u64; 2]> {
    let a = array(v)?;
    ensure(a.len() == 2)?;
    Ok([uint(&a[0])?, uint(&a[1])?])
}
fn joint_handle(v: &Value) -> Result<Handle> {
    handle(fields(v, &["Impulse"])?[0])
}
pub(super) fn validate(base: &Value, records: &Value, parts: &Value, n: u8) -> Result<()> {
    validate_policy(base,records,parts,n,None)
}
pub(super) fn validate_advanced(base:&Value,records:&Value,parts:&Value,n:u8,controlled:&BTreeSet<String>)->Result<()>{validate_policy(base,records,parts,n,Some(controlled))}
fn validate_policy(base:&Value,records:&Value,parts:&Value,n:u8,controlled:Option<&BTreeSet<String>>)->Result<()>{
    let root = array(base)?;
    let backend = &root[3];
    let bodies = arena(field(field(backend, "bodies")?, "bodies")?)?;
    let mut names = BTreeMap::new();
    for (id, v) in root[2].as_map().ok_or_else(invalid)? {
        names.insert(text(id)?, handle(&array(v)?[0])?);
    }
    let set = field(backend, "impulse_joints")?;
    fields(
        set,
        &[
            "rb_graph_ids",
            "joint_ids",
            "joint_graph",
            "to_wake_up",
            "to_join",
        ],
    )?;
    // A /3 capture is at a completed solver boundary, never between joint edits.
    ensure(
        array(field(set, "to_wake_up")?)?.is_empty() && array(field(set, "to_join")?)?.is_empty(),
    )?;
    let slots = arena(field(set, "joint_ids")?)?;
    ensure(slots.len() <= crate::MAX_JOINTS)?;
    let graph = crate::checkpoint_contact_graph::graph_kind(
        field(set, "joint_graph")?,
        &bodies.keys().copied().collect(),
        None,
    )?;
    ensure(graph.edges.len() == slots.len())?;
    let ids = field(set, "rb_graph_ids")?;
    fields(ids, &["data"])?;
    let co = array(field(ids, "data")?)?;
    ensure(co.len() <= crate::MAX_BODIES)?;
    let mut seen_nodes = BTreeSet::new();
    for (slot, v) in co.iter().enumerate() {
        let [generation, node] = pair(v)?;
        ensure(generation <= END && node <= END)?;
        if generation != END {
            ensure(
                graph.nodes.get(node as usize) == Some(&(slot as u32, generation as u32))
                    && seen_nodes.insert(node),
            )?;
        }
    }
    ensure(seen_nodes.len() == graph.nodes.len())?;
    let records = records.as_map().ok_or_else(invalid)?;
    ensure(records.len() <= crate::MAX_JOINTS)?;
    let mut ids = BTreeSet::new();
    let mut active = BTreeMap::new();
    for (id, r) in records {
        let id = text(id)?;
        ensure(ids.insert(id))?;
        fields(r, &["definition", "handle"])?;
        let d: crate::Joint = field(r, "definition")?
            .deserialized()
            .map_err(|_| invalid())?;
        d.validate(n as usize).map_err(|_| invalid())?;
        ensure(controlled.is_some() || !d.advanced())?;
        ensure(d.id == id)?;
        let a = *names.get(d.body1.as_str()).ok_or_else(invalid)?;
        let b = *names.get(d.body2.as_str()).ok_or_else(invalid)?;
        ensure(
            text(field(bodies[&a], "body_type")?)? == "Dynamic"
                || text(field(bodies[&b], "body_type")?)? == "Dynamic"
                || (field(r,"handle")?.is_null() && controlled.is_some_and(|c|c.contains(&d.body1)&&c.contains(&d.body2))),
        )?;
        if field(r, "handle")?.is_null() {
            continue;
        }
        let h = handle(field(r, "handle")?)?;
        let edge = uint(slots.get(&h).ok_or_else(invalid)?)? as usize;
        let weight = field(graph.edges.get(edge).ok_or_else(invalid)?, "weight")?;
        fields(
            weight,
            &[
                "body1",
                "body2",
                "data",
                "impulses",
                "handle",
                "solver_color",
            ],
        )?;
        ensure(
            handle(field(weight, "handle")?)? == h
                && handle(field(weight, "body1")?)? == a
                && handle(field(weight, "body2")?)? == b,
        )?;
        ensure(graph.nodes[graph.ends[edge][0]] == a && graph.nodes[graph.ends[edge][1]] == b)?;
        ensure(active.insert(h, [a, b]).is_none())?;
        let actual = field(weight, "data")?;
        let expected = if n == 2 {
            Value::serialized(&crate::two::World::joint_data(&d))
        } else {
            Value::serialized(&crate::three::World::joint_data(&d))
        }
        .map_err(|_| invalid())?;
        let mut normalized = actual.clone();
        // Limit impulses are evolved solver state; every other policy field is immutable.
        let limits = normalized
            .as_map_mut()
            .ok_or_else(invalid)?
            .iter_mut()
            .find(|(k, _)| k.as_text() == Some("limits"))
            .ok_or_else(invalid)?
            .1
            .as_array_mut()
            .ok_or_else(invalid)?;
        for limit in limits {
            let impulse = limit
                .as_map_mut()
                .ok_or_else(invalid)?
                .iter_mut()
                .find(|(k, _)| k.as_text() == Some("impulse"))
                .ok_or_else(invalid)?;
            crate::checkpoint_numeric::real(&impulse.1)?;
            impulse.1 = Value::Float(0.);
        }
        if controlled.is_some() {
            let motors=normalized.as_map_mut().ok_or_else(invalid)?.iter_mut().find(|(k,_)|k.as_text()==Some("motors")).ok_or_else(invalid)?.1.as_array_mut().ok_or_else(invalid)?;
            for motor in motors {
                let impulse=motor.as_map_mut().ok_or_else(invalid)?.iter_mut().find(|(k,_)|k.as_text()==Some("impulse")).ok_or_else(invalid)?;
                crate::checkpoint_numeric::real(&impulse.1)?;impulse.1=Value::Float(0.);
            }
        }
        ensure(crate::checkpoint_shapes::same(&normalized, &expected)?)?;
        crate::checkpoint_numeric::vector(field(weight, "impulses")?, if n == 2 { 3 } else { 6 })?;
        let color = uint(field(weight, "solver_color")?)?;
        ensure(color <= 128 || color == 255)?;
    }
    ensure(active.len() == slots.len())?;
    let persistent = field(field(backend, "islands")?, "persistent")?;
    let islands = array(field(field(persistent, "islands")?, "v")?)?;
    let mut links = BTreeMap::new();
    for (i, island) in islands.iter().enumerate() {
        if island.is_null() {
            continue;
        }
        for (j, link) in array(field(island, "joint_links")?)?.iter().enumerate() {
            fields(link, &["key", "body1", "body2"])?;
            let h = joint_handle(field(link, "key")?)?;
            let ends = [
                handle(field(link, "body1")?)?,
                handle(field(link, "body2")?)?,
            ];
            ensure(
                active.get(&h) == Some(&ends) && links.insert(h, [i as u64, j as u64]).is_none(),
            )?;
            let mut member = false;
            for b in ends {
                let island_id = uint(field(field(bodies[&b], "ids")?, "island_id")?)?;
                if island_id != END {
                    ensure(island_id == i as u64)?;
                    member = true;
                }
            }
            ensure(member)?;
        }
    }
    let mut reverse = BTreeSet::new();
    for v in array(field(persistent, "joint_link_locs")?)? {
        let row = array(v)?;
        ensure(row.len() == 2)?;
        let h = joint_handle(&row[0])?;
        ensure(reverse.insert(h) && links.get(&h) == Some(&pair(&row[1])?))?;
    }
    ensure(reverse.len() == links.len() && links.len() == active.len())?;
    let parts = parts.as_map().ok_or_else(invalid)?;
    let mut part_names = BTreeSet::new();
    let colliders = arena(field(field(backend, "colliders")?, "colliders")?)?;
    let mut expected_parts = BTreeMap::new();
    for (name, b) in names {
        let c = handle(&array(field(bodies[&b], "colliders")?)?[0])?;
        let shape = field(colliders[&c], "shape")?;
        if let Ok(compound) = field(shape, "Compound") {
            expected_parts.insert(name, array(field(compound, "shapes")?)?.len());
        }
    }
    for (name, ids) in parts {
        let name = text(name)?;
        ensure(part_names.insert(name))?;
        let ids = array(ids)?;
        ensure(expected_parts.get(name) == Some(&ids.len()))?;
        let mut seen = BTreeSet::new();
        for id in ids {
            let id = text(id)?;
            ensure(crate::valid_id(id) && seen.insert(id))?;
        }
    }
    ensure(part_names.len() == expected_parts.len())
}
