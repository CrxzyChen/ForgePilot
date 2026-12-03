//! Verified immutable CPU resources for the explicit derived binding1.9 policy.
//! This private cache does not admit a project or register an SDK capability.
use crate::{animation_resource::AnimationResource, static_glb::StaticModel};
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeMap, BTreeSet},
    path::{Path, PathBuf},
    sync::Arc,
};

const SOURCE_ENTRIES: usize = 16;
const MODEL_ENTRIES: usize = 64;
type Key = (PathBuf, String, String);
#[path = "animation_cold_prepare.rs"]
mod cold_prepare;

pub struct Source {
    bytes: Arc<[u8]>,
    digest: String,
    resource: Arc<AnimationResource>,
    heap_bytes: usize,
}
impl Source {
    pub fn bytes(&self) -> &Arc<[u8]> {
        &self.bytes
    }
    pub fn digest(&self) -> &str {
        &self.digest
    }
    pub fn resource(&self) -> &Arc<AnimationResource> {
        &self.resource
    }
}
pub struct Model {
    bytes: Arc<[u8]>,
    digest: String,
    resource: Arc<StaticModel>,
    decoded_bytes: usize,
}
impl Model {
    pub fn allocation_bytes(&self) -> usize {
        self.decoded_bytes
    }
    pub fn bytes(&self) -> &Arc<[u8]> {
        &self.bytes
    }
    pub fn digest(&self) -> &str {
        &self.digest
    }
    pub fn resource(&self) -> &Arc<StaticModel> {
        &self.resource
    }
}
#[derive(Clone, Copy, Debug, Default, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Work {
    pub source_reads: u64,
    pub mesh_reads: u64,
    pub source_read_bytes: u64,
    pub mesh_read_bytes: u64,
    pub source_parses: u64,
    pub mesh_decodes: u64,
    pub source_hits: u64,
    pub mesh_hits: u64,
    pub source_evictions: u64,
    pub mesh_evictions: u64,
}
#[derive(Default)]
pub struct Resources {
    limits: crate::resource_budget::Limits,
    cold: Option<crate::content::ReadLane<cold_prepare::Prepared>>,
    pub bindings: crate::animation_binding_cache::Cache,
    sources: BTreeMap<Key, Arc<Source>>,
    models: BTreeMap<Key, Arc<Model>>,
    source_bytes: usize,
    source_heap_bytes: usize,
    model_bytes: usize,
    decoded_bytes: usize,
    pub work: Work,
}
impl std::fmt::Debug for Resources {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("SelectedAnimationResources")
            .field("sources", &self.sources.len())
            .field("models", &self.models.len())
            .field("source_bytes", &self.source_bytes)
            .field("model_bytes", &self.model_bytes)
            .field("decoded_bytes", &self.decoded_bytes)
            .finish()
    }
}
fn key(root: &Path, path: &str, hash: &str) -> Result<Key, String> {
    crate::static_mesh_gpu::validate_hash(hash)?;
    if path.is_empty() || path.len() > 1024 {
        return Err("NATIVE_ANIMATION_RESOURCE_PATH_INVALID".into());
    }
    Ok((root.to_owned(), path.to_owned(), hash.to_owned()))
}
fn verify(bytes: &[u8], expected: &str) -> Result<(), String> {
    if format!("{:x}", Sha256::digest(bytes)) != expected {
        return Err("NATIVE_ANIMATION_RESOURCE_HASH_MISMATCH".into());
    }
    Ok(())
}
impl Resources {
    pub fn configure(&mut self, limits: crate::resource_budget::Limits) -> Result<(), String> {
        limits.validate()?;
        if self.work.source_reads != 0
            || self.work.mesh_reads != 0
            || self
                .cold
                .as_ref()
                .is_some_and(|lane| lane.work.submitted != 0)
        {
            return Err("RESOURCE_BUDGET_SESSION_ALREADY_STARTED".into());
        }
        self.limits = limits;
        Ok(())
    }
    pub fn source(
        &mut self,
        root: &Path,
        path: &str,
        expected: &str,
    ) -> Result<Arc<Source>, String> {
        let key = key(root, path, expected)?;
        if let Some(row) = self.sources.get(&key) {
            self.work.source_hits += 1;
            return Ok(Arc::clone(row));
        }
        if self.cold.is_some() {
            return Err("NATIVE_ANIMATION_COLD_SOURCE_NOT_READY".into());
        }
        if self.sources.len() >= self.limits.animation_source_entries.unwrap_or(SOURCE_ENTRIES) {
            return Err("NATIVE_ANIMATION_SOURCE_ENTRY_BUDGET_EXCEEDED".into());
        }
        self.work.source_reads += 1;
        let read_cost = crate::render_timeline::sum_scope("animation.source-read");
        let remaining = self
            .limits
            .animation_source_resident_bytes
            .saturating_sub(self.source_bytes)
            .saturating_sub(self.source_heap_bytes);
        let bytes = crate::animation_snapshot::read_uncached(
            root,
            path,
            crate::animation_resource::SOURCE_SAFETY_BYTES.min(remaining),
        )?;
        drop(read_cost);
        self.work.source_read_bytes += bytes.len() as u64;
        let hash_cost = crate::render_timeline::sum_scope("animation.source-hash");
        verify(&bytes, expected)?;
        drop(hash_cost);
        if bytes.len() > remaining {
            return Err("NATIVE_ANIMATION_SOURCE_BYTE_BUDGET_EXCEEDED".into());
        }
        self.work.source_parses += 1;
        let parse_cost = crate::render_timeline::sum_scope("animation.source-parse");
        let resource = Arc::new(AnimationResource::parse(&bytes)?);
        drop(parse_cost);
        let heap_bytes = resource.allocation_bytes();
        if heap_bytes > remaining.saturating_sub(bytes.len()) {
            return Err("NATIVE_ANIMATION_SOURCE_HEAP_BUDGET_EXCEEDED".into());
        }
        let row = Arc::new(Source {
            bytes: Arc::from(bytes),
            digest: expected.to_owned(),
            resource,
            heap_bytes,
        });
        self.source_bytes += row.bytes.len();
        self.source_heap_bytes += row.heap_bytes;
        self.sources.insert(key, Arc::clone(&row));
        Ok(row)
    }
    pub fn model(&mut self, root: &Path, path: &str, expected: &str) -> Result<Arc<Model>, String> {
        let key = key(root, path, expected)?;
        if !path
            .rsplit('.')
            .next()
            .is_some_and(|extension| extension.eq_ignore_ascii_case("glb"))
        {
            return Err("NATIVE_ANIMATION_MODEL_FORMAT_UNSUPPORTED".into());
        }
        if let Some(row) = self.models.get(&key) {
            self.work.mesh_hits += 1;
            return Ok(Arc::clone(row));
        }
        if self.cold.is_some() {
            return Err("NATIVE_ANIMATION_COLD_MODEL_NOT_READY".into());
        }
        if self.models.len() >= MODEL_ENTRIES {
            return Err("NATIVE_ANIMATION_MODEL_ENTRY_BUDGET_EXCEEDED".into());
        }
        self.work.mesh_reads += 1;
        let read_cost = crate::render_timeline::sum_scope("animation.model-read");
        let bytes =
            crate::animation_snapshot::read_uncached(root, path, crate::static_glb::MAX_BYTES)?;
        drop(read_cost);
        self.work.mesh_read_bytes += bytes.len() as u64;
        let hash_cost = crate::render_timeline::sum_scope("animation.model-hash");
        verify(&bytes, expected)?;
        drop(hash_cost);
        if bytes.len()
            > self
                .limits
                .animation_model_resident_bytes
                .saturating_sub(self.model_bytes)
        {
            return Err("NATIVE_ANIMATION_MODEL_BYTE_BUDGET_EXCEEDED".into());
        }
        self.work.mesh_decodes += 1;
        let decode_cost = crate::render_timeline::sum_scope("animation.model-decode");
        let resource = crate::resource_decode_live::with_verified(path, expected, || {
            crate::static_glb::decode(&bytes)
        })
        .map(Arc::new)?;
        drop(decode_cost);
        let decoded_bytes = crate::content::cache_adapters::allocation_bytes(&resource);
        if decoded_bytes
            > self
                .limits
                .animation_decoded_resident_bytes
                .saturating_sub(self.decoded_bytes)
        {
            return Err("NATIVE_ANIMATION_DECODED_BYTE_BUDGET_EXCEEDED".into());
        }
        let row = Arc::new(Model {
            bytes: Arc::from(bytes),
            digest: expected.to_owned(),
            resource,
            decoded_bytes,
        });
        self.model_bytes += row.bytes.len();
        self.decoded_bytes += decoded_bytes;
        self.models.insert(key, Arc::clone(&row));
        Ok(row)
    }
    /// Collect all current revision dependencies before mutating derived ownership.
    pub fn retain(
        &mut self,
        root: &Path,
        items: &[crate::visual::draw::RenderItem],
    ) -> Result<(), String> {
        let mut sources = BTreeSet::new();
        let mut models = BTreeSet::new();
        for item in items {
            let crate::visual::draw::RenderItem::Mesh3D(mesh) = item else {
                continue;
            };
            let Some(animation) = &mesh.animation else {
                continue;
            };
            if !animation.binding.is_selected() {
                continue;
            }
            let path = animation.binding["sourcePath"]
                .as_str()
                .ok_or("NATIVE_ANIMATION_SOURCE_PATH_INVALID")?;
            let hash = animation.binding["sourceHash"]
                .as_str()
                .ok_or("NATIVE_ANIMATION_SOURCE_HASH_INVALID")?;
            sources.insert(key(root, path, hash)?);
            models.insert(key(
                root,
                mesh.project_path
                    .as_deref()
                    .ok_or("NATIVE_ANIMATION_MODEL_PATH_INVALID")?,
                &animation.mesh_hash,
            )?);
        }
        // Visibility alone cannot retire verified immutable preparation. Keep
        // it within the existing fixed budgets. On a dependency miss, reclaim
        // unused versions before admitting the new batch. A scene generation
        // cancels cold work but preserves these exact verified versions; terminal
        // clear retires them. Dynamic pose/output is never retained here.
        if sources.iter().all(|key| self.sources.contains_key(key))
            && models.iter().all(|key| self.models.contains_key(key))
        {
            return Ok(());
        }
        self.sources.retain(|key, row| {
            let keep = sources.contains(key);
            if !keep {
                self.source_bytes -= row.bytes.len();
                self.source_heap_bytes -= row.heap_bytes;
                self.work.source_evictions += 1;
            }
            keep
        });
        self.models.retain(|key, row| {
            let keep = models.contains(key);
            if !keep {
                self.model_bytes -= row.bytes.len();
                self.decoded_bytes -= row.decoded_bytes;
                self.work.mesh_evictions += 1;
            }
            keep
        });
        self.bindings.retain(
            &self
                .sources
                .values()
                .map(|v| Arc::as_ptr(v) as usize)
                .collect(),
            &self
                .models
                .values()
                .map(|v| Arc::as_ptr(v) as usize)
                .collect(),
        );
        Ok(())
    }
    pub fn clear(&mut self) {
        let cancel = crate::render_timeline::resource_scope("animation.clear-cold-cancel");
        if let Some(lane) = &mut self.cold {
            lane.cancel();
        }
        drop(cancel);
        let bindings = crate::render_timeline::resource_scope("animation.clear-bindings");
        self.bindings.clear();
        drop(bindings);
        self.work.source_evictions += self.sources.len() as u64;
        self.work.mesh_evictions += self.models.len() as u64;
        let sources = crate::render_timeline::resource_scope("animation.clear-sources");
        self.sources.clear();
        drop(sources);
        let models = crate::render_timeline::resource_scope("animation.clear-models");
        self.models.clear();
        drop(models);
        self.source_bytes = 0;
        self.source_heap_bytes = 0;
        self.model_bytes = 0;
        self.decoded_bytes = 0;
    }
    pub fn residency(&self) -> serde_json::Value {
        serde_json::json!({"sources":self.sources.len(),"models":self.models.len(),"encodedSourceBytes":self.source_bytes,"parsedSourceHeapBytes":self.source_heap_bytes,"encodedMeshBytes":self.model_bytes,"decodedMeshHeapBytes":self.decoded_bytes,
            "limits":self.limits,
            "skinBindings":self.bindings.residency(),"background":self.cold.as_ref().map(|lane|&lane.work),
            "scope":"Owned encoded source/mesh and actual parsed source/model capacities; shared external Arc lifetimes, temporary parse allocations and whole-process RSS are separate. Source policy counts encoded and parsed data together."})
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn bytes(id: usize) -> Vec<u8> {
        serde_json::to_vec(&serde_json::json!({"schemaVersion":"1.2.0","animationId":format!("animation:{id}"),"ticksPerSecond":60,"nodes":[],"skeletons":[],"skins":[],"clips":[{"id":"clip:idle","durationTicks":60,"tracks":[]}]})).unwrap()
    }
    fn sha(bytes: &[u8]) -> String {
        format!("{:x}", Sha256::digest(bytes))
    }
    #[test]
    fn project_budget_counts_parsed_source_and_rejects_without_residency() {
        let root =
            std::env::temp_dir().join(format!("selected-source-budget-{}", std::process::id()));
        std::fs::create_dir_all(&root).unwrap();
        let source = bytes(0);
        std::fs::write(root.join("source.json"), &source).unwrap();
        let heap = AnimationResource::parse(&source)
            .unwrap()
            .allocation_bytes();
        assert!(heap > std::mem::size_of::<AnimationResource>());
        let mut small = Resources::default();
        small
            .configure(crate::resource_budget::Limits {
                animation_source_resident_bytes: source.len() + heap - 1,
                ..Default::default()
            })
            .unwrap();
        assert!(
            small
                .source(&root, "source.json", &sha(&source))
                .err()
                .unwrap()
                .contains("HEAP_BUDGET")
        );
        assert_eq!(
            (
                small.sources.len(),
                small.source_bytes,
                small.source_heap_bytes
            ),
            (0, 0, 0)
        );
        let mut exact = Resources::default();
        exact
            .configure(crate::resource_budget::Limits {
                animation_source_resident_bytes: source.len() + heap,
                ..Default::default()
            })
            .unwrap();
        assert!(exact.source(&root, "source.json", &"0".repeat(64)).is_err());
        assert_eq!(exact.residency()["sources"], 0);
        let admitted = exact.source(&root, "source.json", &sha(&source)).unwrap();
        let weak = Arc::downgrade(&admitted);
        assert_eq!(
            (exact.source_bytes, exact.source_heap_bytes),
            (source.len(), heap)
        );
        assert!(Arc::ptr_eq(
            &admitted,
            &exact.source(&root, "source.json", &sha(&source)).unwrap()
        ));
        assert!(
            exact.configure(Default::default()).is_err(),
            "live sessions cannot silently change policy"
        );
        drop(admitted);
        exact.clear();
        assert!(weak.upgrade().is_none());
        assert_eq!((exact.source_bytes, exact.source_heap_bytes), (0, 0));
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn selected_resource_versions_hits_pressure_and_release_are_explicit() {
        let root = std::env::temp_dir().join(format!(
            "selected-animation-resources-{}",
            std::process::id()
        ));
        std::fs::create_dir_all(&root).unwrap();
        let mut cache = Resources::default();
        let original = bytes(0);
        std::fs::write(root.join("source.json"), &original).unwrap();
        let first = cache.source(&root, "source.json", &sha(&original)).unwrap();
        for _ in 0..128 {
            assert!(Arc::ptr_eq(
                &first,
                &cache.source(&root, "source.json", &sha(&original)).unwrap()
            ));
        }
        assert_eq!((cache.work.source_reads, cache.work.source_parses), (1, 1));
        let changed = bytes(1);
        std::fs::write(root.join("source.json"), &changed).unwrap();
        //1.9 explicitly pins already verified bytes until a new revision is published.
        assert!(Arc::ptr_eq(
            &first,
            &cache.source(&root, "source.json", &sha(&original)).unwrap()
        ));
        assert!(!Arc::ptr_eq(
            &first,
            &cache.source(&root, "source.json", &sha(&changed)).unwrap()
        ));
        assert_eq!((cache.work.source_reads, cache.work.source_parses), (2, 2));
        assert!(
            cache
                .source(&root, "../source.json", &sha(&original))
                .is_err()
        );
        assert!(cache.source(&root, "source.json", "invalid").is_err());
        assert!(cache.source(&root, "source.json", &"0".repeat(64)).is_err());
        std::fs::write(root.join("bad.json"), b"{}").unwrap();
        assert!(cache.source(&root, "bad.json", &sha(b"{}")).is_err());
        for id in 2..16 {
            let value = bytes(id);
            let path = format!("source-{id}.json");
            std::fs::write(root.join(&path), &value).unwrap();
            cache.source(&root, &path, &sha(&value)).unwrap();
        }
        let value = bytes(16);
        std::fs::write(root.join("overflow.json"), &value).unwrap();
        assert!(
            cache
                .source(&root, "overflow.json", &sha(&value))
                .err()
                .unwrap()
                .contains("ENTRY_BUDGET")
        );
        assert_eq!(cache.sources.len(), 16);
        assert!(Arc::ptr_eq(
            &first,
            &cache.source(&root, "source.json", &sha(&original)).unwrap()
        ));
        cache.retain(&root, &[]).unwrap();
        assert_eq!(cache.sources.len(), 16); // Temporary invisibility keeps pinned versions.
        cache.clear();
        assert_eq!(cache.sources.len(), 0);
        assert_eq!(cache.source_bytes, 0);
        let retained = cache.source(&root, "source.json", &sha(&changed)).unwrap();
        let weak = Arc::downgrade(&retained);
        drop(retained);
        cache.clear();
        assert!(weak.upgrade().is_none());
        std::fs::remove_dir_all(root).unwrap();
    }
}

#[cfg(test)]
#[path = "animation_generation_tests.rs"]
mod generation_tests;
