use super::{
    BTreeMap, ComponentData, ComponentKey, ComponentValidator, MAX_COMPONENTS, MAX_WORLD_BYTES,
    Record, ResidentComponents, StorageError, SystemScope, Value, error, semantic_id, value_charge,
};

#[cfg(test)]
#[path = "structure_budget_tests.rs"]
mod structure_budget_tests;

#[derive(Debug)]
pub enum StructuralChange {
    SpawnTyped {
        object: String,
        components: Vec<(String, ComponentData)>,
    },
    AddTyped {
        key: ComponentKey,
        data: ComponentData,
    },
    Spawn {
        object: String,
        components: Vec<(String, Value)>,
    },
    Destroy {
        object: String,
    },
    Add {
        key: ComponentKey,
        value: Value,
    },
    Remove {
        key: ComponentKey,
    },
}
#[derive(Debug, Default)]
pub(super) struct Queue {
    pub(super) origins: BTreeMap<String, super::lifetimes::PrefabOrigin>,
    pub(super) objects: BTreeMap<String, bool>,
    pub(super) components: BTreeMap<ComponentKey, Option<Record>>,
    ownership: BTreeMap<ComponentKey, bool>,
    budget: Budget,
    pub(super) operations: usize,
    pub(super) scenes: BTreeMap<String, Option<crate::scene::SceneInstance>>,
}

#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
struct Budget {
    added_objects: usize,
    removed_objects: usize,
    added_components: usize,
    removed_components: usize,
    added_bytes: usize,
    removed_bytes: usize,
}
impl Budget {
    fn merge(&mut self, other: Self) {
        self.added_objects += other.added_objects;
        self.removed_objects += other.removed_objects;
        self.added_components += other.added_components;
        self.removed_components += other.removed_components;
        self.added_bytes += other.added_bytes;
        self.removed_bytes += other.removed_bytes;
    }
}
impl Queue {
    // Only the new plan is visited. Prior reservations are updated when writes
    // change a still-visible record queued for deletion, then discarded with scope.
    fn measure(&self, records: &BTreeMap<ComponentKey, Record>) -> Budget {
        let mut budget = Budget::default();
        for exists in self.objects.values() {
            #[cfg(test)]
            structure_budget_tests::note_budget();
            if *exists {
                budget.added_objects += 1;
            } else {
                budget.removed_objects += 1;
            }
        }
        for (key, value) in &self.components {
            #[cfg(test)]
            structure_budget_tests::note_budget();
            if let Some(record) = value {
                budget.added_components += 1;
                budget.added_bytes += record.bytes;
            } else if let Some(record) = records.get(key) {
                budget.removed_components += 1;
                budget.removed_bytes += record.bytes;
            }
        }
        budget
    }

    pub(super) fn note_value_write(&mut self, key: &ComponentKey, old: usize, new: usize) {
        if self.budget.removed_components != 0
            && self.components.get(key).is_some_and(Option::is_none)
        {
            self.budget.removed_bytes = self.budget.removed_bytes - old + new;
        }
    }

    fn has_components(&self, object: &str) -> bool {
        let lower = ComponentKey {
            object: object.into(),
            component: String::new(),
        };
        // All keys of this exact object precede the exclusive object+NUL bound.
        // Semantic IDs cannot contain NUL; unrelated objects are never visited.
        let upper = ComponentKey {
            object: format!("{object}\0"),
            component: String::new(),
        };
        #[cfg(test)]
        structure_budget_tests::note_conflict_lookup();
        self.components.range(lower..upper).next().is_some_and(|_| {
            #[cfg(test)]
            structure_budget_tests::note_conflict();
            true
        })
    }
}
pub(super) fn owns(namespace: Option<&str>, object: &str) -> bool {
    namespace.is_some_and(|ns| {
        object
            .split_once(':')
            .is_some_and(|(prefix, _)| prefix == ns)
    })
}
impl<V: ComponentValidator> ResidentComponents<V> {
    pub fn engine_structure_subtree(&self, object: &str) -> Result<Vec<String>, StorageError> {
        let scope = self
            .scope
            .as_ref()
            .ok_or_else(|| error("SDK_LIFECYCLE_INVALID"))?;
        let ids = if let Some(graph) = &self.object_graph {
            graph.subtree_bounded(object, 256).map_err(error)?
        } else if self.objects.contains(object) {
            vec![object.to_owned()]
        } else {
            return Err(error("SDK_OBJECT_MISSING"));
        };
        if ids.iter().any(|id| !owns(scope.namespace.as_deref(), id)) {
            return Err(error("SDK_STRUCTURE_DENIED"));
        }
        Ok(ids)
    }
    /// Queues a validated atomic batch; visible changes occur at callback exit.
    /// # Errors
    /// Rejects unauthorized, conflicting, invalid or over-budget changes.
    pub fn queue_structure(&mut self, changes: Vec<StructuralChange>) -> Result<(), StorageError> {
        self.queue_structure_with_states(changes, Vec::new())
    }

