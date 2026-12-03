//! Full affine 3D transforms; never decompose inherited shear back to TRS.
use super::{ComponentKey, ComponentValidator, ResidentComponents, StorageError, error};
/// Column-major 3x4 affine matrix: three linear columns followed by translation.
pub use ai_game_core::Affine3D;
use std::collections::BTreeMap;
pub type Transform3DDelta = Vec<(String, Option<Affine3D>)>;
pub(super) type Cache = super::transform_cache::Cache<12>;
pub(super) type Plan = super::transform_cache::Plan<12>;
const IDENTITY: Affine3D = [1., 0., 0., 0., 1., 0., 0., 0., 1., 0., 0., 0.];
pub fn revision(base: &str) -> String {
    format!("native-transform3d/1:{base}")
}
fn compose(parent: Affine3D, local: Affine3D) -> Result<Affine3D, StorageError> {
    let result = std::array::from_fn(|i| {
        let row = i % 3;
        let column = i / 3;
        parent[row] * local[column * 3]
            + parent[3 + row] * local[column * 3 + 1]
            + parent[6 + row] * local[column * 3 + 2]
            + if column == 3 { parent[9 + row] } else { 0. }
    });
    if result.iter().any(|v| !v.is_finite()) {
        return Err(error("SDK_TRANSFORM_NONFINITE"));
    }
    Ok(result)
}
impl<V: ComponentValidator> ResidentComponents<V> {
    /// Explicit 3D transform model, installed after object metadata on fresh construction.
    /// # Errors
    /// Rejects active/closed worlds, duplicate installation and incompatible spatial mode.
    pub fn with_transforms3d(mut self) -> Result<Self, StorageError> {
        if !self.engine_owned.is_empty() || !self.engine_owned_types.is_empty() {
            return Err(error("SDK_LIFECYCLE_INVALID"));
        }
        if self.tick != 0
            || self.undo.is_some()
            || self.scope.is_some()
            || self.closed
            || self.transforms3d.is_some()
            || self.spatial2d.is_some()
        {
            return Err(error("SDK_LIFECYCLE_INVALID"));
        }
        if self.object_graph.is_none() {
            return Err(error("SDK_OBJECT_STATE_UNAVAILABLE"));
        }
        self.transforms3d = Some(Cache::default());
        let plan = self.stage_transforms3d(true)?;
        self.publish_transforms3d(plan);
        self.object_revision = Some(revision(self.schema_revision()));
        Ok(self)
    }
    pub fn has_transforms3d(&self) -> bool {
        self.transforms3d.is_some()
    }
    fn local_transform3d(&self, id: &str) -> Result<Affine3D, StorageError> {
        let lower = ComponentKey {
            object: id.into(),
            component: String::new(),
        };
        let mut records = self
            .records
            .range(lower..)
            .take_while(|(k, _)| k.object == id)
            .filter(|(_, r)| r.component_type.as_deref() == Some("core:transform3d"));
        let Some((_, record)) = records.next() else {
            return Ok(IDENTITY);
        };
        if records.next().is_some() {
            return Err(error("SDK_TRANSFORM_DUPLICATE"));
        }
        if !record.enabled {
            return Ok(IDENTITY);
        }
        let number = |path: &str| {
            record
                .value
                .pointer(path)
                .and_then(serde_json::Value::as_f64)
                .filter(|n| n.is_finite())
                .ok_or_else(|| error("SDK_TRANSFORM_INVALID"))
        };
        let (sx, cx) = number("/rotation/x")?.to_radians().sin_cos();
        let (sy, cy) = number("/rotation/y")?.to_radians().sin_cos();
        let (sz, cz) = number("/rotation/z")?.to_radians().sin_cos();
        let scale = [
            number("/scale/x")?,
            number("/scale/y")?,
            number("/scale/z")?,
        ];
        let matrix = [
            cz * cy * scale[0],
            sz * cy * scale[0],
            -sy * scale[0],
            (cz * sy * sx - sz * cx) * scale[1],
            (sz * sy * sx + cz * cx) * scale[1],
            cy * sx * scale[1],
            (cz * sy * cx + sz * sx) * scale[2],
            (sz * sy * cx - cz * sx) * scale[2],
            cy * cx * scale[2],
            number("/position/x")?,
            number("/position/y")?,
            number("/position/z")?,
        ];
        if matrix.iter().any(|n| !n.is_finite()) {
            return Err(error("SDK_TRANSFORM_NONFINITE"));
        }
        Ok(matrix)
    }
    pub(super) fn stage_transforms3d(&self, initial: bool) -> Result<Option<Plan>, StorageError> {
        let Some(cache) = &self.transforms3d else {
            return Ok(None);
        };
        let graph = self
            .object_graph
            .as_ref()
            .ok_or_else(|| error("SDK_OBJECT_STATE_UNAVAILABLE"))?;
        cache
            .stage(
                graph,
                self.dirty_transform_ids(initial, graph, "core:transform3d"),
                |id| self.local_transform3d(id),
                IDENTITY,
                compose,
            )
            .map(Some)
    }
    pub(super) fn publish_transforms3d(
        &mut self,
        plan: Option<Plan>,
    ) -> (Option<Transform3DDelta>, Option<usize>) {
        let Some(plan) = plan else {
            return (None, None);
        };
        let (delta, work) = self
            .transforms3d
            .as_mut()
            .expect("staged 3D model")
            .publish(plan);
        (Some(delta), Some(work))
    }
    /// Full derived observation for load/recovery. Ordinary commits return deltas.
    pub fn transforms3d_snapshot(&self) -> Option<BTreeMap<String, Affine3D>> {
        self.transforms3d.as_ref().map(Cache::snapshot)
    }
}
#[cfg(test)]
mod tests;
