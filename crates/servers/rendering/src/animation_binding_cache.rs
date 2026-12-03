//! Immutable semantic skin packing owned by selected, verified resource versions.
use crate::{
    animation_hierarchy::Pose,
    animation_mesh::{BoundMesh, PackedSkin},
    animation_selected_resources::{Model, Source},
};
use std::{
    collections::{BTreeMap, BTreeSet},
    sync::Arc,
};
const MAX_ENTRIES: usize = 256;
const MAX_BYTES: usize = 64 * 1024 * 1024;
type Key = (usize, usize, String, String, usize);
struct Entry {
    // Strong owners make private identity stable until retirement. No pose retained.
    _source: Arc<Source>,
    _model: Arc<Model>,
    packed: PackedSkin,
    bytes: usize,
}
#[cfg(test)]
#[path = "animation_binding_cache_test.rs"]
mod tests;
#[derive(Default)]
pub struct Cache {
    prepared_only: bool,
    values: BTreeMap<Key, Entry>,
    bytes: usize,
    prepared: u64,
    hits: u64,
    skipped: u64,
    evicted: u64,
}
impl Cache {
    /// Share immutable allocations and account for existing residency while a
    /// cold batch prepares. The fork owns fresh counters, never a sampled pose.
    pub fn preparation_fork(&self) -> Self {
        let values = self
            .values
            .iter()
            .map(|(key, entry)| {
                (
                    key.clone(),
                    Entry {
                        _source: entry._source.clone(),
                        _model: entry._model.clone(),
                        packed: PackedSkin {
                            vertices: entry.packed.vertices.clone(),
                            bone_ids: entry.packed.bone_ids.clone(),
                            source_bounds: entry.packed.source_bounds,
                        },
                        bytes: entry.bytes,
                    },
                )
            })
            .collect();
        Self {
            values,
            bytes: self.bytes,
            ..Self::default()
        }
    }
    pub fn require_prepared(&mut self) {
        self.prepared_only = true;
    }
    pub fn prepared_for(
        &self,
        source: &Arc<Source>,
        model: &Arc<Model>,
        skin: &str,
        mesh: &str,
    ) -> Result<bool, String> {
        let part_id = source.resource().skin_part_id(skin)?;
        let mut count = 0;
        for (index, part) in model.resource().parts.iter().enumerate() {
            if part
                .vertex_mapping
                .as_ref()
                .is_some_and(|m| m.source_part_id == part_id)
            {
                count += 1;
                if !self.values.contains_key(&(
                    Arc::as_ptr(source) as usize,
                    Arc::as_ptr(model) as usize,
                    skin.into(),
                    mesh.into(),
                    index,
                )) {
                    return Ok(false);
                }
            }
        }
        if count == 0 {
            return Err("Published mesh has no matching animation part mapping".into());
        }
        Ok(true)
    }
    pub fn merge_prepared(&mut self, other: Self) -> Result<(), String> {
        let added = other
            .values
            .iter()
            .filter(|(key, _)| !self.values.contains_key(*key))
            .collect::<Vec<_>>();
        let bytes = added.iter().map(|(_, v)| v.bytes).sum::<usize>();
        if added.len() > MAX_ENTRIES - self.values.len() || bytes > MAX_BYTES - self.bytes {
            return Err("NATIVE_ANIMATION_BINDING_PREPARE_BUDGET_EXCEEDED".into());
        }
        self.prepared += other.prepared;
        for (key, value) in other.values {
            if !self.values.contains_key(&key) {
                self.bytes += value.bytes;
                self.values.insert(key, value);
            }
        }
        Ok(())
    }
    pub fn bind(
        &mut self,
        source: &Arc<Source>,
        model: &Arc<Model>,
        skin: &str,
        mesh: &str,
        part: usize,
        poses: &BTreeMap<String, Pose>,
        hierarchy: &mut crate::animation_frame_hierarchy::FrameHierarchyCache,
    ) -> Result<BoundMesh, String> {
        let pose_cost = crate::render_timeline::sum_scope("animation.palette");
        let matrices = source
            .resource()
            .pose_palette(poses, skin, mesh, Some(hierarchy))?;
        drop(pose_cost);
        self.bind_matrices(source, model, skin, mesh, part, &matrices)
    }
    pub fn bind_matrices(
        &mut self,
        source: &Arc<Source>,
        model: &Arc<Model>,
        skin: &str,
        mesh: &str,
        part: usize,
        matrices: &BTreeMap<String, [f64; 16]>,
    ) -> Result<BoundMesh, String> {
        let part_data = model
            .resource()
            .parts
            .get(part)
            .ok_or("Unknown animation part")?;
        let key = (
            Arc::as_ptr(source) as usize,
            Arc::as_ptr(model) as usize,
            skin.to_owned(),
            mesh.to_owned(),
            part,
        );
        if let Some(entry) = self.values.get(&key) {
            let _cost = crate::render_timeline::sum_scope("animation.binding-palette-pack");
            let bound = entry.packed.pose(&matrices)?;
            self.hits += 1;
            return Ok(bound);
        }
        if self.prepared_only {
            return Err("NATIVE_ANIMATION_COLD_BINDING_NOT_READY".into());
        }
        let packing_cost = crate::render_timeline::sum_scope("animation.static-packing");
        let packed = source
            .resource()
            .pack_skin(skin, mesh, part_data, &matrices)?;
        let bound = packed.pose(&matrices)?;
        drop(packing_cost);
        self.prepared += 1;
        let bytes = packed.allocation_bytes()
            + key.2.capacity()
            + key.3.capacity()
            + std::mem::size_of::<Entry>()
            + std::mem::size_of::<Key>()
            + 128;
        if self.values.len() < MAX_ENTRIES && bytes <= MAX_BYTES - self.bytes {
            self.bytes += bytes;
            self.values.insert(
                key,
                Entry {
                    _source: source.clone(),
                    _model: model.clone(),
                    packed,
                    bytes,
                },
            );
        } else {
            self.skipped += 1;
        }
        Ok(bound)
    }
    pub fn retain(&mut self, sources: &BTreeSet<usize>, models: &BTreeSet<usize>) {
        self.values.retain(|key, entry| {
            let keep = sources.contains(&key.0) && models.contains(&key.1);
            if !keep {
                self.bytes -= entry.bytes;
                self.evicted += 1;
            }
            keep
        });
    }
    pub fn clear(&mut self) {
        self.evicted += self.values.len() as u64;
        self.values.clear();
        self.bytes = 0;
    }
    pub fn residency(&self) -> serde_json::Value {
        serde_json::json!({"entries":self.values.len(),"packedHeapBytes":self.bytes,
            "prepared":self.prepared,"hits":self.hits,"uncached":self.skipped,"evicted":self.evicted})
    }
    #[cfg(test)]
    pub fn pressure() -> Self {
        Self {
            bytes: MAX_BYTES,
            ..Self::default()
        }
    }
}
