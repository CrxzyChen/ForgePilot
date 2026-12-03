//! Shared incremental hierarchy cache for affine dimensions. Plans are unpublished
//! until all affected derived systems validate.
use super::{StorageError, error};
use crate::native_object_graph::ObjectGraph;
use std::collections::{BTreeMap, BTreeSet, VecDeque};
#[derive(Debug, Clone)]
struct Node<const N: usize> {
    local: [f64; N],
    parent: Option<String>,
    world: [f64; N],
}
#[derive(Debug, Default)]
pub(super) struct Cache<const N: usize> {
    nodes: BTreeMap<String, Node<N>>,
}
pub(super) struct Plan<const N: usize> {
    nodes: BTreeMap<String, Option<Node<N>>>,
    pub delta: Vec<(String, Option<[f64; N]>)>,
    pub computations: usize,
}
impl<const N: usize> Plan<N> {
    pub(super) fn world(&self, id: &str, cache: &Cache<N>) -> Option<[f64; N]> {
        match self.nodes.get(id) {
            Some(node) => node.as_ref().map(|n| n.world),
            None => cache.world(id),
        }
    }
}
impl<const N: usize> Cache<N> {
    pub(super) fn world(&self, id: &str) -> Option<[f64; N]> {
        self.nodes.get(id).map(|n| n.world)
    }
    pub(super) fn snapshot(&self) -> BTreeMap<String, [f64; N]> {
        self.nodes
            .iter()
            .map(|(id, n)| (id.clone(), n.world))
            .collect()
    }
    pub(super) fn publish(&mut self, plan: Plan<N>) -> (Vec<(String, Option<[f64; N]>)>, usize) {
        for (id, node) in plan.nodes {
            if let Some(node) = node {
                self.nodes.insert(id, node);
            } else {
                self.nodes.remove(&id);
            }
        }
        (plan.delta, plan.computations)
    }
    #[allow(clippy::float_cmp)]
    pub(super) fn stage(
        &self,
        graph: &ObjectGraph,
        dirty: BTreeSet<String>,
        local_transform: impl Fn(&str) -> Result<[f64; N], StorageError>,
        identity: [f64; N],
        compose: impl Fn([f64; N], [f64; N]) -> Result<[f64; N], StorageError>,
    ) -> Result<Plan<N>, StorageError> {
        let cache = self;
        let mut plan = Plan {
            nodes: BTreeMap::new(),
            delta: Vec::new(),
            computations: 0,
        };
        let mut roots = VecDeque::new();
        for id in dirty {
            let Some(record) = graph.get(&id) else {
                plan.nodes.insert(id, None);
                continue;
            };
            let local = local_transform(&id)?;
            let parent = record.local.parent.clone();
            if cache
                .nodes
                .get(&id)
                .is_some_and(|n| n.local == local && n.parent == parent)
            {
                continue;
            }
            roots.push_back(id.clone());
            plan.nodes.insert(
                id,
                Some(Node {
                    local,
                    parent,
                    world: identity,
                }),
            );
        }
        let mut affected = BTreeSet::new();
        while let Some(id) = roots.pop_front() {
            if affected.insert(id.clone()) {
                roots.extend(graph.children_of(&id).cloned());
            }
        }
        // Resolve parent paths iteratively; each affected matrix is composed once.
        let mut done = BTreeSet::new();
        for id in &affected {
            let mut path = Vec::new();
            let mut current = Some(id.clone());
            while let Some(key) = current {
                if !affected.contains(&key) || done.contains(&key) {
                    break;
                }
                if !plan.nodes.contains_key(&key) {
                    let node = cache
                        .nodes
                        .get(&key)
                        .cloned()
                        .ok_or_else(|| error("SDK_TRANSFORM_CACHE_MISSING"))?;
                    plan.nodes.insert(key.clone(), Some(node));
                }
                current = plan.nodes[&key].as_ref().and_then(|n| n.parent.clone());
                path.push(key);
            }
            for key in path.into_iter().rev() {
                let node = plan.nodes[&key].as_ref().expect("present affected node");
                let parent = match &node.parent {
                    None => identity,
                    Some(p) => {
                        plan.nodes
                            .get(p)
                            .and_then(Option::as_ref)
                            .or_else(|| cache.nodes.get(p))
                            .ok_or_else(|| error("SDK_TRANSFORM_CACHE_MISSING"))?
                            .world
                    }
                };
                let world = compose(parent, node.local).map_err(|mut error| {
                    error.detail = format!("{key}: composed transform is not finite");
                    error
                })?;
                plan.nodes
                    .get_mut(&key)
                    .and_then(Option::as_mut)
                    .expect("present affected node")
                    .world = world;
                plan.computations += 1;
                done.insert(key);
            }
        }
        for (id, node) in &plan.nodes {
            let next = node.as_ref().map(|n| n.world);
            if next != cache.nodes.get(id).map(|n| n.world) {
                plan.delta.push((id.clone(), next));
            }
        }
        Ok(plan)
    }
}
