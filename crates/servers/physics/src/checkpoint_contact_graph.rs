//! Contact graph connectivity preflight on bounded values, without backend graph loading.
use crate::checkpoint_storage::{arena, array, field, fields, handle, raw_handle, uint};
use crate::{MAX_BODIES, Result, error};
use ciborium::Value;
use std::collections::{BTreeMap, BTreeSet};
type Handle = (u32, u32);
const END: u64 = u32::MAX as u64;
fn invalid() -> crate::Error {
    error("PHYSICS_SAVE_CONTACT_GRAPH_INVALID", None)
}
fn ensure(ok: bool) -> Result<()> {
    if ok { Ok(()) } else { Err(invalid()) }
}
fn pair(v: &Value) -> Result<[u64; 2]> {
    let a = array(v)?;
    ensure(a.len() == 2)?;
    Ok([uint(&a[0])?, uint(&a[1])?])
}
pub(super) struct Graph<'a> {
    pub nodes: Vec<Handle>,
    pub edges: &'a [Value],
    pub ends: Vec<[usize; 2]>,
}
fn graph<'a>(v: &'a Value, known: &BTreeSet<Handle>, contact: bool) -> Result<Graph<'a>> {graph_kind(v,known,Some(contact))}
pub(super) fn graph_kind<'a>(v:&'a Value,known:&BTreeSet<Handle>,contact:Option<bool>)->Result<Graph<'a>> {
    let graph = fields(field(v, "graph")?, &["nodes", "edges"])?;
    let nodes = array(graph[0])?;
    let edges = array(graph[1])?;
    ensure(nodes.len() <= 2 * MAX_BODIES && edges.len() <= 262144)?;
    let mut identities = Vec::new();
    let mut seen = BTreeSet::new();
    for node in nodes {
        fields(node, &["weight", "next"])?;
        let h = handle(field(node, "weight")?)?;
        ensure(known.contains(&h) && seen.insert(h))?;
        identities.push(h);
        pair(field(node, "next")?)?;
    }
    let mut ends = Vec::new();
    let mut pairs = BTreeSet::new();
    for edge in edges {
        fields(edge, &["weight", "next", "prev", "node"])?;
        let n = pair(field(edge, "node")?)?;
        ensure(n[0] < nodes.len() as u64 && n[1] < nodes.len() as u64 && n[0] != n[1])?;
        if contact.is_some(){ensure(pairs.insert((n[0].min(n[1]), n[0].max(n[1]))))?;}
        pair(field(edge, "next")?)?;
        pair(field(edge, "prev")?)?;
        let end = [n[0] as usize, n[1] as usize];
        if contact==Some(true) {
            let w = field(edge, "weight")?;
            ensure(
                handle(field(w, "collider1")?)? == identities[end[0]]
                    && handle(field(w, "collider2")?)? == identities[end[1]],
            )?;
            fields(field(w, "contacts")?, &["Rigid"])?;
        } else if contact==Some(false) {
            for flag in fields(
                field(edge, "weight")?,
                &["intersecting", "start_event_emitted"],
            )? {
                ensure(flag.as_bool().is_some())?;
            }
        }
        ends.push(end);
    }
    let mut visited = vec![[false; 2]; edges.len()];
    for (i, node) in nodes.iter().enumerate() {
        for direction in 0..2 {
            let mut current = pair(field(node, "next")?)?[direction];
            let mut previous = END;
            while current != END {
                ensure(current < edges.len() as u64)?;
                let e = current as usize;
                ensure(!visited[e][direction] && ends[e][direction] == i)?;
                ensure(pair(field(&edges[e], "prev")?)?[direction] == previous)?;
                visited[e][direction] = true;
                previous = current;
                current = pair(field(&edges[e], "next")?)?[direction];
            }
        }
    }
    ensure(visited.iter().all(|v| v[0] && v[1]))?;
    Ok(Graph {
        nodes: identities,
        edges,
        ends,
    })
}
fn indices(
    narrow: &Value,
    contact: &Graph<'_>,
    intersection: &Graph<'_>,
    known: &BTreeSet<Handle>,
) -> Result<()> {
    let entries = array(field(field(narrow, "graph_indices")?, "data")?)?;
    ensure(entries.len() <= MAX_BODIES)?;
    let mut counts = [0; 2];
    for (slot, v) in entries.iter().enumerate() {
        let v = array(v)?;
        ensure(v.len() == 2)?;
        let generation = uint(&v[0])?;
        ensure(generation <= END)?;
        if generation != END {
            ensure(known.contains(&(slot as u32, generation as u32)))?;
        }
        for (i, (name, graph)) in [
            ("contact_graph_index", contact),
            ("intersection_graph_index", intersection),
        ]
        .iter()
        .enumerate()
        {
            let idx = uint(field(&v[1], name)?)?;
            ensure(idx <= END)?;
            if idx != END {
                ensure(generation != END && idx < graph.nodes.len() as u64)?;
                ensure(graph.nodes[idx as usize] == (slot as u32, generation as u32))?;
                counts[i] += 1;
            }
        }
    }
    ensure(counts == [contact.nodes.len(), intersection.nodes.len()])
}
fn touching(edge: &Value) -> Result<bool> {
    let rigid = field(field(field(edge, "weight")?, "contacts")?, "Rigid")?;
    let clusters = array(field(rigid, "solver_clusters")?)?;
    let manifolds = if clusters.is_empty() {
        array(field(rigid, "manifolds")?)?
    } else {
        clusters
    };
    let mut active = false;
    for m in manifolds {
        active |= !array(field(field(m, "data")?, "solver_contacts")?)?.is_empty();
    }
    Ok(active)
}
fn links(root: &[Value], graph: &Graph<'_>, colliders: &BTreeMap<Handle, &Value>,extended:bool) -> Result<()> {
    let backend = &root[3];
    let storage = field(field(backend, "bodies")?, "bodies")?;
    let bodies = arena(storage)?;
    let body_slots = array(field(storage, "items")?)?.len();
    let generation = uint(field(storage, "generation")?)?;
    let p = field(field(backend, "islands")?, "persistent")?;
    let islands = array(field(field(p, "islands")?, "v")?)?;
    let locations = array(field(p, "contact_link_locs")?)?;
    ensure(locations.len() <= graph.edges.len())?;
    if !extended{ensure(array(field(p, "joint_link_locs")?)?.is_empty())?;}
    let valid_body = |h: Handle| -> bool {
        if bodies.contains_key(&h) {
            true
        } else {
            let successor = bodies
                .range((h.0, 0)..=(h.0, u32::MAX))
                .next()
                .map_or(generation, |(h, _)| h.1 as u64);
            (h.0 as usize) < body_slots && (h.1 as u64) < successor
        }
    };
    let member = |h: Handle| -> Result<Option<u64>> {
        let Some(body) = bodies.get(&h) else {
            return Ok(None);
        };
        let id = uint(field(field(body, "ids")?, "island_id")?)?;
        Ok((id != END).then_some(id))
    };
    let mut linked = BTreeMap::new();
    for (id, island) in islands.iter().enumerate() {
        if island.is_null() {
            continue;
        }
        if !extended{ensure(array(field(island, "joint_links")?)?.is_empty())?;}
        let links = array(field(island, "contact_links")?)?;
        for (index, link) in links.iter().enumerate() {
            let edge = uint(field(link, "edge_id")?)?;
            ensure(edge < graph.edges.len() as u64 && linked.insert(edge, id as u64).is_none())?;
            let loc = locations.get(edge as usize).ok_or_else(invalid)?;
            ensure(
                pair(loc)? == [id as u64, index as u64] && touching(&graph.edges[edge as usize])?,
            )?;
            let endpoints = [
                handle(field(link, "body1")?)?,
                handle(field(link, "body2")?)?,
            ];
            let mut has_member = false;
            for side in 0..2 {
                let h = endpoints[side];
                ensure(valid_body(h))?;
                if let Some(m) = member(h)? {
                    ensure(m == id as u64)?;
                    has_member = true;
                }
                let collider = graph.nodes[graph.ends[edge as usize][side]];
                if let Some(co) = colliders.get(&collider) {
                    ensure(handle(field(field(co, "parent")?, "handle")?)? == h)?;
                }
            }
            ensure(has_member)?;
        }
    }
    for (edge, v) in locations.iter().enumerate() {
        let loc = pair(v)?;
        if loc == [END; 2] {
            ensure(!linked.contains_key(&(edge as u64)))?;
        } else {
            ensure(linked.get(&(edge as u64)) == Some(&loc[0]))?;
        }
    }
    // Every touching edge with a surviving island member must have a reverse link.
    for (edge, ends) in graph.ends.iter().enumerate() {
        if !touching(&graph.edges[edge])? {
            continue;
        }
        for node in ends {
            if let Some(co) = colliders.get(&graph.nodes[*node]) {
                let h = handle(field(field(co, "parent")?, "handle")?)?;
                if let Some(id) = member(h)? {
                    ensure(linked.get(&(edge as u64)) == Some(&id))?;
                }
            }
        }
    }
    for entry in array(field(p, "removal_journal")?)? {
        for name in ["body1", "body2"] {
            ensure(valid_body(handle(field(entry, name)?)?))?;
        }
    }
    Ok(())
}
pub(super) fn validate(value: &Value) -> Result<()> {validate_policy(value,false)}
pub(super) fn validate_policy(value:&Value,extended:bool)->Result<()> {
    let root = array(value)?;
    let backend = &root[3];
    let colliders = arena(field(field(backend, "colliders")?, "colliders")?)?;
    let mut known: BTreeSet<_> = colliders.keys().copied().collect();
    for v in array(&root[5])? {
        known.insert(raw_handle(v)?);
    }
    let narrow = field(backend, "narrow_phase")?;
    let contacts = graph(field(narrow, "contact_graph")?, &known, true)?;
    let intersections = graph(field(narrow, "intersection_graph")?, &known, false)?;
    indices(narrow, &contacts, &intersections, &known)?;
    links(root, &contacts, &colliders,extended)
}
