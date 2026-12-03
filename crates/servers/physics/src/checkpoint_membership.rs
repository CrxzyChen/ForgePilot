//! Index and queue admission; contact connectivity is validated separately.
use crate::checkpoint_storage::{arena, array, field, fields, handle, raw_handle, text, uint};
use crate::{MAX_BODIES, Result, error};
use ciborium::Value;
use std::collections::{BTreeMap, BTreeSet};
type Handle = (u32, u32);
const INVALID: u64 = u32::MAX as u64;
fn invalid() -> crate::Error {
    error("PHYSICS_SAVE_MEMBERSHIP_INVALID", None)
}
fn ensure(ok: bool) -> Result<()> {
    if ok { Ok(()) } else { Err(invalid()) }
}
fn boolean(v: &Value) -> Result<bool> {
    v.as_bool().ok_or_else(invalid)
}
fn slot_map<'a>(map: &'a Value, free: &Value) -> Result<BTreeMap<u64, &'a Value>> {
    let f = fields(map, &["n", "v"])?;
    let slots = array(f[1])?;
    ensure(slots.len() <= MAX_BODIES + 1)?;
    let mut live = BTreeMap::new();
    let mut holes = BTreeSet::new();
    for (i, v) in slots.iter().enumerate() {
        if v.is_null() {
            holes.insert(i as u64);
        } else {
            live.insert(i as u64, v);
        }
    }
    ensure(uint(f[0])? == live.len() as u64)?;
    let free = array(free)?;
    ensure(free.len() == holes.len())?;
    for v in free {
        ensure(holes.remove(&uint(v)?))?;
    }
    ensure(holes.is_empty())?;
    Ok(live)
}
fn selector(value: &Value, slots: &BTreeMap<u64, &Value>) -> Result<Option<u64>> {
    if value.is_null() {
        return Ok(None);
    }
    let id = uint(value)?;
    ensure(slots.contains_key(&id))?;
    Ok(Some(id))
}
fn queue(v: &Value, storage: &Value, live: &BTreeMap<Handle, &Value>) -> Result<BTreeSet<Handle>> {
    let wrapper = array(v)?;
    ensure(wrapper.len() == 2 && wrapper[1].is_null())?;
    let values = array(&wrapper[0])?;
    ensure(values.len() <= 2 * MAX_BODIES)?;
    let slots = array(field(storage, "items")?)?.len();
    let generation = uint(field(storage, "generation")?)?;
    let mut seen = BTreeSet::new();
    for value in values {
        let h = handle(value)?;
        ensure(seen.insert(h) && (h.0 as usize) < slots)?;
        if let Some(object) = live.get(&h) {
            ensure(uint(field(object, "changes")?)? & 1 != 0)?;
        } else {
            let successor = live
                .range((h.0, 0)..=(h.0, u32::MAX))
                .next()
                .map_or(generation, |(handle, _)| handle.1 as u64);
            ensure((h.1 as u64) < successor)?;
        }
    }
    for (h, object) in live {
        ensure((uint(field(object, "changes")?)? & 1 != 0) == seen.contains(h))?;
    }
    Ok(seen)
}
fn membership(
    islands: &BTreeMap<u64, &Value>,
    bodies: &BTreeMap<Handle, &Value>,
    id_key: &str,
    index_key: &str,
    awake: Option<u64>,
    persistent: bool,
) -> Result<()> {
    let mut seen = BTreeSet::new();
    for (id, island) in islands {
        let members = array(field(island, "bodies")?)?;
        ensure(!members.is_empty() && members.len() <= MAX_BODIES)?;
        let sleeping = if persistent {
            boolean(field(island, "sleeping")?)?
        } else {
            Some(*id) != awake
        };
        for (index, v) in members.iter().enumerate() {
            let h = handle(v)?;
            ensure(seen.insert(h))?;
            let body = bodies.get(&h).ok_or_else(invalid)?;
            let ids = field(body, "ids")?;
            ensure(
                uint(field(ids, id_key)?)? == *id && uint(field(ids, index_key)?)? == index as u64,
            )?;
            ensure(
                text(field(body, "body_type")?)? != "Fixed" && boolean(field(body, "enabled")?)?,
            )?;
            let pending = uint(field(body, "changes")?)?;
            if sleeping && !boolean(field(field(body, "activation")?, "sleeping")?)? {
                ensure(pending & 5 == 5)?; // Queued wake, before the next native step.
            }
        }
    }
    for (h, body) in bodies {
        let ids = field(body, "ids")?;
        let id = uint(field(ids, id_key)?)?;
        let index = uint(field(ids, index_key)?)?;
        ensure(id <= INVALID && index <= INVALID)?;
        if !seen.contains(h) {
            ensure(id == INVALID && index == INVALID)?;
            if text(field(body, "body_type")?)? != "Fixed" && boolean(field(body, "enabled")?)? {
                ensure(uint(field(body, "changes")?)? & 1 != 0)?;
            }
        }
    }
    Ok(())
}
pub(super) fn validate(value: &Value) -> Result<()> {
    let root = array(value)?;
    let backend = &root[3];
    let body_set = field(backend, "bodies")?;
    let collider_set = field(backend, "colliders")?;
    let body_storage = field(body_set, "bodies")?;
    let collider_storage = field(collider_set, "colliders")?;
    let bodies = arena(body_storage)?;
    let colliders = arena(collider_storage)?;
    queue(field(body_set, "modified_bodies")?, body_storage, &bodies)?;
    queue(
        field(collider_set, "modified_colliders")?,
        collider_storage,
        &colliders,
    )?;
    let mut retired = BTreeSet::new();
    for v in array(&root[5])? {
        retired.insert(raw_handle(v)?);
    }
    let removed = array(field(collider_set, "removed_colliders")?)?;
    ensure(removed.len() == retired.len())?;
    for v in removed {
        ensure(retired.remove(&handle(v)?))?;
    }
    ensure(retired.is_empty())?;
    let manager = field(backend, "islands")?;
    let active = slot_map(field(manager, "islands")?, field(manager, "free_islands")?)?;
    let awake = selector(field(manager, "awake_island")?, &active)?;
    membership(
        &active,
        &bodies,
        "active_island_id",
        "active_set_id",
        awake,
        false,
    )?;
    let persistent = field(manager, "persistent")?;
    let islands = slot_map(
        field(persistent, "islands")?,
        field(persistent, "free_islands")?,
    )?;
    selector(field(persistent, "split_island")?, &islands)?;
    membership(&islands, &bodies, "island_id", "island_index", None, true)?;
    Ok(())
}
