//! Derived affine transforms. Stage from the transaction's touched IDs, then
//! publish only after every matrix has validated; never journal/copy the world.
use super::{ComponentKey, ComponentValidator, ResidentComponents, StorageError, error};
use std::collections::{BTreeMap, BTreeSet};

pub use ai_game_core::Affine2D;
pub type Transform2DDelta = Vec<(String, Option<Affine2D>)>;
const IDENTITY: Affine2D = [1., 0., 0., 1., 0., 0.];
pub(super) type Cache = super::transform_cache::Cache<6>;
pub(super) type Plan = super::transform_cache::Plan<6>;
fn compose(p: Affine2D, l: Affine2D) -> Result<Affine2D, StorageError> {
    let result = [
        p[0] * l[0] + p[2] * l[1],
        p[1] * l[0] + p[3] * l[1],
        p[0] * l[2] + p[2] * l[3],
        p[1] * l[2] + p[3] * l[3],
        p[0] * l[4] + p[2] * l[5] + p[4],
        p[1] * l[4] + p[3] * l[5] + p[5],
    ];
    if result.iter().any(|v| !v.is_finite()) {
        return Err(error("SDK_TRANSFORM_NONFINITE"));
    }
    Ok(result)
}
impl<V: ComponentValidator> ResidentComponents<V> {
    fn local_transform2d(&self, object: &str) -> Result<Affine2D, StorageError> {
        let lower = ComponentKey {
            object: object.into(),
            component: String::new(),
        };
        let mut transforms = self
            .records
            .range(lower..)
            .take_while(|(k, _)| k.object == object)
            .filter(|(_, r)| r.component_type.as_deref() == Some("core:transform2d"));
        let Some((_, record)) = transforms.next() else {
            return Ok(IDENTITY);
        };
        if transforms.next().is_some() {
            return Err(error("SDK_TRANSFORM_DUPLICATE"));
        }
        if !record.enabled {
            return Ok(IDENTITY);
        }
        let number = |pointer: &str| {
            record
                .value
                .pointer(pointer)
                .and_then(serde_json::Value::as_f64)
                .filter(|v| v.is_finite())
                .ok_or_else(|| error("SDK_TRANSFORM_INVALID"))
        };
        let (sin, cos) = number("/rotation")?.to_radians().sin_cos();
        let sx = number("/scale/x")?;
        let sy = number("/scale/y")?;
        Ok([
            cos * sx,
            sin * sx,
            -sin * sy,
            cos * sy,
            number("/position/x")?,
            number("/position/y")?,
        ])
    }
    pub(super) fn dirty_transform_ids(
        &self,
        initial: bool,
        graph: &crate::native_object_graph::ObjectGraph,
        kind: &str,
    ) -> BTreeSet<String> {
        let mut dirty: BTreeSet<String> = if initial {
            self.objects.clone()
        } else {
            graph.changed_ids().cloned().collect()
        };
        if let Some(undo) = &self.undo {
            for (key, old) in undo {
                if old
                    .as_ref()
                    .is_some_and(|r| r.component_type.as_deref() == Some(kind))
                    || self
                        .records
                        .get(key)
                        .is_some_and(|r| r.component_type.as_deref() == Some(kind))
                {
                    dirty.insert(key.object.clone());
                }
            }
        }
        dirty
    }
    #[allow(clippy::float_cmp)] // Exact identity controls invalidation; tolerance could hide legitimate small edits.
    pub(super) fn stage_transforms2d(&self, initial: bool) -> Result<Option<Plan>, StorageError> {
        let Some(graph) = &self.object_graph else {
            return Ok(None);
        };
        let cache = self
            .transforms2d
            .as_ref()
            .ok_or_else(|| error("SDK_TRANSFORM_CACHE_MISSING"))?;
        let dirty = self.dirty_transform_ids(initial, graph, "core:transform2d");
        cache
            .stage(
                graph,
                dirty,
                |id| self.local_transform2d(id),
                IDENTITY,
                compose,
            )
            .map(Some)
    }
    pub(super) fn publish_transforms2d(
        &mut self,
        plan: Option<Plan>,
    ) -> (Option<Transform2DDelta>, Option<usize>) {
        let Some(plan) = plan else {
            return (None, None);
        };
        let cache = self.transforms2d.as_mut().expect("staged transform model");
        let (delta, computations) = cache.publish(plan);
        (Some(delta), Some(computations))
    }
    /// Explicit full observation for initialization/recovery. Ordinary Ticks use deltas.
    pub fn transforms2d_snapshot(&self) -> Option<BTreeMap<String, Affine2D>> {
        self.transforms2d.as_ref().map(Cache::snapshot)
    }
}
#[cfg(test)]
mod tests;
