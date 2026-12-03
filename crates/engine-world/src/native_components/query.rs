//! Derived type membership, maintained at structural safe points and Tick rollback.
use super::{
    ComponentKey, ComponentValidator, Record, ResidentComponents, StorageError, error, semantic_id,
};
use serde::Serialize;
use std::{
    cell::Cell,
    collections::{BTreeMap, BTreeSet},
    ops::Bound::{Excluded, Unbounded},
};

#[derive(Debug, Default)]
pub(super) struct TypeIndex {
    members: BTreeMap<String, BTreeSet<ComponentKey>>,
    updates: usize,
    candidates: Cell<usize>,
}
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct QueryWork {
    pub index_updates: usize,
    pub candidates_visited: usize,
}
#[derive(Debug, PartialEq, Eq, Serialize)]
pub struct ComponentPage {
    pub keys: Vec<ComponentKey>,
    pub next: Option<ComponentKey>,
}
impl TypeIndex {
    pub(super) fn from_records(records: &BTreeMap<ComponentKey, Record>) -> Self {
        let mut result = Self::default();
        for (key, record) in records {
            result.insert(key, record.component_type.as_deref());
        }
        result
    }
    pub(super) fn insert(&mut self, key: &ComponentKey, kind: Option<&str>) {
        if let Some(kind) = kind
            && self
                .members
                .entry(kind.into())
                .or_default()
                .insert(key.clone())
        {
            self.updates = self.updates.saturating_add(1);
        }
    }
    pub(super) fn remove(&mut self, key: &ComponentKey, kind: Option<&str>) {
        if let Some(kind) = kind
            && let Some(members) = self.members.get_mut(kind)
        {
            if members.remove(key) {
                self.updates = self.updates.saturating_add(1);
            }
            if members.is_empty() {
                self.members.remove(kind);
            }
        }
    }
    fn page(&self, kind: &str, after: Option<&ComponentKey>, limit: usize) -> ComponentPage {
        let mut keys = self.members.get(kind).map_or_else(Vec::new, |members| {
            members
                .range((after.map_or(Unbounded, Excluded), Unbounded))
                .take(limit + 1)
                .cloned()
                .collect::<Vec<_>>()
        });
        self.candidates
            .set(self.candidates.get().saturating_add(keys.len()));
        let next = if keys.len() > limit {
            keys.pop();
            keys.last().cloned()
        } else {
            None
        };
        ComponentPage { keys, next }
    }
}
impl<V: ComponentValidator> ResidentComponents<V> {
    /// O(log types + log matching records + page size), without scanning other types.
    /// # Errors
    /// Rejects stale callback scope, invalid semantic IDs or page sizes outside 1..=256.
    pub fn query_components(
        &self,
        kind: &str,
        after: Option<&ComponentKey>,
        limit: usize,
    ) -> Result<ComponentPage, StorageError> {
        self.scope_token()?;
        if !semantic_id(kind)
            || after.is_some_and(|k| !semantic_id(&k.object) || !semantic_id(&k.component))
        {
            return Err(error("SDK_ID_INVALID"));
        }
        if !(1..=256).contains(&limit) {
            return Err(error("SDK_QUERY_LIMIT"));
        }
        Ok(self.type_index.page(kind, after, limit))
    }
    /// Explicit instrumentation; counters are derived, not checkpoint authority.
    pub fn query_work(&self) -> QueryWork {
        QueryWork {
            index_updates: self.type_index.updates,
            candidates_visited: self.type_index.candidates.get(),
        }
    }
}

// The finite integer/range checks prove this cast exact on every supported target.
#[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
pub fn page_limit(value: f64) -> Option<usize> {
    if value.is_finite() && value.fract() == 0. && (1.0..=256.0).contains(&value) {
        Some(value as usize)
    } else {
        None
    }
}

#[cfg(test)]
mod tests;
