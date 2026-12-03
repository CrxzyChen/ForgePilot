//! Iterative bounded preflight for the serialized two-wide BVH and pair tables.
use crate::checkpoint_numeric::vector;
use crate::checkpoint_storage::{arena, array, field, fields, handle, raw_handle, text, uint};
use crate::{MAX_BODIES, Result, error};
use ciborium::Value;
use std::collections::{BTreeMap, BTreeSet};
fn invalid() -> crate::Error {
    error("PHYSICS_SAVE_BROAD_PHASE_INVALID", None)
}
fn ensure(ok: bool) -> Result<()> {
    if ok { Ok(()) } else { Err(invalid()) }
}
fn u32v(v: &Value) -> Result<u64> {
    let n = uint(v)?;
    ensure(n <= u32::MAX as u64)?;
    Ok(n)
}
struct Node {
    count: u64,
    child: u64,
    zero: bool,
}
fn node(v: &Value, n: usize) -> Result<Node> {
    fields(v, &["mins", "children", "maxs", "data"])?;
    let min = vector(field(v, "mins")?, n)?;
    let max = vector(field(v, "maxs")?, n)?;
    ensure(min.iter().zip(&max).all(|(a, b)| a <= b))?;
    let child = u32v(field(v, "children")?)?;
    let data = u32v(field(v, "data")?)?;
    ensure(data >> 30 != 2)?;
    let count = data & 0x3fff_ffff;
    ensure(count <= MAX_BODIES as u64)?;
    let zero = data == 0 && child == 0 && min.iter().chain(&max).all(|v| *v == 0.);
    Ok(Node { count, child, zero })
}
fn tree(
    value: &Value,
    n: usize,
    known_slots: &BTreeSet<u32>,
    live_slots: &BTreeSet<u32>,
) -> Result<()> {
    fields(
        value,
        &[
            "nodes",
            "parents",
            "leaf_node_indices",
            "optimization",
            "free_wide_nodes",
        ],
    )?;
    let raw = array(field(value, "nodes")?)?;
    ensure(raw.len() <= 2 * MAX_BODIES)?;
    let parents = array(field(value, "parents")?)?;
    ensure(parents.len() == raw.len())?;
    let mut nodes = Vec::with_capacity(raw.len());
    for wide in raw {
        let sides = fields(wide, &["left", "right"])?;
        nodes.push([node(sides[0], n)?, node(sides[1], n)?]);
    }
    let mut free = BTreeSet::new();
    for f in array(field(value, "free_wide_nodes")?)? {
        let i = u32v(f)? as usize;
        ensure(i > 0 && i < nodes.len() && free.insert(i))?;
        ensure(nodes[i].iter().all(|n| n.zero))?;
    }
    let mut leaves = BTreeMap::new();
    let mut seen = BTreeSet::new();
    let mut stack = if nodes.is_empty() {
        vec![]
    } else {
        vec![(0usize, 0u64)]
    };
    while let Some((wide, parent)) = stack.pop() {
        ensure(wide < nodes.len() && !free.contains(&wide) && seen.insert(wide))?;
        ensure(uint(&parents[wide])? == parent)?;
        for (side, node) in nodes[wide].iter().enumerate() {
            if node.count == 0 {
                ensure(wide == 0 && side == 1 && nodes[0][0].count == 1 && node.zero)?;
            } else if node.count == 1 {
                ensure(known_slots.contains(&(node.child as u32)))?;
                ensure(
                    leaves
                        .insert(node.child, (wide * 2 + side) as u64)
                        .is_none(),
                )?;
            } else {
                let child = node.child as usize;
                ensure(child > 0 && child < nodes.len())?;
                ensure(nodes[child].iter().all(|n| n.count > 0))?;
                ensure(node.count == nodes[child][0].count + nodes[child][1].count)?;
                stack.push((child, (wide * 2 + side) as u64));
            }
        }
    }
    ensure(seen.len() + free.len() == nodes.len())?;
    ensure(
        live_slots
            .iter()
            .all(|slot| leaves.contains_key(&(*slot as u64))),
    )?;
    let map = fields(field(value, "leaf_node_indices")?, &["n", "v"])?;
    let slots = array(map[1])?;
    ensure(slots.len() <= MAX_BODIES && uint(map[0])? == leaves.len() as u64)?;
    for (slot, index) in slots.iter().enumerate() {
        if index.is_null() {
            ensure(!leaves.contains_key(&(slot as u64)))?;
        } else {
            ensure(leaves.remove(&(slot as u64)) == Some(uint(index)?))?;
        }
    }
    ensure(leaves.is_empty())?;
    let optimization = fields(
        field(value, "optimization")?,
        &["rebuild_frame_index", "rebuild_start_index"],
    )?;
    for v in optimization {
        u32v(v)?;
    }
    Ok(())
}
pub(super) fn validate(value: &Value, dimension: u8) -> Result<()> {
    let root = array(value)?;
    let backend = &root[3];
    let storage = field(field(backend, "colliders")?, "colliders")?;
    let colliders = arena(storage)?;
    let mut known: BTreeSet<_> = colliders.keys().copied().collect();
    for id in array(&root[5])? {
        known.insert(raw_handle(id)?);
    }
    let slots: BTreeSet<_> = known.iter().map(|h| h.0).collect();
    let broad = field(backend, "broad_phase")?;
    fields(
        broad,
        &[
            "tree",
            "pairs",
            "pair_adjacency",
            "prev_updated_leaves",
            "pending_set_aabb",
            "changes_since_optimize",
            "reinsert_leaf_updates",
            "frame_index",
            "optimization_strategy",
            "adaptive_change_detection_margin",
        ],
    )?;
    let live_slots = colliders.keys().map(|h| h.0).collect();
    tree(
        field(broad, "tree")?,
        dimension as usize,
        &slots,
        &live_slots,
    )?;
    for key in ["frame_index", "changes_since_optimize"] {
        u32v(field(broad, key)?)?;
    }
    ensure(field(broad, "reinsert_leaf_updates")?.as_bool().is_some())?;
    ensure(field(broad, "adaptive_change_detection_margin")?.as_bool() == Some(false))?;
    ensure(text(field(broad, "optimization_strategy")?)? == "SubtreeOptimizer")?;
    let mut pairs = BTreeSet::new();
    let mut expected = BTreeMap::<_, BTreeSet<_>>::new();
    for entry in array(field(broad, "pairs")?)? {
        let entry = array(entry)?;
        ensure(entry.len() == 2)?;
        let ids = array(&entry[0])?;
        ensure(ids.len() == 2)?;
        let a = handle(&ids[0])?;
        let b = handle(&ids[1])?;
        ensure(a.0 < b.0 && known.contains(&a) && known.contains(&b) && pairs.insert((a, b)))?;
        u32v(&entry[1])?;
        expected.entry(a).or_default().insert(b);
        expected.entry(b).or_default().insert(a);
    }
    let adjacency = array(fields(field(broad, "pair_adjacency")?, &["data"])?[0])?;
    ensure(adjacency.len() <= MAX_BODIES)?;
    for (slot, entry) in adjacency.iter().enumerate() {
        let entry = array(entry)?;
        ensure(entry.len() == 2)?;
        let generation = u32v(&entry[0])? as u32;
        let h = (slot as u32, generation);
        let neighbors = array(&entry[1])?;
        if generation == u32::MAX {
            ensure(neighbors.is_empty())?;
            continue;
        }
        ensure(known.contains(&h))?;
        let mut actual = BTreeSet::new();
        for other in neighbors {
            ensure(actual.insert(handle(other)?))?;
        }
        ensure(actual == expected.remove(&h).unwrap_or_default())?;
    }
    ensure(expected.is_empty())?;
    let allocated = array(field(storage, "items")?)?.len() as u64;
    for leaf in array(field(broad, "prev_updated_leaves")?)? {
        ensure(u32v(leaf)? < allocated)?;
    }
    for h in array(field(broad, "pending_set_aabb")?)? {
        ensure(known.contains(&handle(h)?))?;
    }
    Ok(())
}
