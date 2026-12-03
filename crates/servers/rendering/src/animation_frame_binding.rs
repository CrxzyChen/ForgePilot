//! Exact frame-local reuse of binding work from verified immutable1.9 rows.
use crate::{
    animation_hierarchy::Pose,
    animation_mesh::BoundMesh,
    animation_selected_resources::{Model, Source},
};
use std::{collections::BTreeMap, sync::Arc};

const MAX_ENTRIES: usize = 256;
const MAX_BYTES: usize = 64 * 1024 * 1024;

#[derive(Clone, Copy, Debug, Default, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Work {
    pub prepared: u64,
    pub reused: u64,
    pub max_retained_bytes: u64,
    pub max_entries: usize,
}
impl Work {
    pub fn add(&mut self, other: Self) {
        self.prepared += other.prepared;
        self.reused += other.reused;
        self.max_retained_bytes = self.max_retained_bytes.max(other.max_retained_bytes);
        self.max_entries = self.max_entries.max(other.max_entries);
    }
}
struct Entry {
    // Identity keys are private pointers to these strongly retained immutable
    // admitted rows. They cannot be recycled during this frame or supplied by SDK.
    _source: Arc<Source>,
    _model: Arc<Model>,
    bound: Arc<BoundMesh>,
    _poses: Arc<BTreeMap<String, Pose>>,
}
type Key = (usize, usize, usize, String, String, usize);
struct Palette {
    _source: Arc<Source>,
    _poses: Arc<BTreeMap<String, Pose>>,
    matrices: Arc<BTreeMap<String, [f64; 16]>>,
}
#[derive(Default)]
pub struct Cache {
    values: BTreeMap<Key, Entry>,
    palettes: BTreeMap<(usize, String, String, usize), Palette>,
    bytes: usize,
    pub work: Work,
}
impl Cache {
    pub fn bind(
        &mut self,
        source: &Arc<Source>,
        model: &Arc<Model>,
        skin: &str,
        mesh: &str,
        part: usize,
        poses: &Arc<BTreeMap<String, Pose>>,
        hierarchy: &mut crate::animation_frame_hierarchy::FrameHierarchyCache,
        immutable: &mut crate::animation_binding_cache::Cache,
    ) -> Result<Arc<BoundMesh>, String> {
        // Strong frame-local owners prevent address reuse and mutation of a hit.
        // Arc::make_mut of any caller pose creates a distinct identity.
        let key = (
            Arc::as_ptr(source) as usize,
            Arc::as_ptr(model) as usize,
            part,
            skin.to_owned(),
            mesh.to_owned(),
            Arc::as_ptr(poses) as usize,
        );
        #[cfg(test)]
        let enabled = crate::animation_frame_batch::ENABLED.with(|v| v.get());
        #[cfg(not(test))]
        let enabled = true;
        if enabled && let Some(entry) = self.values.get(&key) {
            self.work.reused += 1;
            return Ok(Arc::clone(&entry.bound));
        }
        let palette_key = (
            Arc::as_ptr(source) as usize,
            skin.to_owned(),
            mesh.to_owned(),
            Arc::as_ptr(poses) as usize,
        );
        let matrices = if enabled && let Some(entry) = self.palettes.get(&palette_key) {
            Arc::clone(&entry.matrices)
        } else {
            let _cost = crate::render_timeline::sum_cpu_scope("animation.palette");
            let matrices = Arc::new(
                crate::animation_resource::AnimationResource::selected_pose_palette(
                    source, poses, skin, mesh, hierarchy,
                )?,
            );
            let bytes = matrices
                .iter()
                .map(|(id, _)| id.capacity() + 256)
                .sum::<usize>()
                + poses
                    .iter()
                    .map(|(id, _)| id.capacity() + 256)
                    .sum::<usize>()
                + palette_key.1.capacity()
                + palette_key.2.capacity()
                + 512;
            if enabled
                && self.palettes.len() + self.values.len() < MAX_ENTRIES
                && bytes <= MAX_BYTES - self.bytes
            {
                self.bytes += bytes;
                self.palettes.insert(
                    palette_key,
                    Palette {
                        _source: source.clone(),
                        _poses: poses.clone(),
                        matrices: matrices.clone(),
                    },
                );
            }
            matrices
        };
        let bound = Arc::new(immutable.bind_matrices(source, model, skin, mesh, part, &matrices)?);
        self.work.prepared += 1;
        let bytes = key.3.capacity()
            + key.4.capacity()
            + std::mem::size_of::<Key>()
            + poses
                .iter()
                .map(|(id, _)| id.capacity() + 256)
                .sum::<usize>();
        let bytes = bytes
            .saturating_add(
                bound.vertices.capacity()
                    * std::mem::size_of::<crate::animation_skinning::SkinVertex>(),
            )
            .saturating_add(bound.palette.capacity() * 64)
            .saturating_add(bound.bone_ids.capacity() * std::mem::size_of::<String>())
            .saturating_add(bound.bone_ids.iter().map(String::capacity).sum::<usize>())
            .saturating_add(std::mem::size_of::<Entry>() + std::mem::size_of::<BoundMesh>() + 256);
        if enabled
            && self.values.len() + self.palettes.len() < MAX_ENTRIES
            && bytes <= MAX_BYTES - self.bytes
        {
            self.bytes += bytes;
            self.values.insert(
                key,
                Entry {
                    _source: Arc::clone(source),
                    _model: Arc::clone(model),
                    bound: Arc::clone(&bound),
                    _poses: poses.clone(),
                },
            );
            self.work.max_retained_bytes = self.work.max_retained_bytes.max(self.bytes as u64);
            self.work.max_entries = self
                .work
                .max_entries
                .max(self.values.len() + self.palettes.len());
        }
        Ok(bound)
    }
}

#[cfg(test)]
#[path = "animation_frame_binding_test.rs"]
mod tests;