    pub fn queue_structure_with_states(
        &mut self,
        changes: Vec<StructuralChange>,
        states: Vec<(String, crate::native_object_graph::ObjectState)>,
    ) -> Result<(), StorageError> {
        self.queue_structure_plan(changes, states, None, None)
    }

    /// Trusted engine admission only. Namespace, schemas, budgets and callback
    /// visibility still apply. New ownership names newly spawned records; reserved
    /// types must be protected. Never exposed as a generic guest API.
    pub fn queue_engine_structure(
        &mut self,
        changes: Vec<StructuralChange>,
        states: Vec<(String, crate::native_object_graph::ObjectState)>,
        owned: std::collections::BTreeSet<ComponentKey>,
    ) -> Result<(), StorageError> {
        if changes.iter().any(|c| {
            !matches!(
                c,
                StructuralChange::SpawnTyped { .. } | StructuralChange::Destroy { .. }
            )
        }) {
            return Err(error("SDK_ENGINE_OWNERSHIP_INVALID"));
        }
        self.queue_structure_plan(changes, states, Some(owned), None)
    }

    pub(super) fn queue_scene_removal(&mut self, changes: Vec<StructuralChange>, instance: &str) -> Result<(), StorageError> {
        self.queue_structure_plan(changes, Vec::new(), None, Some(instance))
    }
    fn queue_structure_plan(
        &mut self,
        changes: Vec<StructuralChange>,
        states: Vec<(String, crate::native_object_graph::ObjectState)>,
        owned: Option<std::collections::BTreeSet<ComponentKey>>,
        removing_scene: Option<&str>,
    ) -> Result<(), StorageError> {
        if self.scope.is_none() {
            return Err(error("SDK_LIFECYCLE_INVALID"));
        }
        let changes = if let Some(graph) = &self.object_graph {
            let mut expanded = Vec::new();
            for change in changes {
                if let StructuralChange::Destroy { object } = &change {
                    for object in graph.subtree_bounded(object, 256).map_err(super::error)? {
                        expanded.push(StructuralChange::Destroy { object });
                        if expanded.len() > 256 {
                            return Err(error("SDK_STRUCTURE_LIMIT"));
                        }
                    }
                } else {
                    expanded.push(change);
                }
            }
            expanded
        } else {
            changes
        };
        let scope = self
            .scope
            .as_ref()
            .ok_or_else(|| error("SDK_LIFECYCLE_INVALID"))?;
        if changes.len() + scope.pending.operations > 256 {
            return Err(error("SDK_STRUCTURE_LIMIT"));
        }
        let mut plan = Queue {
            operations: changes.len(),
            ..Queue::default()
        };
        for (index, change) in changes.into_iter().enumerate() {
            if let StructuralChange::Destroy { object } = &change {
                if self.scene.as_ref().and_then(|s|s.owners.get(object)).is_some_and(|owner|Some(owner.as_str())!=removing_scene) {
                    return Err(error("SDK_SCENE_MEMBER_OWNED"));
                }
            }
            let result = self.plan_structure_change(scope, &mut plan, change, owned.is_some());
            if let Err(mut e) = result {
                e.operation = Some(index);
                return Err(e);
            }
        }
        if let Some(owned) = owned {
            if owned
                .iter()
                .any(|key| !plan.components.get(key).is_some_and(Option::is_some))
            {
                return Err(error("SDK_ENGINE_OWNERSHIP_INVALID"));
            }
            for (key, record) in &plan.components {
                if let Some(record) = record {
                    if record
                        .component_type
                        .as_ref()
                        .is_some_and(|kind| self.engine_owned_types.contains(kind))
                        && !owned.contains(key)
                    {
                        return Err(error("SDK_ENGINE_OWNERSHIP_INVALID"));
                    }
                    if owned.contains(key) {
                        plan.ownership.insert(key.clone(), true);
                    }
                } else if self.engine_owned.contains(key) {
                    plan.ownership.insert(key.clone(), false);
                }
            }
        }
        plan.budget = plan.measure(&self.records);
        self.structure_budget([&scope.pending, &plan])?;
        let state_ids: std::collections::BTreeSet<_> = states.iter().map(|(id, _)| id).collect();
        if state_ids.len() != states.len()
            || state_ids
                .iter()
                .any(|id| plan.objects.get(*id) != Some(&true))
            || (!states.is_empty() && self.object_graph.is_none())
        {
            return Err(error("SDK_OBJECT_MEMBERSHIP_CONFLICT"));
        }
        if let Some(graph) = &mut self.object_graph {
            use crate::native_object_graph::{ObjectChange, ObjectState};
            let mut graph_changes = Vec::new();
            for (id, exists) in &plan.objects {
                if *exists {
                    if state_ids.contains(id) {
                        continue;
                    }
                    graph_changes.push(ObjectChange::Insert {
                        id: id.clone(),
                        state: ObjectState {
                            name: "Object".into(),
                            parent: None,
                            enabled: true,
                            visible: true,
                            order: 0,
                        },
                    });
                } else if graph
                    .get(id)
                    .and_then(|r| r.local.parent.as_ref())
                    .is_none_or(|parent| plan.objects.get(parent) != Some(&false))
                {
                    graph_changes.push(ObjectChange::RemoveSubtree { id: id.clone() });
                }
            }
            graph_changes.extend(
                states
                    .into_iter()
                    .map(|(id, state)| ObjectChange::Insert { id, state }),
            );
            graph.apply_batch(graph_changes).map_err(error)?;
        }
        let pending = &mut self
            .scope
            .as_mut()
            .ok_or_else(|| error("SDK_LIFECYCLE_INVALID"))?
            .pending;
        pending.objects.extend(plan.objects);
        pending.components.extend(plan.components);
        pending.ownership.extend(plan.ownership);
        pending.budget.merge(plan.budget);
        pending.operations += plan.operations;
        Ok(())
    }

