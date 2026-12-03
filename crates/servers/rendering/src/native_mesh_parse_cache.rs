//! Pure CPU conversion reused only with private immutable committed provenance.

use crate::{
    draw_source::{Part, Versions},
    visual::draw::MeshDraw,
};
use serde_json::Value;
use std::{
    collections::BTreeMap,
    mem::size_of,
    sync::{Arc, Weak},
};

pub const MAX_ENTRIES: usize = crate::draw_source::VERSION_ENTRIES;
pub const MAX_BYTES: usize = 4 * 1024 * 1024;
struct Entry {
    version: Weak<Part>,
    draw: Arc<MeshDraw>,
    bytes: usize,
    seen: u64,
}
#[derive(Default)]
pub struct Cache {
    versions: Arc<Versions>,
    handoff_policy: Weak<crate::content::mesh_lod_delivery::Index>,
    entries: BTreeMap<String, Entry>,
    bytes: usize,
    epoch: u64,
    reused: u64,
    parsed: u64,
    peak_bytes: usize,
    peak_entries: usize,
}
impl Cache {
    #[cfg(feature = "inspection")]
    pub fn inspect_reused(&self) -> u64 {
        self.reused
    }
    #[cfg(feature = "inspection")]
    pub fn inspect_len(&self) -> usize {
        self.entries.len()
    }
    #[cfg(feature = "inspection")]
    pub fn inspect_bytes(&self) -> usize {
        self.bytes
    }
    pub fn report(&self) -> Value {
        serde_json::json!({"reused":self.reused,"parsed":self.parsed,"entries":self.entries.len(),"retainedBytes":self.bytes,"versionBytes":self.versions.retained_bytes(),"peakBytes":self.peak_bytes,"peakEntries":self.peak_entries})
    }
    pub fn install(&mut self, versions: Option<Versions>) {
        self.install_shared(Arc::new(versions.unwrap_or_default()));
    }
    pub fn shared_versions(&self) -> Arc<Versions> {
        self.versions.clone()
    }
    pub fn install_shared(&mut self, versions: Arc<Versions>) {
        if Arc::ptr_eq(&self.versions, &versions) {
            return;
        }
        self.versions = versions;
        let mut versions = self.versions.ordered().peekable();
        // Both owners enumerate the same key order. Validate exact weak
        // identities in one merge, including deletions and newly inserted IDs.
        self.entries.retain(|id, entry| {
            while versions.peek().is_some_and(|(k, _)| *k < id.as_str()) {
                versions.next();
            }
            let keep = versions.peek().is_some_and(|(k, v)| *k == id.as_str() && v.ptr_eq(&entry.version));
            if !keep { self.bytes -= entry.bytes; }
            keep
        });
    }
    pub fn begin(&mut self) {
        self.epoch = self.epoch.wrapping_add(1);
        let policy = crate::content::mesh_lod_delivery::handoff_identity();
        if self.epoch == 0 || !self.handoff_policy.ptr_eq(&policy) {
            self.handoff_policy = policy;
            self.entries.clear();
            self.bytes = 0;
        }
    }
    pub fn finish(&mut self, success: bool) {
        let _cost = crate::render_timeline::scope("demand.cache-retire");
        self.entries.retain(|_, entry| {
            let keep = success && entry.seen == self.epoch;
            if !keep { self.bytes -= entry.bytes; }
            keep
        });
    }
    pub fn parse(&mut self, source: &Value, tick: u64) -> Result<Arc<MeshDraw>, String> {
        let lookup = crate::render_timeline::sum_scope("demand.cache-lookup");
        let key = source["id"]
            .as_str()
            .filter(|_| source.get("animation").is_none());
        // install_shared already retires every entry whose private version changed.
        // Entries are admitted only with that provenance, so a hit needs no
        // second search of the same immutable version table.
        if let Some(entry) = key.and_then(|key| self.entries.get_mut(key)) {
            entry.seen = self.epoch;
            self.reused = self.reused.saturating_add(1);
            return Ok(entry.draw.clone());
        }
        let version = key.and_then(|id| self.versions.get(id));
        self.parsed = self.parsed.saturating_add(1);
        drop(lookup);
        let _cold = crate::render_timeline::sum_scope("demand.cache-miss");
        let draw = Arc::new(crate::visual::snapshot::snapshot_mesh_draw(source, tick)?);
        if let (Some(key), Some(version)) = (key, version) {
            if let Some(old) = self.entries.remove(key) {
                self.bytes -= old.bytes;
            }
            if self.entries.len() < MAX_ENTRIES {
                if let Some(bytes) = retained_bytes(key, &draw) {
                    if self.bytes + bytes <= MAX_BYTES {
                        self.entries.insert(
                            key.into(),
                            Entry {
                                version: version.clone(),
                                draw: draw.clone(),
                                bytes,
                                seen: self.epoch,
                            },
                        );
                        self.bytes += bytes;
                        self.peak_bytes = self.peak_bytes.max(self.bytes);
                        self.peak_entries = self.peak_entries.max(self.entries.len());
                    }
                }
            }
        }
        Ok(draw)
    }
}
fn retained_bytes(key: &str, draw: &MeshDraw) -> Option<usize> {
    // Charge allocations held by the cached clone, including its weak control
    // block. No JSON source is retained and no GPU admission result is cached.
    let MeshDraw {
        stream_cell,
        terrain,
        sprite_surface: _,
        lod_coverage: _,
        lod_mesh_keys,
        variant_meshes,
        semantic_id,
        material,
        texture_expected_hash,
        expected_hash,
        animation,
        gpu: _,
        project_path,
        cache_key,
        texture_project_path,
        texture_cache_key,
    } = draw;
    if animation.is_some() {
        return None;
    }
    let mut bytes = size_of::<MeshDraw>()
        + 2 * size_of::<usize>()
        + size_of::<Entry>()
        + size_of::<String>()
        + 64
        + key.len()
        + size_of::<Part>()
        + 2 * size_of::<usize>();
    bytes += lod_mesh_keys.len() * size_of::<String>()
        + lod_mesh_keys.iter().map(String::len).sum::<usize>();
    bytes += variant_meshes.capacity() * size_of::<crate::visual::mesh_variants::Lease>()
        + variant_meshes
            .iter()
            .map(|l| l.key.capacity() + l.path.capacity() + l.hash.capacity())
            .sum::<usize>();
    bytes += cache_key.len();
    bytes += stream_cell.as_ref().map_or(0, String::len);
    if let Some(t) = terrain {
        bytes += std::mem::size_of_val(t.as_ref())
            + t.surface.source.depressions.capacity()
            + t.surface.depressions.capacity() * std::mem::size_of::<[f32; 6]>()
            + t.base_key.capacity()
            + t.key.capacity()
            + t.hash.capacity();
    }
    for s in [
        semantic_id,
        texture_expected_hash,
        expected_hash,
        project_path,
        texture_project_path,
        texture_cache_key,
    ]
    .into_iter()
    .flatten()
    {
        bytes += s.len();
    }
    if let Some(crate::native_material_selected::Parameters {
        mode,
        alpha,
        cutoff: _,
        metallic: _,
        roughness: _,
        double_sided: _,
        normal_texture,
        metallic_roughness_texture,
    }) = material
    {
        bytes += mode.len() + alpha.len();
        for v in [normal_texture, metallic_roughness_texture]
            .into_iter()
            .flatten()
        {
            bytes = bytes.checked_add(crate::input_charge::value_bytes(v, MAX_BYTES).ok()?)?;
        }
    }
    Some(bytes)
}
