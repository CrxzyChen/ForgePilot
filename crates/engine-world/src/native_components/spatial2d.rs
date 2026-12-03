//! Explicit, derived shape bounds. Stage before committing source journals;
//! publish only after validation so failed ticks leave the old index intact.
use super::{
    ComponentKey, ComponentValidator, ResidentComponents, StorageError, error, transform2d,
};
use crate::native_spatial::{Aabb, SpatialEntry, SpatialIndex};
use std::collections::{BTreeMap, BTreeSet};

pub(super) type Plan = BTreeMap<String, Option<SpatialEntry>>;

pub fn revision(base: &str) -> String {
    format!("native-spatial2d/2:{base}")
}

impl<V: ComponentValidator> ResidentComponents<V> {
    /// Opt into shape2d spatial semantics while constructing a world. Call after
    /// installing object metadata, and again when rebuilding from source snapshots.
    /// This is an engine integration entrypoint, not an exposed script API.
    /// # Errors
    /// Rejects missing hierarchy, active/closed/already-enabled worlds or invalid bounds.
    pub fn with_spatial_index2d(self) -> Result<Self, StorageError> {
        self.install_spatial_index2d(false)
    }
    pub(super) fn install_spatial_index2d(mut self, mixed: bool) -> Result<Self, StorageError> {
        if !self.engine_owned.is_empty() || !self.engine_owned_types.is_empty() {
            return Err(error("SDK_LIFECYCLE_INVALID"));
        }
        if self.tick != 0
            || self.undo.is_some()
            || self.scope.is_some()
            || self.closed
            || self.spatial2d.is_some()
            || (self.transforms3d.is_some() && !mixed)
        {
            return Err(error("SDK_LIFECYCLE_INVALID"));
        }
        if self.object_graph.is_none() {
            return Err(error("SDK_OBJECT_STATE_UNAVAILABLE"));
        }
        self.spatial2d = Some(SpatialIndex::default());
        let plan = self.stage_spatial2d(true, None)?;
        self.publish_spatial2d(plan);
        self.object_revision = Some(revision(self.schema_revision()));
        Ok(self)
    }

    /// Borrow the committed index without copying world state. During a source
    /// transaction it is inaccessible, preventing stale read-after-write semantics.
    /// # Errors
    /// Rejects unenabled/closed worlds and active transactions.
    pub fn spatial_index2d(&self) -> Result<&SpatialIndex, StorageError> {
        if self.closed || self.undo.is_some() || self.scope.is_some() {
            return Err(error("SDK_LIFECYCLE_INVALID"));
        }
        self.spatial2d
            .as_ref()
            .ok_or_else(|| error("SDK_SPATIAL_UNAVAILABLE"))
    }

    pub fn has_spatial_index2d(&self) -> bool {
        self.spatial2d.is_some()
    }

    pub(super) fn stage_spatial2d(
        &self,
        initial: bool,
        transforms: Option<&transform2d::Plan>,
    ) -> Result<Option<Plan>, StorageError> {
        if self.spatial2d.is_none() {
            return Ok(None);
        }
        let graph = self
            .object_graph
            .as_ref()
            .ok_or_else(|| error("SDK_OBJECT_STATE_UNAVAILABLE"))?;
        let cache = self
            .transforms2d
            .as_ref()
            .ok_or_else(|| error("SDK_TRANSFORM_CACHE_MISSING"))?;
        let mut dirty: BTreeSet<String> = if initial {
            self.objects.clone()
        } else {
            graph.changed_ids().cloned().collect()
        };
        if let Some(transforms) = transforms {
            dirty.extend(transforms.delta.iter().map(|(id, _)| id.clone()));
        }
        if let Some(undo) = &self.undo {
            for (key, old) in undo {
                if old
                    .as_ref()
                    .is_some_and(|r| r.component_type.as_deref() == Some("render:shape2d"))
                    || self
                        .records
                        .get(key)
                        .is_some_and(|r| r.component_type.as_deref() == Some("render:shape2d"))
                {
                    dirty.insert(key.object.clone());
                }
            }
        }
        let mut plan = BTreeMap::new();
        for id in dirty {
            let Some(object) = graph.get(&id) else {
                plan.insert(id, None);
                continue;
            };
            let matrix = match transforms {
                Some(p) => p.world(&id, cache),
                None => cache.world(&id),
            }
            .ok_or_else(|| error("SDK_TRANSFORM_CACHE_MISSING"))?;
            let lower = ComponentKey {
                object: id.clone(),
                component: String::new(),
            };
            let mut bounds: Option<Aabb> = None;
            for (_, record) in self
                .records
                .range(lower..)
                .take_while(|(k, _)| k.object == id)
                .filter(|(_, r)| r.enabled && r.component_type.as_deref() == Some("render:shape2d"))
            {
                let dimension = |pointer: &str| {
                    record
                        .value
                        .pointer(pointer)
                        .and_then(serde_json::Value::as_f64)
                        .filter(|v| v.is_finite() && *v >= 0.0)
                        .ok_or_else(|| error("SDK_SPATIAL_INVALID"))
                };
                let hx = dimension("/size/x")? / 2.0;
                let hy = dimension("/size/y")? / 2.0;
                // Absolute linear coefficients give exact axis-aligned bounds
                // of an affine rectangle, including reflections and shear.
                let ex = matrix[0].abs() * hx + matrix[2].abs() * hy;
                let ey = matrix[1].abs() * hx + matrix[3].abs() * hy;
                let candidate = Aabb {
                    min: [matrix[4] - ex, matrix[5] - ey, 0.0],
                    max: [matrix[4] + ex, matrix[5] + ey, 0.0],
                };
                if !candidate.valid() {
                    return Err(error("SDK_SPATIAL_INVALID"));
                }
                bounds = Some(match bounds {
                    None => candidate,
                    Some(b) => Aabb {
                        min: std::array::from_fn(|a| b.min[a].min(candidate.min[a])),
                        max: std::array::from_fn(|a| b.max[a].max(candidate.max[a])),
                    },
                });
            }
            plan.insert(
                id,
                bounds.map(|bounds| SpatialEntry {
                    bounds,
                    layers: 1,
                    enabled: object.effective.enabled,
                    visible: object.effective.visible,
                }),
            );
        }
        Ok(Some(plan))
    }

    pub(super) fn publish_spatial2d(&mut self, plan: Option<Plan>) {
        let Some(plan) = plan else {
            return;
        };
        let index = self.spatial2d.as_mut().expect("staged spatial index");
        // Remove first: replacing objects at capacity must not need spare slots.
        for (id, entry) in &plan {
            if entry.is_none() {
                index.remove(id);
            }
        }
        for (id, entry) in plan {
            if let Some(entry) = entry {
                // IDs/membership are validated by ObjectGraph (same capacity),
                // and every bound was checked before source journals committed.
                index.upsert(&id, entry).expect("validated spatial plan");
            }
        }
    }
}

#[cfg(test)]
mod tests;
