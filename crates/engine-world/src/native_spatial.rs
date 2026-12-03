//! Bounded derived broad-phase state. Adapters supply committed world bounds;
//! this module never owns source transforms or exposes its arena indices.
use std::collections::{BTreeMap, BinaryHeap};

const MAX_OBJECTS: usize = 65_536;
const MAX_RESULTS: usize = 256;
const COORDINATE_LIMIT: f64 = 1_000_000_000.0;
pub type SpatialResult<T> = Result<T, &'static str>;

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Aabb {
    pub min: [f64; 3],
    pub max: [f64; 3],
}
impl Aabb {
    pub(crate) fn valid(self) -> bool {
        (0..3).all(|a| {
            self.min[a].is_finite()
                && self.max[a].is_finite()
                && self.min[a].abs() <= COORDINATE_LIMIT
                && self.max[a].abs() <= COORDINATE_LIMIT
                && self.min[a] <= self.max[a]
        })
    }
    fn union(self, other: Self) -> Self {
        Self {
            min: std::array::from_fn(|a| self.min[a].min(other.min[a])),
            max: std::array::from_fn(|a| self.max[a].max(other.max[a])),
        }
    }
    fn area(self) -> f64 {
        let d: [f64; 3] = std::array::from_fn(|a| self.max[a] - self.min[a]);
        2.0 * (d[0] * d[1] + d[1] * d[2] + d[2] * d[0])
    }
    fn intersects(self, other: Self) -> bool {
        (0..3).all(|a| self.min[a] <= other.max[a] && self.max[a] >= other.min[a])
    }
    fn distance2(self, point: [f64; 3]) -> f64 {
        (0..3)
            .map(|a| {
                (self.min[a] - point[a])
                    .max(point[a] - self.max[a])
                    .max(0.0)
                    .powi(2)
            })
            .sum()
    }
    fn ray(self, origin: [f64; 3], direction: [f64; 3], length: f64) -> Option<f64> {
        let (mut near, mut far) = (0.0_f64, length);
        for a in 0..3 {
            if direction[a] == 0.0 {
                if origin[a] < self.min[a] || origin[a] > self.max[a] {
                    return None;
                }
            } else {
                let x = (self.min[a] - origin[a]) / direction[a];
                let y = (self.max[a] - origin[a]) / direction[a];
                near = near.max(x.min(y));
                far = far.min(x.max(y));
                if near > far {
                    return None;
                }
            }
        }
        Some(near)
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct SpatialEntry {
    pub bounds: Aabb,
    pub layers: u32,
    pub enabled: bool,
    pub visible: bool,
}
#[derive(Debug, Clone, Copy)]
pub struct SpatialFilter {
    pub layers: u32,
    pub include_disabled: bool,
    pub include_hidden: bool,
}
impl Default for SpatialFilter {
    fn default() -> Self {
        Self {
            layers: u32::MAX,
            include_disabled: false,
            include_hidden: true,
        }
    }
}
impl SpatialFilter {
    fn accepts(self, e: SpatialEntry) -> bool {
        self.layers & e.layers != 0
            && (self.include_disabled || e.enabled)
            && (self.include_hidden || e.visible)
    }
}
#[derive(Debug, Clone)]
pub struct SpatialHit {
    pub object: String,
    pub distance: f64,
}
impl PartialEq for SpatialHit {
    fn eq(&self, other: &Self) -> bool {
        self.cmp(other).is_eq()
    }
}
impl Eq for SpatialHit {}
impl Ord for SpatialHit {
    fn cmp(&self, other: &Self) -> std::cmp::Ordering {
        self.distance
            .total_cmp(&other.distance)
            .then_with(|| self.object.cmp(&other.object))
    }
}
impl PartialOrd for SpatialHit {
    fn partial_cmp(&self, other: &Self) -> Option<std::cmp::Ordering> {
        Some(self.cmp(other))
    }
}
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
pub struct SpatialWork {
    pub updates: u64,
    pub refits: u64,
    pub rotations: u64,
}
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
pub struct QueryWork {
    pub visited_nodes: usize,
    pub tested_leaves: usize,
}
#[derive(Debug)]
pub struct SpatialQuery {
    pub hits: Vec<SpatialHit>,
    pub work: QueryWork,
}
#[derive(Debug)]
struct Node {
    parent: Option<usize>,
    children: Option<(usize, usize)>,
    bounds: Aabb,
    height: i32,
    leaf: Option<(String, SpatialEntry)>,
}
#[derive(Debug, Default)]
pub struct SpatialIndex {
    root: Option<usize>,
    nodes: Vec<Option<Node>>,
    free: Vec<usize>,
    objects: BTreeMap<String, usize>,
    work: SpatialWork,
}
impl SpatialIndex {
    pub fn len(&self) -> usize {
        self.objects.len()
    }
    pub fn is_empty(&self) -> bool {
        self.objects.is_empty()
    }
    pub fn work(&self) -> SpatialWork {
        self.work
    }
    pub fn height(&self) -> i32 {
        self.root.map_or(0, |i| self.node(i).height)
    }
    fn node(&self, i: usize) -> &Node {
        self.nodes[i].as_ref().expect("live spatial node")
    }
    fn node_mut(&mut self, i: usize) -> &mut Node {
        self.nodes[i].as_mut().expect("live spatial node")
    }
    fn allocate(&mut self, node: Node) -> usize {
        if let Some(i) = self.free.pop() {
            self.nodes[i] = Some(node);
            i
        } else {
            self.nodes.push(Some(node));
            self.nodes.len() - 1
        }
    }
    fn release(&mut self, i: usize) {
        self.nodes[i] = None;
        self.free.push(i);
    }
    fn replace(&mut self, parent: Option<usize>, old: usize, new: usize) {
        if let Some(p) = parent {
            let (left, right) = self.node(p).children.expect("branch");
            self.node_mut(p).children = Some(if left == old {
                (new, right)
            } else {
                assert_eq!(right, old);
                (left, new)
            });
        } else {
            self.root = Some(new);
        }
        self.node_mut(new).parent = parent;
    }
    fn refit(&mut self, i: usize) {
        if let Some((l, r)) = self.node(i).children {
            let bounds = self.node(l).bounds.union(self.node(r).bounds);
            let height = 1 + self.node(l).height.max(self.node(r).height);
            let n = self.node_mut(i);
            n.bounds = bounds;
            n.height = height;
            self.work.refits += 1;
        }
    }
    fn balance(&mut self, a: usize) -> usize {
        let Some((b, c)) = self.node(a).children else {
            return a;
        };
        let delta = self.node(c).height - self.node(b).height;
        if delta.abs() <= 1 {
            return a;
        }
        let top = if delta > 1 { c } else { b };
        let (d, e) = self.node(top).children.expect("tall branch");
        let (tall, short) = if self.node(d).height > self.node(e).height {
            (d, e)
        } else {
            (e, d)
        };
        self.replace(self.node(a).parent, a, top);
        self.node_mut(a).parent = Some(top);
        if delta > 1 {
            self.node_mut(top).children = Some((a, tall));
            self.node_mut(a).children = Some((b, short));
        } else {
            self.node_mut(top).children = Some((tall, a));
            self.node_mut(a).children = Some((short, c));
        }
        self.node_mut(tall).parent = Some(top);
        self.node_mut(short).parent = Some(a);
        self.refit(a);
        self.refit(top);
        self.work.rotations += 1;
        top
    }
    fn repair(&mut self, mut at: Option<usize>) {
        while let Some(i) = at {
            self.refit(i);
            let top = self.balance(i);
            at = self.node(top).parent;
        }
    }
    fn attach(&mut self, leaf: usize) {
        let Some(mut sibling) = self.root else {
            self.root = Some(leaf);
            return;
        };
        let bounds = self.node(leaf).bounds;
        while let Some((l, r)) = self.node(sibling).children {
            let left = self.node(l).bounds;
            let right = self.node(r).bounds;
            let lc = left.union(bounds).area() - left.area();
            let rc = right.union(bounds).area() - right.area();
            sibling = if lc < rc || (lc == rc && self.node(l).height <= self.node(r).height) {
                l
            } else {
                r
            };
        }
        let old_parent = self.node(sibling).parent;
        let parent = self.allocate(Node {
            parent: old_parent,
            children: Some((sibling, leaf)),
            bounds: self.node(sibling).bounds.union(bounds),
            height: 1,
            leaf: None,
        });
        self.replace(old_parent, sibling, parent);
        self.node_mut(sibling).parent = Some(parent);
        self.node_mut(leaf).parent = Some(parent);
        self.repair(Some(parent));
    }
    fn detach(&mut self, leaf: usize) {
        let Some(parent) = self.node(leaf).parent else {
            self.root = None;
            return;
        };
        let (l, r) = self.node(parent).children.expect("branch");
        let sibling = if l == leaf { r } else { l };
        let grand = self.node(parent).parent;
        self.replace(grand, parent, sibling);
        self.release(parent);
        self.node_mut(leaf).parent = None;
        self.repair(grand);
    }
    /// # Errors
    /// Rejects invalid IDs/bounds or capacity before changing derived state.
    pub fn upsert(&mut self, object: &str, entry: SpatialEntry) -> SpatialResult<bool> {
        if !crate::native_components::semantic_id(object) || !entry.bounds.valid() {
            return Err("SDK_SPATIAL_INVALID");
        }
        if let Some(&i) = self.objects.get(object) {
            let previous = self.node(i).leaf.as_ref().expect("leaf").1;
            if previous == entry {
                return Ok(false);
            }
            if previous.bounds != entry.bounds {
                self.detach(i);
                self.node_mut(i).bounds = entry.bounds;
                self.attach(i);
            }
            self.node_mut(i).leaf.as_mut().expect("leaf").1 = entry;
        } else {
            if self.objects.len() >= MAX_OBJECTS {
                return Err("SDK_SPATIAL_LIMIT");
            }
            let i = self.allocate(Node {
                parent: None,
                children: None,
                bounds: entry.bounds,
                height: 0,
                leaf: Some((object.to_owned(), entry)),
            });
            self.objects.insert(object.to_owned(), i);
            self.attach(i);
        }
        self.work.updates += 1;
        Ok(true)
    }
    pub fn remove(&mut self, object: &str) -> bool {
        let Some(i) = self.objects.remove(object) else {
            return false;
        };
        self.detach(i);
        self.release(i);
        self.work.updates += 1;
        true
    }
    fn query(
        &self,
        filter: SpatialFilter,
        limit: usize,
        distance: impl Fn(Aabb) -> Option<f64>,
    ) -> SpatialResult<SpatialQuery> {
        if !(1..=MAX_RESULTS).contains(&limit) {
            return Err("SDK_SPATIAL_QUERY_LIMIT");
        }
        let mut stack = Vec::new();
        if let Some(root) = self.root {
            stack.push(root);
        }
        let mut hits = BinaryHeap::<SpatialHit>::new();
        let mut work = QueryWork::default();
        while let Some(i) = stack.pop() {
            work.visited_nodes += 1;
            let node = self.node(i);
            let Some(d) = distance(node.bounds) else {
                continue;
            };
            if hits.len() == limit && d > hits.peek().expect("full result heap").distance {
                continue;
            }
            if let Some((id, entry)) = &node.leaf {
                work.tested_leaves += 1;
                if !filter.accepts(*entry) {
                    continue;
                }
                let hit = SpatialHit {
                    object: id.clone(),
                    distance: d,
                };
                if hits.len() < limit {
                    hits.push(hit);
                } else if hit < *hits.peek().expect("full result heap") {
                    hits.pop();
                    hits.push(hit);
                }
            } else {
                let (l, r) = node.children.expect("branch");
                // Visit the nearer branch first; equal distances retain stable topology order.
                let dl = distance(self.node(l).bounds);
                let dr = distance(self.node(r).bounds);
                match (dl, dr) {
                    (Some(a), Some(b)) => {
                        if a <= b {
                            stack.push(r);
                            stack.push(l);
                        } else {
                            stack.push(l);
                            stack.push(r);
                        }
                    }
                    (Some(_), None) => stack.push(l),
                    (None, Some(_)) => stack.push(r),
                    (None, None) => {}
                }
            }
        }
        Ok(SpatialQuery {
            hits: hits.into_sorted_vec(),
            work,
        })
    }
    /// # Errors
    /// Rejects invalid region or result limit. Returns ordered broad-phase candidates.
    pub fn region(
        &self,
        bounds: Aabb,
        filter: SpatialFilter,
        limit: usize,
    ) -> SpatialResult<SpatialQuery> {
        if !bounds.valid() {
            return Err("SDK_SPATIAL_INVALID");
        }
        self.query(filter, limit, |b| b.intersects(bounds).then_some(0.0))
    }
    /// # Errors
    /// Rejects invalid point, distance or result limit. Distance is point-to-box distance.
    pub fn nearest(
        &self,
        point: [f64; 3],
        radius: f64,
        filter: SpatialFilter,
        limit: usize,
    ) -> SpatialResult<SpatialQuery> {
        if !point_valid(point) || !radius.is_finite() || !(0.0..=COORDINATE_LIMIT).contains(&radius)
        {
            return Err("SDK_SPATIAL_INVALID");
        }
        let mut result = self.query(filter, limit, |b| {
            let d = b.distance2(point);
            (d <= radius * radius).then_some(d)
        })?;
        for hit in &mut result.hits {
            hit.distance = hit.distance.sqrt();
        }
        Ok(result)
    }
    /// # Errors
    /// Rejects invalid origin/direction/length or result limit. Not a mesh/physics raycast.
    pub fn ray(
        &self,
        origin: [f64; 3],
        direction: [f64; 3],
        length: f64,
        filter: SpatialFilter,
        limit: usize,
    ) -> SpatialResult<SpatialQuery> {
        let norm = direction.iter().map(|v| v * v).sum::<f64>().sqrt();
        if !point_valid(origin)
            || !point_valid(direction)
            || norm <= 1e-12
            || !length.is_finite()
            || !(0.0..=COORDINATE_LIMIT).contains(&length)
        {
            return Err("SDK_SPATIAL_INVALID");
        }
        let unit = direction.map(|v| v / norm);
        self.query(filter, limit, |b| b.ray(origin, unit, length))
    }
}
fn point_valid(point: [f64; 3]) -> bool {
    point
        .iter()
        .all(|v| v.is_finite() && v.abs() <= COORDINATE_LIMIT)
}

#[cfg(test)]
mod tests;
