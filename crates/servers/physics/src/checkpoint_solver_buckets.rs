//! Solver bucket references are checked without constructing raw-pointer manifold stores.
use crate::checkpoint_storage::{arena, array, field, fields, handle, text, uint};
use crate::{MAX_BODIES, Result, error};
use ciborium::Value;
use std::collections::{BTreeMap, BTreeSet};
const END: u64 = u32::MAX as u64;
fn invalid() -> crate::Error {
    error("PHYSICS_SAVE_SOLVER_BUCKET_INVALID", None)
}
fn ensure(ok: bool) -> Result<()> {
    if ok { Ok(()) } else { Err(invalid()) }
}
fn pair(v: &Value) -> Result<[u64; 2]> {
    let a = array(v)?;
    ensure(a.len() == 2)?;
    Ok([uint(&a[0])?, uint(&a[1])?])
}
fn mask(v: &Value) -> Result<u128> {
    if let Some(n) = v.as_integer() {
        return u128::try_from(n).map_err(|_| invalid());
    }
    if let Value::Tag(2, data) = v {
        let bytes = data.as_bytes().ok_or_else(invalid)?;
        ensure(bytes.len() <= 16)?;
        return Ok(bytes.iter().fold(0u128, |n, b| (n << 8) | u128::from(*b)));
    }
    Err(invalid())
}
fn manifolds(rigid: &Value) -> Result<&[Value]> {
    let clusters = array(field(rigid, "solver_clusters")?)?;
    if clusters.is_empty() {
        array(field(rigid, "manifolds")?)
    } else {
        Ok(clusters)
    }
}
pub(super) fn validate(value: &Value) -> Result<()> {
    let backend = &array(value)?[3];
    let narrow = field(backend, "narrow_phase")?;
    let edges = array(field(
        field(field(narrow, "contact_graph")?, "graph")?,
        "edges",
    )?)?;
    let buckets = array(field(field(narrow, "solver_contact_graph")?, "buckets")?)?;
    ensure(buckets.len() == 130 && array(&buckets[129])?.is_empty())?;
    let masks = array(field(narrow, "body_solver_color_masks")?)?;
    ensure(masks.len() <= MAX_BODIES)?;
    let mut expected_masks = vec![0u128; masks.len()];
    let hints = array(field(narrow, "pair_solver_hints")?)?;
    let valid = field(narrow, "solver_graph_valid")?
        .as_bool()
        .ok_or_else(invalid)?;
    let islands = field(backend, "islands")?;
    let bodies = arena(field(field(backend, "bodies")?, "bodies")?)?;
    let colliders = arena(field(field(backend, "colliders")?, "colliders")?)?;
    let current = valid
        && uint(field(narrow, "solver_graph_epoch")?)?
            == uint(field(islands, "active_set_epoch")?)?
        && uint(field(narrow, "solver_graph_mb_epoch")?)?
            == uint(field(
                field(backend, "multibody_joints")?,
                "topology_epoch",
            )?)?;
    let mut active = BTreeMap::new();
    if current && !field(islands, "awake_island")?.is_null() {
        let index = uint(field(islands, "awake_island")?)? as usize;
        let slots = array(field(field(islands, "islands")?, "v")?)?;
        let island = slots.get(index).ok_or_else(invalid)?;
        for h in array(field(island, "bodies")?)? {
            let h = handle(h)?;
            let body = bodies.get(&h).ok_or_else(invalid)?;
            active.insert(
                h,
                (
                    uint(field(field(body, "ids")?, "active_set_id")?)?,
                    text(field(body, "body_type")?)? == "Dynamic",
                ),
            );
        }
    }
    ensure(hints.len() == edges.len() || (!valid && hints.is_empty()))?;
    let mut selected = BTreeMap::new();
    for (edge_id, edge) in edges.iter().enumerate() {
        let contact_pair = field(edge, "weight")?;
        let rigid = field(field(contact_pair, "contacts")?, "Rigid")?;
        let color = uint(field(rigid, "solver_color")?)?;
        ensure(color <= 128 || color == 255)?;
        let owners = pair(field(rigid, "solver_color_bodies")?)?;
        if color < 128 {
            let c1 = colliders.get(&handle(field(contact_pair, "collider1")?)?);
            let c2 = colliders.get(&handle(field(contact_pair, "collider2")?)?);
            if let (Some(c1), Some(c2)) = (c1, c2) {
                let mut parent_slots = BTreeSet::new();
                for c in [c1, c2] {
                    let h = handle(field(field(c, "parent")?, "handle")?)?;
                    let body = bodies.get(&h).ok_or_else(invalid)?;
                    if text(field(body, "body_type")?)? != "Fixed" {
                        parent_slots.insert(h.0 as u64);
                    }
                }
                ensure(parent_slots == owners.iter().copied().filter(|h| *h != END).collect())?;
            }
            ensure(owners[0] != END)?;
            for owner in owners {
                if owner == END {
                    continue;
                }
                ensure(owner < masks.len() as u64)?;
                let bit = 1u128 << color;
                let m = &mut expected_masks[owner as usize];
                ensure(*m & bit == 0)?;
                *m |= bit;
            }
        } else {
            ensure(owners == [END; 2])?;
        }
        let ms = manifolds(rigid)?;
        let hint = if hints.is_empty() {
            0
        } else {
            uint(&hints[edge_id])?
        };
        ensure(hint <= u16::MAX as u64)?;
        let mut qualified = 0;
        let mut active_qualified = false;
        let mut first = true;
        for (ordinal, m) in ms.iter().enumerate() {
            let data = field(m, "data")?;
            let contacts = array(field(data, "solver_contacts")?)?;
            let flags = uint(field(data, "solver_flags")?)?;
            let qualifies = flags & 1 != 0 && !contacts.is_empty();
            if qualifies {
                qualified += 1;
            }
            let pos = uint(field(data, "graph_pos")?)?;
            ensure(pos <= END)?;
            let ids = pair(field(data, "solver_body_ids")?)?;
            ensure(ids.iter().all(|id| *id == END || *id < MAX_BODIES as u64))?;
            if current {
                let mut expected_ids = [END; 2];
                let mut dynamic = false;
                for (side, name) in ["rigid_body1", "rigid_body2"].iter().enumerate() {
                    let h = field(data, name)?;
                    if !h.is_null() {
                        if let Some((id, is_dynamic)) = active.get(&handle(h)?) {
                            expected_ids[side] = *id;
                            dynamic |= is_dynamic;
                        }
                    }
                }
                let wanted = qualifies && dynamic;
                active_qualified |= wanted;
                ensure((pos != END) == wanted)?;
                if wanted {
                    ensure(ids == expected_ids)?;
                }
            }
            if pos != END {
                ensure(qualifies && hint & 0x8000 != 0 && hint & 0x7fff != 0)?;
                let c = uint(field(data, "solver_color")?)?;
                ensure(c <= 128)?;
                let expected = if first && color != 255 { color } else { 128 };
                ensure(c == expected && pos >> 22 == c)?;
                first = false;
                ensure(
                    selected
                        .insert((edge_id as u64, ordinal as u64), (pos, ids))
                        .is_none(),
                )?;
            }
        }
        // Sleep intentionally clears the hint count before contact arrays are discarded.
        ensure(hint & 0x7fff <= (qualified as u64).min(0x7fff))?;
        // Graph invalidation rebuilds bucket positions, not nonzero hints. Recycling
        // only requalifies a zero count, so stale epochs cannot excuse corrupt hints.
        if hint & 0x7fff != 0 {
            ensure(hint & 0x7fff == (qualified as u64).min(0x7fff))?;
            let c1 = colliders.get(&handle(field(contact_pair, "collider1")?)?);
            let c2 = colliders.get(&handle(field(contact_pair, "collider2")?)?);
            if let (Some(c1), Some(c2)) = (c1, c2) {
                let mut dynamic_awake = false;
                for collider in [c1, c2] {
                    let parent = handle(field(field(collider, "parent")?, "handle")?)?;
                    let body = bodies.get(&parent).ok_or_else(invalid)?;
                    let sleeping = field(field(body, "activation")?, "sleeping")?
                        .as_bool()
                        .ok_or_else(invalid)?;
                    dynamic_awake |= text(field(body, "body_type")?)? == "Dynamic" && !sleeping;
                }
                ensure((hint & 0x8000 != 0) == dynamic_awake)?;
            }
        }
        if active_qualified {
            ensure(hint & 0x8000 != 0 && hint & 0x7fff == (qualified as u64).min(0x7fff))?;
        }
    }
    for (actual, expected) in masks.iter().zip(expected_masks) {
        ensure(mask(actual)? == expected)?;
    }
    let mut visited = BTreeSet::new();
    for (color, bucket) in buckets.iter().enumerate() {
        let mut bodies = BTreeSet::new();
        for (local, entry) in array(bucket)?.iter().enumerate() {
            let r = fields(entry, &["edge", "manifold"])?;
            let key = (uint(r[0])?, uint(r[1])?);
            ensure(visited.insert(key))?;
            let (pos, ids) = selected.get(&key).ok_or_else(invalid)?;
            ensure(*pos == ((color as u64) << 22) | local as u64)?;
            if color < 128 {
                for id in ids {
                    if *id != END {
                        ensure(bodies.insert(*id))?;
                    }
                }
            }
        }
    }
    ensure(visited.len() == selected.len())?;
    let events = array(field(narrow, "force_event_pairs")?)?;
    let positions = array(field(narrow, "force_event_pos")?)?;
    let force_valid = field(narrow, "force_list_valid")?
        .as_bool()
        .ok_or_else(invalid)?;
    ensure(
        positions.len() == edges.len()
            || (!force_valid && positions.is_empty() && events.is_empty()),
    )?;
    let mut event_edges = BTreeSet::new();
    for (i, e) in events.iter().enumerate() {
        let e = uint(e)?;
        ensure(e < edges.len() as u64 && event_edges.insert(e))?;
        ensure(uint(positions.get(e as usize).ok_or_else(invalid)?)? == i as u64)?;
    }
    for (edge, p) in positions.iter().enumerate() {
        let p = uint(p)?;
        if p == END {
            ensure(!event_edges.contains(&(edge as u64)))?;
        } else {
            ensure(uint(events.get(p as usize).ok_or_else(invalid)?)? == edge as u64)?;
        }
    }
    for e in array(field(narrow, "force_event_flagged")?)? {
        ensure(uint(e)? < edges.len() as u64)?;
    }
    Ok(())
}
