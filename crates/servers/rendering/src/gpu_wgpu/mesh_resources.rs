//! Device-owned mesh bindings and exact selected deformation allocation ownership.
//! Reads never reconstruct a whole-scene set. All mutable access stays tracked.
use super::drawing::{MeshBinding, MeshGeometry};
use std::{
    collections::{BTreeMap, BTreeSet},
    ops::{Deref, DerefMut},
    sync::{Arc, Weak},
};

#[derive(Debug, Default)]
struct OutputUsage {
    references: BTreeMap<wgpu::Buffer, usize>,
    // A wide sum preserves removals after a u64 budget overflow. Actual Buffer
    // sizes are immutable; no caller-supplied size or approximate charge is used.
    bytes: u128,
}
impl OutputUsage {
    fn add(&mut self, mesh: &MeshBinding) {
        let _cost = crate::render_timeline::sum_scope("budget.animation-output-update");
        for part in mesh.parts.iter().filter(|p| p.animated_bounds.is_some()) {
            let buffer = &part.geometry.buffer;
            if let Some(count) = self.references.get_mut(buffer) {
                *count += 1;
            } else {
                self.bytes += u128::from(buffer.size());
                self.references.insert(buffer.clone(), 1);
            }
        }
    }
    fn remove(&mut self, mesh: &MeshBinding) {
        let _cost = crate::render_timeline::sum_scope("budget.animation-output-update");
        for part in mesh.parts.iter().filter(|p| p.animated_bounds.is_some()) {
            let buffer = &part.geometry.buffer;
            let count = self
                .references
                .get_mut(buffer)
                .expect("owned selected output reference");
            *count -= 1;
            if *count == 0 {
                self.references.remove(buffer);
                self.bytes -= u128::from(buffer.size());
            }
        }
    }
    fn bytes(&self) -> Result<u64, String> {
        u64::try_from(self.bytes).map_err(|_| "STATIC_RESOURCE_GPU_BUDGET_OVERFLOW".into())
    }
}

