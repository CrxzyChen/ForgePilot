//! Content-versioned static resources, distinct from transient draw outputs.
use std::collections::{BTreeMap, BTreeSet};
const LIMIT: usize = 1024;
#[derive(Debug, Default)]
pub struct Residency {
    clock: u64,
    rows: BTreeMap<(bool, String), u64>,
    meshes: BTreeSet<String>,
    textures: BTreeSet<String>,
}
impl Residency {
    pub fn select(&mut self, meshes: &BTreeSet<String>, textures: &BTreeSet<String>) {
        self.clock = self.clock.saturating_add(1);
        if self.meshes != *meshes {
            self.meshes.clone_from(meshes);
        }
        if self.textures != *textures {
            self.textures.clone_from(textures);
        }
        for ((mesh, key), used) in &mut self.rows {
            if (if *mesh { &self.meshes } else { &self.textures }).contains(key) {
                *used = self.clock;
            }
        }
    }
    pub fn contains(&self, mesh: bool, key: &str) -> bool {
        self.rows.contains_key(&(mesh, key.to_owned()))
    }
    pub fn selected(&self, mesh: bool, key: &str) -> bool {
        (if mesh { &self.meshes } else { &self.textures }).contains(key)
    }
    pub fn full_with_pending(&self, pending: usize) -> bool {
        self.rows.len() + pending >= LIMIT
    }
    pub fn insert(&mut self, mesh: bool, key: &str) {
        self.rows.insert((mesh, key.to_owned()), self.clock);
        (if mesh {
            &mut self.meshes
        } else {
            &mut self.textures
        })
        .insert(key.to_owned());
    }
    pub fn touch(&mut self, mesh: bool, key: &str) {
        if self.contains(mesh, key) {
            self.insert(mesh, key);
        }
    }
    pub fn unprotect(&mut self, mesh: bool, key: &str) {
        (if mesh {
            &mut self.meshes
        } else {
            &mut self.textures
        })
        .remove(key);
    }
    pub fn evict(&mut self) -> Option<(bool, String)> {
        let key = self
            .rows
            .iter()
            .filter(|((mesh, key), _)| !self.selected(*mesh, key))
            .min_by_key(|(_, age)| *age)
            .map(|(key, _)| key.clone())?;
        self.rows.remove(&key);
        Some(key)
    }
    pub fn clear(&mut self) {
        *self = Self::default();
    }
    pub fn remove_unselected(&mut self, mesh: bool, key: &str) -> bool {
        if self.selected(mesh, key) {
            return false;
        }
        self.rows.remove(&(mesh, key.into())).is_some()
    }
}