    fn normalize_structure(change: StructuralChange) -> StructuralChange {
        match change {
            StructuralChange::Spawn { object, components } => StructuralChange::SpawnTyped {
                object,
                components: components
                    .into_iter()
                    .map(|(id, value)| {
                        (
                            id,
                            ComponentData {
                                enabled: true,
                                component_type: None,
                                value,
                            },
                        )
                    })
                    .collect(),
            },
            StructuralChange::Add { key, value } => StructuralChange::AddTyped {
                key,
                data: ComponentData {
                    enabled: true,
                    component_type: None,
                    value,
                },
            },
            other => other,
        }
    }

    fn plan_structure_change(
        &self,
        scope: &SystemScope,
        plan: &mut Queue,
        change: StructuralChange,
        engine: bool,
    ) -> Result<(), StorageError> {
        let change = Self::normalize_structure(change);
        let protected = match &change {
            StructuralChange::Destroy { object } | StructuralChange::SpawnTyped { object, .. } => {
                self.object_has_engine_owned(object)
            }
            StructuralChange::AddTyped { key, .. } | StructuralChange::Remove { key } => {
                self.engine_owned.contains(key)
            }
            _ => false,
        };
        if protected && !engine {
            return Err(error("SDK_ENGINE_WRITE_DENIED"));
        }
        let object = match &change {
            StructuralChange::Spawn { object, .. }
            | StructuralChange::SpawnTyped { object, .. }
            | StructuralChange::Destroy { object } => object,
            StructuralChange::Add { key, .. }
            | StructuralChange::AddTyped { key, .. }
            | StructuralChange::Remove { key } => &key.object,
        };
        if !semantic_id(object) {
            return Err(error("SDK_ID_INVALID"));
        }
        if !owns(scope.namespace.as_deref(), object) {
            return Err(error("SDK_STRUCTURE_DENIED"));
        }
        let exists = plan
            .objects
            .get(object)
            .or_else(|| scope.pending.objects.get(object))
            .copied()
            .unwrap_or_else(|| self.objects.contains(object));
        match change {
            StructuralChange::SpawnTyped { object, components } => {
                if exists
                    || self.lifetimes.as_ref().is_some_and(|store| store.reserved.contains(&object))
                    || plan.objects.contains_key(&object)
                    || scope.pending.objects.contains_key(&object)
                {
                    return Err(error("SDK_STRUCTURE_CONFLICT"));
                }
                if components.len() > 256 {
                    return Err(error("SDK_STRUCTURE_LIMIT"));
                }
                for (component, value) in components {
                    let key = ComponentKey {
                        object: object.clone(),
                        component,
                    };
                    let record = self.structural_record(&key, value, engine)?;
                    if plan.components.insert(key, Some(record)).is_some() {
                        return Err(error("SDK_STRUCTURE_CONFLICT"));
                    }
                }
                plan.objects.insert(object, true);
            }
            StructuralChange::Destroy { object } => {
                if !exists
                    || plan.objects.contains_key(&object)
                    || scope.pending.objects.contains_key(&object)
                    || plan.has_components(&object)
                    || scope.pending.has_components(&object)
                {
                    return Err(error("SDK_STRUCTURE_CONFLICT"));
                }
                let lower = ComponentKey {
                    object: object.clone(),
                    component: String::new(),
                };
                for (key, _) in self
                    .records
                    .range(lower..)
                    .take_while(|(key, _)| key.object == object)
                {
                    plan.components.insert(key.clone(), None);
                }
                plan.objects.insert(object, false);
            }
            StructuralChange::AddTyped { key, data } => {
                if !exists
                    || self.records.contains_key(&key)
                    || plan.components.contains_key(&key)
                    || scope.pending.components.contains_key(&key)
                {
                    return Err(error("SDK_STRUCTURE_CONFLICT"));
                }
                let record = self.structural_record(&key, data, engine)?;
                plan.components.insert(key, Some(record));
            }
            StructuralChange::Remove { key } => {
                if !exists
                    || !self.records.contains_key(&key)
                    || plan.components.contains_key(&key)
                    || scope.pending.components.contains_key(&key)
                {
                    return Err(error("SDK_STRUCTURE_CONFLICT"));
                }
                plan.components.insert(key, None);
            }
            StructuralChange::Spawn { .. } | StructuralChange::Add { .. } => {
                unreachable!("normalized above")
            }
        }
        Ok(())
    }

