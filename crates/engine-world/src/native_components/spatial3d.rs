//! Local query volumes, distinct from physics bodies and render resources.
use super::{
    ComponentKey, ComponentValidator, ResidentComponents, StorageError, error, transform3d,
};
use crate::native_spatial::{Aabb, SpatialEntry, SpatialIndex};
use std::collections::{BTreeMap, BTreeSet};
pub(super) type Plan = BTreeMap<String, Option<SpatialEntry>>;
pub fn revision(base: &str) -> String {
    format!("native-spatial3d/1:{base}")
}
impl<V: ComponentValidator> ResidentComponents<V> {
    /// Install explicit 3D query-volume semantics after the 3D transform model.
    /// # Errors
    /// Rejects incompatible models, active transactions, invalid or duplicate bounds.
    pub fn with_spatial_index3d(mut self) -> Result<Self, StorageError> {
        if !self.engine_owned.is_empty() || !self.engine_owned_types.is_empty() {
            return Err(error("SDK_LIFECYCLE_INVALID"));
        }
        if self.tick != 0
            || self.undo.is_some()
            || self.scope.is_some()
            || self.closed
            || self.spatial2d.is_some()
            || self.spatial3d.is_some()
        {
            return Err(error("SDK_LIFECYCLE_INVALID"));
        }
        if self.transforms3d.is_none() {
            return Err(error("SDK_TRANSFORM_CACHE_MISSING"));
        }
        self.spatial3d = Some(SpatialIndex::default());
        let plan = self.stage_spatial3d(true, None)?;
        self.publish_spatial3d(plan);
        self.object_revision = Some(revision(self.schema_revision()));
        Ok(self)
    }
    /// Committed host-only index access; callbacks use the checked snapshot binding.
    /// # Errors
    /// Rejects active transactions, closed worlds or absent index.
    pub fn spatial_index(&self) -> Result<&SpatialIndex, StorageError> {
        if self.closed || self.undo.is_some() || self.scope.is_some() {
            return Err(error("SDK_LIFECYCLE_INVALID"));
        }
        if self.spatial2d.is_some() && self.spatial3d.is_some() {
            return Err(error("SDK_SPATIAL_SPACE_REQUIRED"));
        }
        self.spatial2d
            .as_ref()
            .or(self.spatial3d.as_ref())
            .ok_or_else(|| error("SDK_SPATIAL_UNAVAILABLE"))
    }
    pub fn has_spatial_index3d(&self) -> bool {
        self.spatial3d.is_some()
    }
    pub(super) fn stage_spatial3d(
        &self,
        initial: bool,
        transforms: Option<&transform3d::Plan>,
    ) -> Result<Option<Plan>, StorageError> {
        if self.spatial3d.is_none() {
            return Ok(None);
        }
        let graph = self
            .object_graph
            .as_ref()
            .ok_or_else(|| error("SDK_OBJECT_STATE_UNAVAILABLE"))?;
        let cache = self
            .transforms3d
            .as_ref()
            .ok_or_else(|| error("SDK_TRANSFORM_CACHE_MISSING"))?;
        let mut dirty: BTreeSet<String> = if initial {
            self.objects.clone()
        } else {
            graph.changed_ids().cloned().collect()
        };
        if let Some(plan) = transforms {
            dirty.extend(plan.delta.iter().map(|(id, _)| id.clone()));
        }
        if let Some(undo) = &self.undo {
            for (key, old) in undo {
                if old
                    .as_ref()
                    .is_some_and(|r| r.component_type.as_deref() == Some("spatial:bounds3d"))
                    || self
                        .records
                        .get(key)
                        .is_some_and(|r| r.component_type.as_deref() == Some("spatial:bounds3d"))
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
            let lower = ComponentKey {
                object: id.clone(),
                component: String::new(),
            };
            let mut records = self
                .records
                .range(lower..)
                .take_while(|(k, _)| k.object == id)
                .filter(|(_, r)| r.component_type.as_deref() == Some("spatial:bounds3d"));
            let Some((_, record)) = records.next() else {
                plan.insert(id, None);
                continue;
            };
            if records.next().is_some() {
                return Err(error("SDK_SPATIAL_DUPLICATE"));
            }
            let read = |field: &str, axis: &str| {
                record
                    .value
                    .get(field)
                    .and_then(|v| v.get(axis))
                    .and_then(serde_json::Value::as_f64)
                    .ok_or_else(|| error("SDK_SPATIAL_INVALID"))
            };
            let local = Aabb {
                min: [read("min", "x")?, read("min", "y")?, read("min", "z")?],
                max: [read("max", "x")?, read("max", "y")?, read("max", "z")?],
            };
            let layers = record
                .value
                .get("layers")
                .and_then(serde_json::Value::as_f64)
                .filter(|n| {
                    n.is_finite() && n.fract() == 0. && (0.0..=f64::from(u32::MAX)).contains(n)
                })
                .ok_or_else(|| error("SDK_SPATIAL_INVALID"))?;
            if !local.valid() {
                return Err(error("SDK_SPATIAL_INVALID"));
            }
            if !record.enabled {
                plan.insert(id, None);
                continue;
            }
            let matrix = match transforms {
                Some(p) => p.world(&id, cache),
                None => cache.world(&id),
            }
            .ok_or_else(|| error("SDK_TRANSFORM_CACHE_MISSING"))?;
            let center: [f64; 3] = std::array::from_fn(|a| (local.min[a] + local.max[a]) * 0.5);
            let extent: [f64; 3] = std::array::from_fn(|a| (local.max[a] - local.min[a]) * 0.5);
            let position: [f64; 3] = std::array::from_fn(|a| {
                matrix[a] * center[0]
                    + matrix[3 + a] * center[1]
                    + matrix[6 + a] * center[2]
                    + matrix[9 + a]
            });
            let radius: [f64; 3] = std::array::from_fn(|a| {
                matrix[a].abs() * extent[0]
                    + matrix[3 + a].abs() * extent[1]
                    + matrix[6 + a].abs() * extent[2]
            });
            let bounds = Aabb {
                min: std::array::from_fn(|a| position[a] - radius[a]),
                max: std::array::from_fn(|a| position[a] + radius[a]),
            };
            if !bounds.valid() {
                return Err(error("SDK_SPATIAL_INVALID"));
            }
            // Finite integer u32 range validated above, no truncation/coercion.
            #[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
            let layers = layers as u32;
            plan.insert(
                id,
                Some(SpatialEntry {
                    bounds,
                    layers,
                    enabled: object.effective.enabled,
                    visible: object.effective.visible,
                }),
            );
        }
        Ok(Some(plan))
    }
    pub(super) fn publish_spatial3d(&mut self, plan: Option<Plan>) {
        let Some(plan) = plan else {
            return;
        };
        let index = self.spatial3d.as_mut().expect("staged 3D index");
        for (id, entry) in &plan {
            if entry.is_none() {
                index.remove(id);
            }
        }
        for (id, entry) in plan {
            if let Some(entry) = entry {
                index.upsert(&id, entry).expect("validated spatial plan");
            }
        }
    }
}
#[cfg(test)]
mod tests;