#[derive(Debug, Clone)]
pub struct InstanceStamp {
    owner: Weak<()>,
    revision: u64,
}
impl InstanceStamp {
    pub fn matches(&self, other: &Self) -> bool {
        self.owner.ptr_eq(&other.owner) && self.revision == other.revision
    }
}
#[derive(Debug)]
struct InstanceRevision {
    owner: Arc<()>,
    revision: Option<u64>,
}
impl Default for InstanceRevision {
    fn default() -> Self {
        Self {
            owner: Arc::new(()),
            revision: Some(0),
        }
    }
}
impl InstanceRevision {
    fn changed(&mut self) {
        self.revision = self.revision.and_then(|v| v.checked_add(1));
    }
    fn stamp(&self) -> Option<InstanceStamp> {
        self.revision.map(|revision| InstanceStamp {
            owner: Arc::downgrade(&self.owner),
            revision,
        })
    }
}
#[derive(Debug, Default)]
pub struct MeshBindings {
    entries: BTreeMap<String, MeshBinding>,
    selected: BTreeSet<String>,
    outputs: OutputUsage,
    instance_revision: InstanceRevision,
}
impl Deref for MeshBindings {
    type Target = BTreeMap<String, MeshBinding>;
    fn deref(&self) -> &Self::Target {
        &self.entries
    }
}
impl<'a> IntoIterator for &'a MeshBindings {
    type Item = (&'a String, &'a MeshBinding);
    type IntoIter = std::collections::btree_map::Iter<'a, String, MeshBinding>;
    fn into_iter(self) -> Self::IntoIter {
        self.entries.iter()
    }
}
// Deliberately no DerefMut: insert/remove/retain and mutable bindings must update
// the same owner's allocation references, including internal controller writes.
impl MeshBindings {
    pub fn instance_stamp(&self) -> Option<InstanceStamp> {
        self.instance_revision.stamp()
    }
    /// Geometry publication cannot modify the instance constants or part layout.
    /// Keep allocation ownership exact while allowing the prepared constant rows
    /// to survive controller Held frames and late bounds/vertex publication.
    pub fn update_geometry(
        &mut self,
        key: &str,
        part: usize,
        geometry: MeshGeometry,
        bounds: [[f32; 3]; 2],
        sort_center: [f32; 3],
    ) -> Result<(), String> {
        let mesh = self
            .entries
            .get_mut(key)
            .ok_or("NATIVE_MESH_INSTANCE_RESOURCE_MISSING")?;
        if part >= mesh.parts.len() {
            return Err("NATIVE_MESH_INSTANCE_RESOURCE_MISSING".into());
        }
        if self.selected.contains(key) {
            self.outputs.remove(mesh);
        }
        mesh.parts[part].geometry = geometry;
        mesh.parts[part].animated_bounds = Some(bounds);
        mesh.parts[part].sort_center = sort_center;
        if self.selected.contains(key) {
            self.outputs.add(mesh);
        }
        Ok(())
    }
    pub fn select(&mut self, key: &str) {
        if !self.selected.contains(key) {
            if let Some(mesh) = self.entries.get(key) {
                self.outputs.add(mesh);
            }
            self.selected.insert(key.into());
        }
    }
    pub fn retain_selected(&mut self, keys: &BTreeSet<String>) {
        let entries = &self.entries;
        let outputs = &mut self.outputs;
        self.selected.retain(|key| {
            if keys.contains(key) {
                true
            } else {
                if let Some(mesh) = entries.get(key) {
                    outputs.remove(mesh);
                }
                false
            }
        });
    }
    pub fn clear_selected(&mut self) {
        self.selected.clear();
        self.outputs = OutputUsage::default();
    }
    pub fn retire_selected(&mut self) {
        if self
            .selected
            .iter()
            .any(|key| self.entries.contains_key(key))
        {
            self.instance_revision.changed();
        }
        for key in std::mem::take(&mut self.selected) {
            self.entries.remove(&key);
        }
        self.outputs = OutputUsage::default();
    }
    pub fn selected_bytes(&self) -> Result<u64, String> {
        self.outputs.bytes()
    }
    pub fn insert(&mut self, key: String, mesh: MeshBinding) -> Option<MeshBinding> {
        self.instance_revision.changed();
        if self.selected.contains(&key) {
            if let Some(old) = self.entries.get(&key) {
                self.outputs.remove(old);
            }
            self.outputs.add(&mesh);
        }
        self.entries.insert(key, mesh)
    }
    pub fn remove(&mut self, key: &str) -> Option<MeshBinding> {
        let mesh = self.entries.remove(key)?;
        self.instance_revision.changed();
        if self.selected.contains(key) {
            self.outputs.remove(&mesh);
        }
        Some(mesh)
    }
    pub fn retain(&mut self, mut keep: impl FnMut(&String, &MeshBinding) -> bool) {
        let selected = &self.selected;
        let outputs = &mut self.outputs;
        let revision = &mut self.instance_revision;
        self.entries.retain(|key, mesh| {
            if keep(key, mesh) {
                true
            } else {
                revision.changed();
                if selected.contains(key) {
                    outputs.remove(mesh);
                }
                false
            }
        });
    }
    pub fn clear(&mut self) {
        self.instance_revision.changed();
        self.entries.clear();
        self.outputs = OutputUsage::default();
        // Selection survives static-cache clearing, as it did before. A later
        // insertion under a still-selected key is charged immediately.
    }
    pub fn get_mut(&mut self, key: &str) -> Option<Mutation<'_>> {
        let mesh = self.entries.get_mut(key)?;
        self.instance_revision.changed();
        let mut outputs = self.selected.contains(key).then_some(&mut self.outputs);
        if let Some(usage) = outputs.as_mut() {
            usage.remove(mesh);
        }
        Some(Mutation { mesh, outputs })
    }
}
pub struct Mutation<'a> {
    mesh: &'a mut MeshBinding,
    outputs: Option<&'a mut OutputUsage>,
}
impl Deref for Mutation<'_> {
    type Target = MeshBinding;
    fn deref(&self) -> &MeshBinding {
        self.mesh
    }
}
impl DerefMut for Mutation<'_> {
    fn deref_mut(&mut self) -> &mut MeshBinding {
        self.mesh
    }
}
impl Drop for Mutation<'_> {
    fn drop(&mut self) {
        if let Some(usage) = self.outputs.as_mut() {
            usage.add(self.mesh);
        }
    }
}

#[cfg(test)]
#[path = "mesh_resources_tests.rs"]
mod tests;