    pub(super) fn structural_record(
        &self,
        key: &ComponentKey,
        data: ComponentData,
        engine: bool,
    ) -> Result<Record, StorageError> {
        let ComponentData {
            enabled,
            component_type,
            value,
        } = data;
        if !engine
            && component_type
                .as_ref()
                .is_some_and(|kind| self.engine_owned_types.contains(kind))
        {
            return Err(error("SDK_ENGINE_WRITE_DENIED"));
        }
        if !semantic_id(&key.component) {
            return Err(error("SDK_ID_INVALID"));
        }
        let bytes = value_charge(&value)?;
        self.validator
            .validate_typed(key, component_type.as_deref(), &value)
            .map_err(|detail| StorageError {
                key: Some(key.clone()),
                detail,
                ..error("SDK_SCHEMA_INVALID")
            })?;
        Ok(Record {
            enabled,
            component_type,
            value,
            version: 0,
            bytes,
        })
    }

    fn structure_budget<'a>(
        &self,
        queues: impl IntoIterator<Item = &'a Queue>,
    ) -> Result<(), StorageError> {
        let mut objects = self.objects.len();
        let mut components = self.records.len();
        let mut bytes = self.bytes;
        for queue in queues {
            let b = queue.budget;
            objects = objects + b.added_objects - b.removed_objects;
            components = components + b.added_components - b.removed_components;
            bytes = bytes + b.added_bytes - b.removed_bytes;
        }
        if objects > MAX_COMPONENTS || components > MAX_COMPONENTS || bytes > MAX_WORLD_BYTES {
            Err(error("SDK_WORLD_LIMIT"))
        } else {
            Ok(())
        }
    }

    pub(super) fn check_residency_budget(&self, queue: &mut Queue) -> Result<(), StorageError> {
        queue.budget = queue.measure(&self.records);
        self.structure_budget([&*queue])
    }

    pub(super) fn commit_structure(&mut self) -> Result<(), StorageError> {
        let scope = self
            .scope
            .as_ref()
            .ok_or_else(|| error("SDK_LIFECYCLE_INVALID"))?;
        self.structure_budget([&scope.pending])?;
        let pending = std::mem::take(
            &mut self
                .scope
                .as_mut()
                .ok_or_else(|| error("SDK_LIFECYCLE_INVALID"))?
                .pending,
        );
        self.publish_structure(pending)
    }

    pub(super) fn publish_structure(&mut self, pending: Queue) -> Result<(), StorageError> {
        let undo = self
            .undo
            .as_mut()
            .ok_or_else(|| error("SDK_LIFECYCLE_INVALID"))?;
        for (key, value) in pending.components {
            let old = self.records.remove(&key);
            let old_kind = old.as_ref().and_then(|r| r.component_type.as_deref());
            let new_kind = value.as_ref().and_then(|r| r.component_type.as_deref());
            if old_kind != new_kind {
                self.type_index.remove(&key, old_kind);
                self.type_index.insert(&key, new_kind);
            }
            if let Some(record) = &old {
                self.bytes -= record.bytes;
            }
            undo.entry(key.clone()).or_insert(old);
            if let Some(record) = value {
                self.bytes += record.bytes;
                self.records.insert(key, record);
            }
        }
        for (object, exists) in pending.objects {
            self.object_undo
                .entry(object.clone())
                .or_insert_with(|| self.objects.contains(&object));
            if exists {
                self.objects.insert(object);
            } else {
                self.objects.remove(&object);
            }
        }
        if let Some(scenes) = &mut self.scene {
            for (id, value) in pending.scenes { scenes.apply(id, value); }
        }
        for (key, owned) in pending.ownership {
            self.engine_owned_undo
                .entry(key.clone())
                .or_insert_with(|| self.engine_owned.contains(&key));
            if owned {
                self.engine_owned.insert(key);
            } else {
                self.engine_owned.remove(&key);
            }
        }
        Ok(())
    }
}
