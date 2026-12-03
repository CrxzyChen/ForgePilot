//! Resident hierarchy and object flags. Gameplay/transport adapters own authority
//! and callback scheduling; this index owns validation and incremental propagation.
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet, VecDeque};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ObjectState {
    pub name: String,
    pub parent: Option<String>,
    pub enabled: bool,
    pub visible: bool,
    pub order: u64,
}
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct EffectiveState {
    pub enabled: bool,
    pub visible: bool,
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ObjectRecord {
    pub local: ObjectState,
    pub effective: EffectiveState,
    pub version: u64,
}
pub type GraphResult<T> = Result<T, &'static str>;
pub type ObjectDelta = Vec<(String, Option<ObjectRecord>)>;

#[derive(Debug)]
pub enum ObjectChange {
    Insert { id: String, state: ObjectState },
    Update { id: String, state: ObjectState },
    RemoveSubtree { id: String },
}

#[derive(Debug)]
pub struct ObjectGraph {
    nodes: BTreeMap<String, ObjectRecord>,
    children: BTreeMap<Option<String>, BTreeSet<String>>,
    undo: Option<BTreeMap<String, Option<ObjectRecord>>>,
    callback_outer: Option<BTreeMap<String, Option<ObjectRecord>>>,
    visits: u64,
}
fn effective(local: &ObjectState, parent: Option<EffectiveState>) -> EffectiveState {
    let enabled = local.enabled && parent.is_none_or(|p| p.enabled);
    EffectiveState {
        enabled,
        visible: enabled && local.visible && parent.is_none_or(|p| p.visible),
    }
}
fn validate(id: &str, local: &ObjectState) -> GraphResult<()> {
    if !crate::native_components::semantic_id(id)
        || local
            .parent
            .as_ref()
            .is_some_and(|p| !crate::native_components::semantic_id(p))
        || local.name.is_empty()
        || local.name.chars().count() > 120
        || local.order > 9_007_199_254_740_991
    {
        return Err("SDK_OBJECT_METADATA_INVALID");
    }
    Ok(())
}
impl ObjectGraph {
    pub(crate) fn changed_ids(&self) -> impl Iterator<Item = &String> {
        self.undo.iter().flat_map(|undo| undo.keys())
    }
    pub(crate) fn children_of(&self, id: &str) -> impl Iterator<Item = &String> {
        self.children
            .get(&Some(id.to_owned()))
            .into_iter()
            .flatten()
    }
    /// Parent-first traversal for compiling immutable catalogs at load time.
    pub(crate) fn parent_first_ids(&self) -> Vec<String> {
        let mut queue: VecDeque<String> = self
            .children
            .get(&None)
            .into_iter()
            .flatten()
            .cloned()
            .collect();
        let mut ids = Vec::with_capacity(self.nodes.len());
        while let Some(id) = queue.pop_front() {
            queue.extend(
                self.children
                    .get(&Some(id.clone()))
                    .into_iter()
                    .flatten()
                    .cloned(),
            );
            ids.push(id);
        }
        ids
    }
    /// Rebuild indexes and verify, rather than trusting serialized effective flags.
    /// # Errors
    /// Rejects invalid source state, derived flags or non-JS-safe versions.
    pub fn restore(records: BTreeMap<String, ObjectRecord>) -> GraphResult<Self> {
        let mut graph = Self::open(
            records
                .iter()
                .map(|(id, r)| (id.clone(), r.local.clone()))
                .collect(),
        )?;
        for (id, record) in records {
            let node = graph.nodes.get_mut(&id).ok_or("SDK_OBJECT_INDEX_INVALID")?;
            if record.effective != node.effective || record.version > 9_007_199_254_740_991 {
                return Err("SDK_OBJECT_CHECKPOINT_INVALID");
            }
            node.version = record.version;
        }
        Ok(graph)
    }
    /// Validate and derive the full initial graph once, without recursive traversal.
    /// # Errors
    /// Rejects invalid metadata, duplicate IDs, missing parents, cycles and capacity.
    pub fn open(objects: Vec<(String, ObjectState)>) -> GraphResult<Self> {
        if objects.len() > 65_536 {
            return Err("SDK_OBJECT_LIMIT");
        }
        let mut graph = Self {
            nodes: BTreeMap::new(),
            children: BTreeMap::new(),
            undo: None,
            callback_outer: None,
            visits: 0,
        };
        for (id, local) in objects {
            validate(&id, &local)?;
            graph
                .children
                .entry(local.parent.clone())
                .or_default()
                .insert(id.clone());
            let record = ObjectRecord {
                effective: effective(&local, None),
                local,
                version: 0,
            };
            if graph.nodes.insert(id, record).is_some() {
                return Err("SDK_OBJECT_DUPLICATE");
            }
        }
        if graph.nodes.values().any(|n| {
            n.local
                .parent
                .as_ref()
                .is_some_and(|p| !graph.nodes.contains_key(p))
        }) {
            return Err("SDK_OBJECT_PARENT_MISSING");
        }
        let mut queue: VecDeque<String> = graph
            .children
            .get(&None)
            .into_iter()
            .flatten()
            .cloned()
            .collect();
        let mut seen = 0;
        while let Some(id) = queue.pop_front() {
            let node = &graph.nodes[&id];
            let next = effective(
                &node.local,
                node.local.parent.as_ref().map(|p| graph.nodes[p].effective),
            );
            graph
                .nodes
                .get_mut(&id)
                .ok_or("SDK_OBJECT_INDEX_INVALID")?
                .effective = next;
            seen += 1;
            queue.extend(graph.children.get(&Some(id)).into_iter().flatten().cloned());
        }
        if seen != graph.nodes.len() {
            return Err("SDK_OBJECT_CYCLE");
        }
        Ok(graph)
    }
    #[must_use]
    pub fn get(&self, id: &str) -> Option<&ObjectRecord> {
        self.nodes.get(id)
    }
    pub fn object_ids(&self) -> impl Iterator<Item = &str> {
        self.nodes.keys().map(String::as_str)
    }
    /// Last callback's committed state, hiding queued edits and new objects.
    #[must_use]
    pub fn committed(&self, id: &str) -> Option<&ObjectRecord> {
        if self.callback_outer.is_some()
            && let Some(original) = self.undo.as_ref().and_then(|journal| journal.get(id))
        {
            return original.as_ref();
        }
        self.nodes.get(id)
    }
    /// # Errors
    /// Rejects missing Tick or nested callback scopes.
    pub fn begin_callback(&mut self) -> GraphResult<()> {
        self.require_transaction()?;
        if self.callback_outer.is_some() {
            return Err("SDK_OBJECT_CALLBACK_ACTIVE");
        }
        self.callback_outer = self.undo.take();
        self.undo = Some(BTreeMap::new());
        Ok(())
    }
    /// # Errors
    /// Rejects missing callback scope.
    pub fn commit_callback(&mut self) -> GraphResult<()> {
        let mut outer = self
            .callback_outer
            .take()
            .ok_or("SDK_OBJECT_CALLBACK_MISSING")?;
        for (id, original) in self.undo.take().ok_or("SDK_OBJECT_TRANSACTION_MISSING")? {
            outer.entry(id).or_insert(original);
        }
        self.undo = Some(outer);
        Ok(())
    }
    /// Explicit full snapshot; ordinary reads use the index.
    #[must_use]
    pub fn snapshot(&self) -> BTreeMap<String, ObjectRecord> {
        self.nodes.clone()
    }
    #[must_use]
    pub fn propagation_visits(&self) -> u64 {
        self.visits
    }
    #[must_use]
    pub fn undo_nodes(&self) -> usize {
        self.undo.as_ref().map_or(0, BTreeMap::len)
    }
    /// # Errors
    /// Rejects an overlapping transaction.
    pub fn begin(&mut self) -> GraphResult<()> {
        if self.undo.is_some() {
            return Err("SDK_OBJECT_TRANSACTION_ACTIVE");
        }
        self.undo = Some(BTreeMap::new());
        Ok(())
    }
    /// Atomic callback batch within the active Tick. Keep earlier successful
    /// callbacks on failure; retain their earliest Tick state for final rollback.
    /// # Errors
    /// Rejects more than 256 commands and any invalid command without partial changes.
    pub fn apply_batch(&mut self, changes: Vec<ObjectChange>) -> GraphResult<()> {
        self.require_transaction()?;
        if changes.len() > 256 {
            return Err("SDK_OBJECT_BATCH_LIMIT");
        }
        self.atomic_changes(|graph| {
            for change in changes {
                match change {
                    ObjectChange::Insert { id, state } => graph.insert(id, state)?,
                    ObjectChange::Update { id, state } => graph.update(&id, state)?,
                    ObjectChange::RemoveSubtree { id } => { graph.remove_subtree(&id)?; }
                }
            }
            Ok(())
        })
    }

    /// Trusted World transition. Members were validated against the prefab and are
    /// inserted parent first. Restoring a member retains its metadata revision.
    pub(crate) fn swap_residency(
        &mut self,
        departures: &[String],
        arrivals: Vec<(String, ObjectState, u64)>,
    ) -> GraphResult<()> {
        self.atomic_changes(|graph| {
            for root in departures { graph.remove_subtree(root)?; }
            for (id, state, version) in arrivals {
                graph.insert(id.clone(), state)?;
                graph.nodes.get_mut(&id).expect("inserted graph node").version = version;
            }
            Ok(())
        })
    }

    fn atomic_changes(&mut self, edit: impl FnOnce(&mut Self) -> GraphResult<()>) -> GraphResult<()> {
        let mut outer = self.undo.take().ok_or("SDK_OBJECT_TRANSACTION_MISSING")?;
        self.undo = Some(BTreeMap::new());
        if let Err(error) = edit(self) {
            let failed = self.undo.take().expect("active graph batch");
            self.restore_nodes(failed);
            self.undo = Some(outer);
            return Err(error);
        }
        for (id, original) in self.undo.take().ok_or("SDK_OBJECT_TRANSACTION_MISSING")? {
            outer.entry(id).or_insert(original);
        }
        self.undo = Some(outer);
        Ok(())
    }
    fn require_transaction(&self) -> GraphResult<()> {
        if self.undo.is_none() {
            return Err("SDK_OBJECT_TRANSACTION_MISSING");
        }
        Ok(())
    }
    fn save(&mut self, id: &str) {
        self.undo
            .as_mut()
            .expect("active transaction")
            .entry(id.into())
            .or_insert_with(|| self.nodes.get(id).cloned());
    }
    #[allow(clippy::ref_option)] // Borrow the actual BTreeMap key without allocating another String.
    fn remove_edge(&mut self, id: &str, parent: &Option<String>) {
        if let Some(children) = self.children.get_mut(parent) {
            children.remove(id);
            if children.is_empty() {
                self.children.remove(parent);
            }
        }
    }
    /// # Errors
    /// Rejects invalid identity/metadata, missing parent, duplicate ID or capacity.
    pub fn insert(&mut self, id: String, local: ObjectState) -> GraphResult<()> {
        self.require_transaction()?;
        validate(&id, &local)?;
        if self.nodes.contains_key(&id) {
            return Err("SDK_OBJECT_DUPLICATE");
        }
        if self.nodes.len() >= 65_536 {
            return Err("SDK_OBJECT_LIMIT");
        }
        let parent = match &local.parent {
            Some(p) => Some(
                self.nodes
                    .get(p)
                    .ok_or("SDK_OBJECT_PARENT_MISSING")?
                    .effective,
            ),
            None => None,
        };
        self.save(&id);
        self.children
            .entry(local.parent.clone())
            .or_default()
            .insert(id.clone());
        self.nodes.insert(
            id,
            ObjectRecord {
                effective: effective(&local, parent),
                local,
                version: 0,
            },
        );
        Ok(())
    }
    /// Stages only nodes whose inherited flags change, then commits atomically.
    /// # Errors
    /// Rejects invalid metadata, unknown parents, cycles and exhausted versions.
    pub fn update(&mut self, id: &str, local: ObjectState) -> GraphResult<()> {
        self.require_transaction()?;
        validate(id, &local)?;
        let original = self.nodes.get(id).ok_or("SDK_OBJECT_MISSING")?;
        if original.local == local {
            return Ok(());
        }
        let mut ancestor = local.parent.as_deref();
        while let Some(parent) = ancestor {
            if parent == id {
                return Err("SDK_OBJECT_CYCLE");
            }
            ancestor = self
                .nodes
                .get(parent)
                .ok_or("SDK_OBJECT_PARENT_MISSING")?
                .local
                .parent
                .as_deref();
        }
        let root = ObjectRecord {
            effective: effective(
                &local,
                local.parent.as_ref().map(|p| self.nodes[p].effective),
            ),
            local,
            version: original
                .version
                .checked_add(1)
                .filter(|version| *version <= 9_007_199_254_740_991)
                .ok_or("SDK_OBJECT_VERSION_EXHAUSTED")?,
        };
        let mut queue = VecDeque::from([(id.to_owned(), root)]);
        let mut changes = BTreeMap::new();
        let mut visits = 1;
        while let Some((key, next)) = queue.pop_front() {
            let old = &self.nodes[&key];
            if old.effective != next.effective {
                for child in self.children.get(&Some(key.clone())).into_iter().flatten() {
                    visits += 1;
                    let old_child = &self.nodes[child];
                    let inherited = effective(&old_child.local, Some(next.effective));
                    if inherited != old_child.effective {
                        let mut child_node = old_child.clone();
                        child_node.effective = inherited;
                        child_node.version = child_node
                            .version
                            .checked_add(1)
                            .filter(|version| *version <= 9_007_199_254_740_991)
                            .ok_or("SDK_OBJECT_VERSION_EXHAUSTED")?;
                        queue.push_back((child.clone(), child_node));
                    }
                }
            }
            changes.insert(key, next);
        }
        for (key, node) in changes {
            self.save(&key);
            let old_parent = self.nodes[&key].local.parent.clone();
            if old_parent != node.local.parent {
                self.remove_edge(&key, &old_parent);
                self.children
                    .entry(node.local.parent.clone())
                    .or_default()
                    .insert(key.clone());
            }
            self.nodes.insert(key, node);
        }
        self.visits += visits;
        Ok(())
    }
    /// Stable descendant membership; callers must authorize every returned ID.
    /// # Errors
    /// Rejects missing roots.
    pub fn subtree(&self, root: &str) -> GraphResult<Vec<String>> {
        self.subtree_bounded(root, usize::MAX)
    }
    pub(crate) fn subtree_bounded(&self, root: &str, limit: usize) -> GraphResult<Vec<String>> {
        if !self.nodes.contains_key(root) {
            return Err("SDK_OBJECT_MISSING");
        }
        if limit == 0 {
            return Err("SDK_STRUCTURE_LIMIT");
        }
        let mut queue = VecDeque::from([root.to_owned()]);
        let mut found = Vec::new();
        while let Some(id) = queue.pop_front() {
            for child in self.children.get(&Some(id.clone())).into_iter().flatten() {
                if found.len() + queue.len() + 1 >= limit {
                    return Err("SDK_STRUCTURE_LIMIT");
                }
                queue.push_back(child.clone());
            }
            found.push(id);
        }
        found.sort();
        Ok(found)
    }
    /// # Errors
    /// Rejects missing transaction/root. Authority is checked by the caller.
    pub fn remove_subtree(&mut self, root: &str) -> GraphResult<Vec<String>> {
        self.require_transaction()?;
        let ids = self.subtree(root)?;
        for id in &ids {
            self.save(id);
            let node = self.nodes.remove(id).ok_or("SDK_OBJECT_INDEX_INVALID")?;
            self.remove_edge(id, &node.local.parent);
            self.children.remove(&Some(id.clone()));
        }
        Ok(ids)
    }
    /// # Errors
    /// Rejects a missing transaction.
    pub fn commit(&mut self) -> GraphResult<ObjectDelta> {
        if self.callback_outer.is_some() {
            return Err("SDK_OBJECT_CALLBACK_ACTIVE");
        }
        let undo = self.undo.take().ok_or("SDK_OBJECT_TRANSACTION_MISSING")?;
        Ok(undo
            .into_keys()
            .map(|id| {
                let node = self.nodes.get(&id).cloned();
                (id, node)
            })
            .collect())
    }
    /// Restores touched nodes and edges only; unaffected branches are not rebuilt.
    /// # Errors
    /// Rejects a missing transaction.
    pub fn rollback(&mut self) -> GraphResult<()> {
        let undo = self.undo.take().ok_or("SDK_OBJECT_TRANSACTION_MISSING")?;
        self.restore_nodes(undo);
        if let Some(outer) = self.callback_outer.take() {
            self.restore_nodes(outer);
        }
        Ok(())
    }
    fn restore_nodes(&mut self, undo: BTreeMap<String, Option<ObjectRecord>>) {
        for id in undo.keys() {
            if let Some(node) = self.nodes.get(id) {
                let parent = node.local.parent.clone();
                self.remove_edge(id, &parent);
            }
        }
        for (id, node) in undo {
            if let Some(node) = node {
                self.children
                    .entry(node.local.parent.clone())
                    .or_default()
                    .insert(id.clone());
                self.nodes.insert(id, node);
            } else {
                self.nodes.remove(&id);
            }
        }
    }
}

#[cfg(test)]
mod tests;
