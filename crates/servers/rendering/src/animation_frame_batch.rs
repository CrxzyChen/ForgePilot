//! Frame-local, source-content-bound reuse. Validation always precedes cache lookup.
use crate::{
    animation_hierarchy::Pose, animation_instance::Instance, animation_resource::AnimationResource,
};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use std::sync::Arc;
const MAX_SOURCE_BYTES: usize = 64 * 1024 * 1024;
struct CachedSource {
    bytes: Arc<[u8]>,
    digest: String,
    resource: Arc<AnimationResource>,
}
struct CachedModel {
    bytes: Arc<[u8]>,
    digest: String,
    model: Arc<crate::static_glb::StaticModel>,
}
#[derive(Default)]
pub struct FramePoseCache {
    pub hierarchy: crate::animation_frame_hierarchy::FrameHierarchyCache,
    pub playback: crate::animation_frame_playback::FramePlaybackCache,
    pub skins: crate::animation_frame_skin::FrameSkinCache,
    pub bindings: crate::animation_frame_binding::Cache,
    models: Vec<CachedModel>,
    model_bytes: usize,
    model_vertices: usize,
    model_image_bytes: usize,
    sources: Vec<CachedSource>,
    source_bytes: usize,
    values: BTreeMap<(String, String, u64), Arc<BTreeMap<String, Pose>>>,
    canonical: BTreeMap<Vec<u8>, Arc<BTreeMap<String, Pose>>>,
    pose_key_bytes: usize,
    entries: usize,
    pub sampled: usize,
    pub reused: usize,
}
impl FramePoseCache {
    /// Only the selected residency owner can construct these verified rows.
    /// Reuse a measured admitted digest; never trust a raw caller-supplied hash.
    pub fn selected_source(
        &mut self,
        row: &crate::animation_selected_resources::Source,
    ) -> Arc<AnimationResource> {
        if let Some(cached) = self
            .sources
            .iter()
            .find(|cached| Arc::ptr_eq(&cached.bytes, row.bytes()))
        {
            return Arc::clone(&cached.resource);
        }
        let resource = Arc::clone(row.resource());
        if self.sources.len() < 1024 && row.bytes().len() <= MAX_SOURCE_BYTES - self.source_bytes {
            self.source_bytes += row.bytes().len();
            self.sources.push(CachedSource {
                bytes: Arc::clone(row.bytes()),
                digest: row.digest().to_owned(),
                resource: Arc::clone(&resource),
            });
        }
        resource
    }
    pub fn selected_model(
        &mut self,
        row: &crate::animation_selected_resources::Model,
    ) -> Arc<crate::static_glb::StaticModel> {
        if let Some(cached) = self
            .models
            .iter()
            .find(|cached| Arc::ptr_eq(&cached.bytes, row.bytes()))
        {
            return Arc::clone(&cached.model);
        }
        let model = Arc::clone(row.resource());
        let vertices: usize = model.parts.iter().map(|part| part.vertices.len()).sum();
        let images: usize = model
            .images
            .iter()
            .map(|image| image.as_raw().len())
            .sum::<usize>()
            + model.texture_mips.allocation_bytes();
        if self.models.len() < 128
            && row.bytes().len() <= MAX_SOURCE_BYTES - self.model_bytes
            && vertices <= 1_000_000 - self.model_vertices
            && images <= MAX_SOURCE_BYTES - self.model_image_bytes
        {
            self.model_bytes += row.bytes().len();
            self.model_vertices += vertices;
            self.model_image_bytes += images;
            self.models.push(CachedModel {
                bytes: Arc::clone(row.bytes()),
                digest: row.digest().to_owned(),
                model: Arc::clone(&model),
            });
        }
        model
    }
    #[cfg(test)]
    pub fn model(
        &mut self,
        bytes: &[u8],
        expected_hash: &str,
    ) -> Result<Arc<crate::static_glb::StaticModel>, String> {
        self.model_inner(bytes, expected_hash, None, None)
    }
    pub fn resident_model(
        &mut self,
        bytes: &[u8],
        expected_hash: &str,
        cache: &mut ai_game_resources::model_cache::ModelCache<
            crate::content::static_glb::StaticModel,
        >,
    ) -> Result<Arc<crate::static_glb::StaticModel>, String> {
        self.model_inner(bytes, expected_hash, Some(cache), None)
    }
    pub fn resident_shared_model(
        &mut self,
        bytes: &Arc<[u8]>,
        expected_hash: &str,
        cache: &mut ai_game_resources::model_cache::ModelCache<
            crate::content::static_glb::StaticModel,
        >,
    ) -> Result<Arc<crate::static_glb::StaticModel>, String> {
        self.model_inner(bytes, expected_hash, Some(cache), Some(bytes))
    }
    fn model_inner(
        &mut self,
        bytes: &[u8],
        expected_hash: &str,
        cache: Option<
            &mut ai_game_resources::model_cache::ModelCache<
                crate::content::static_glb::StaticModel,
            >,
        >,
        shared: Option<&Arc<[u8]>>,
    ) -> Result<Arc<crate::static_glb::StaticModel>, String> {
        #[cfg(test)]
        let enabled = ENABLED.with(|v| v.get());
        #[cfg(not(test))]
        let enabled = true;
        if enabled
            && let Some(cached) = self.models.iter().find(|cached| {
                shared.is_some_and(|value| Arc::ptr_eq(value, &cached.bytes))
                    || cached.bytes.as_ref() == bytes
            })
        {
            if cached.digest != expected_hash {
                return Err("Published animation mesh changed; refresh runtime snapshot".into());
            }
            return Ok(Arc::clone(&cached.model));
        }
        let digest = format!("{:x}", Sha256::digest(bytes));
        if digest != expected_hash {
            return Err("Published animation mesh changed; refresh runtime snapshot".into());
        }
        let model = if enabled {
            match cache {
                Some(cache) => cache.model(bytes, expected_hash)?,
                None => Arc::new(crate::static_glb::decode(bytes)?),
            }
        } else {
            Arc::new(crate::static_glb::decode(bytes)?)
        };
        let vertices: usize = model.parts.iter().map(|part| part.vertices.len()).sum();
        let images: usize = model
            .images
            .iter()
            .map(|image| image.as_raw().len())
            .sum::<usize>()
            + model.texture_mips.allocation_bytes();
        if enabled
            && self.models.len() < 128
            && bytes.len() <= MAX_SOURCE_BYTES - self.model_bytes
            && vertices <= 1_000_000 - self.model_vertices
            && images <= MAX_SOURCE_BYTES - self.model_image_bytes
        {
            self.model_bytes += bytes.len();
            self.model_vertices += vertices;
            self.model_image_bytes += images;
            self.models.push(CachedModel {
                bytes: shared.map_or_else(|| Arc::from(bytes), Arc::clone),
                digest,
                model: Arc::clone(&model),
            });
        }
        Ok(model)
    }
    // Exact byte comparison makes reuse independent of paths, mtimes and hash collisions.
    // The caller still reads through FrameReads and verifies files before drawing.
    #[cfg(test)]
    pub fn source(&mut self, bytes: &[u8]) -> Result<Arc<AnimationResource>, String> {
        self.source_inner(bytes, None, None)
    }
    pub fn resident_source(
        &mut self,
        bytes: &[u8],
        cache: &mut ai_game_resources::source_cache::SourceCache<
            crate::content::animation_resource::AnimationResource,
        >,
    ) -> Result<Arc<AnimationResource>, String> {
        self.source_inner(bytes, Some(cache), None)
    }
    pub fn resident_shared_source(
        &mut self,
        bytes: &Arc<[u8]>,
        cache: &mut ai_game_resources::source_cache::SourceCache<
            crate::content::animation_resource::AnimationResource,
        >,
    ) -> Result<Arc<AnimationResource>, String> {
        self.source_inner(bytes, Some(cache), Some(bytes))
    }
    fn source_inner(
        &mut self,
        bytes: &[u8],
        cache: Option<
            &mut ai_game_resources::source_cache::SourceCache<
                crate::content::animation_resource::AnimationResource,
            >,
        >,
        shared: Option<&Arc<[u8]>>,
    ) -> Result<Arc<AnimationResource>, String> {
        #[cfg(test)]
        if !ENABLED.with(|v| v.get()) {
            return AnimationResource::parse(bytes).map(Arc::new);
        }
        if let Some(cached) = self.sources.iter().find(|cached| {
            shared.is_some_and(|value| Arc::ptr_eq(value, &cached.bytes))
                || cached.bytes.as_ref() == bytes
        }) {
            return Ok(Arc::clone(&cached.resource));
        }
        let resource = match cache {
            Some(cache) => cache.source(bytes)?,
            None => Arc::new(AnimationResource::parse(bytes)?),
        };
        if self.sources.len() < 1024 && bytes.len() <= MAX_SOURCE_BYTES - self.source_bytes {
            self.source_bytes += bytes.len();
            self.sources.push(CachedSource {
                bytes: shared.map_or_else(|| Arc::from(bytes), Arc::clone),
                digest: shared
                    .and_then(crate::animation_frame_io::verified_shared_digest)
                    .unwrap_or_else(|| format!("{:x}", Sha256::digest(bytes))),
                resource: Arc::clone(&resource),
            });
        }
        Ok(resource)
    }
    pub fn sample(
        &mut self,
        source: &AnimationResource,
        bytes: &[u8],
        state: &Instance,
        tick: u64,
    ) -> Result<Arc<BTreeMap<String, Pose>>, String> {
        let instance = state;
        let key_cost = crate::render_timeline::sum_scope("animation.pose-clock-key");
        let time = source.morph_clock(instance, tick)?;
        let digest = self
            .sources
            .iter()
            .find(|cached| {
                (cached.bytes.len() == bytes.len() && cached.bytes.as_ptr() == bytes.as_ptr())
                    || cached.bytes.as_ref() == bytes
            })
            .map(|cached| cached.digest.clone())
            .unwrap_or_else(|| format!("{:x}", Sha256::digest(bytes)));
        let key = (
            digest,
            instance.clip_id.clone(),
            if time == 0.0 { 0 } else { time.to_bits() },
        );
        drop(key_cost);
        #[cfg(test)]
        let enabled = ENABLED.with(|v| v.get());
        #[cfg(not(test))]
        let enabled = true;
        if enabled && let Some(poses) = self.values.get(&key) {
            self.reused += 1;
            return Ok(poses.clone());
        }
        let sample_cost = crate::render_timeline::sum_scope("animation.pose-sample");
        let mut poses = Arc::new(source.sample_typed(state, tick)?);
        drop(sample_cost);
        self.sampled += 1;
        // Canonicalize once per sampled pose, not once per material/mesh binding.
        // Preserve exact-content sharing for constant clips at different clocks.
        if enabled {
            let _canonical_cost = crate::render_timeline::sum_scope("animation.pose-canonicalize");
            let mut exact = Vec::new();
            for (id, pose) in poses.iter() {
                exact.extend_from_slice(&(id.len() as u64).to_le_bytes());
                exact.extend_from_slice(id.as_bytes());
                for value in pose
                    .translation
                    .iter()
                    .chain(&pose.rotation)
                    .chain(&pose.scale)
                {
                    exact.extend_from_slice(&value.to_bits().to_le_bytes());
                }
            }
            if let Some(shared) = self.canonical.get(&exact) {
                poses = shared.clone();
            } else {
                let bytes = exact.capacity()
                    + poses
                        .iter()
                        .map(|(id, _)| id.capacity() + 256)
                        .sum::<usize>()
                    + 256;
                if self.canonical.len() < 4096 && bytes <= MAX_SOURCE_BYTES - self.pose_key_bytes {
                    self.pose_key_bytes += bytes;
                    self.canonical.insert(exact, poses.clone());
                }
            }
        }
        // Reuse is optional; pressure falls back to normal sampling without changing output.
        if enabled && self.values.len() < 4096 && self.entries + poses.len() <= 1_000_000 {
            self.entries += poses.len();
            self.values.insert(key, poses.clone());
        }
        Ok(poses)
    }
    pub fn finish(&self) {
        #[cfg(test)]
        LAST_PLAYBACK.with(|v| v.set((self.playback.prepared, self.playback.reused)));
        #[cfg(test)]
        LAST_HIERARCHY.with(|v| v.set((self.hierarchy.evaluated, self.hierarchy.reused)));
        #[cfg(test)]
        LAST.with(|v| v.set((self.sampled, self.reused)));
        #[cfg(test)]
        LAST_SKINS.with(|v| v.set((self.skins.encoded, self.skins.reused)));
    }
}
#[cfg(test)]
thread_local! {
    pub static LAST_PLAYBACK:std::cell::Cell<(usize,usize)>=const{std::cell::Cell::new((0,0))};
    pub static LAST_HIERARCHY:std::cell::Cell<(usize,usize)>=const{std::cell::Cell::new((0,0))};
    pub static ENABLED:std::cell::Cell<bool>=const{std::cell::Cell::new(true)};
    pub static LAST:std::cell::Cell<(usize,usize)>=const{std::cell::Cell::new((0,0))};
    pub static LAST_SKINS:std::cell::Cell<(usize,usize)>=const{std::cell::Cell::new((0,0))};
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    #[ignore = "requires frame batch GLB fixture"]
    fn mesh_reuse_keeps_hash_content_and_budget_checks() {
        let fixture: serde_json::Value = serde_json::from_slice(
            &std::fs::read(std::env::var("AIGAME_FRAME_BATCH_FIXTURE").unwrap()).unwrap(),
        )
        .unwrap();
        let asset = &fixture["snapshot"]["payload"]["drawables"][0]["asset"];
        let bytes = std::fs::read(
            std::path::Path::new(fixture["root"].as_str().unwrap())
                .join(asset["projectPath"].as_str().unwrap()),
        )
        .unwrap();
        let hash = format!("{:x}", Sha256::digest(&bytes));
        let mut frame = FramePoseCache::default();
        let first = frame.model(&bytes, &hash).unwrap();
        assert!(Arc::ptr_eq(&first, &frame.model(&bytes, &hash).unwrap()));
        assert!(frame.model(&bytes, &"0".repeat(64)).is_err());
        assert!(frame.model(&bytes, "INVALID").is_err());
        let mut corrupt = bytes.clone();
        corrupt[0] ^= 1;
        assert!(frame.model(&corrupt, &hash).is_err());
        assert!(
            frame
                .model(&corrupt, &format!("{:x}", Sha256::digest(&corrupt)))
                .is_err()
        );
        let mut next = FramePoseCache::default();
        next.model_bytes = MAX_SOURCE_BYTES;
        assert!(!Arc::ptr_eq(
            &next.model(&bytes, &hash).unwrap(),
            &next.model(&bytes, &hash).unwrap()
        ));
        assert!(next.models.is_empty());
        assert!(!Arc::ptr_eq(
            &first,
            &FramePoseCache::default().model(&bytes, &hash).unwrap()
        ));
    }
    fn bytes(id: &str) -> Vec<u8> {
        serde_json::to_vec(&serde_json::json!({
            "schemaVersion":"1.2.0", "animationId":id, "ticksPerSecond":60,
            "nodes":[], "skeletons":[], "skins":[],
            "clips":[{"id":"clip:idle","durationTicks":60,"tracks":[]}]
        }))
        .unwrap()
    }
    #[test]
    fn source_reuse_is_exact_bounded_and_frame_local() {
        let mut frame = FramePoseCache::default();
        let a = bytes("animation:a");
        let first = frame.source(&a).unwrap();
        assert!(Arc::ptr_eq(&first, &frame.source(&a).unwrap()));
        let second = frame.source(&bytes("animation:b")).unwrap();
        assert!(!Arc::ptr_eq(&first, &second));
        assert!(frame.source(b"{}").is_err());
        assert_eq!(frame.sources.len(), 2);
        let mut next = FramePoseCache::default();
        assert!(!Arc::ptr_eq(&first, &next.source(&a).unwrap()));
        next.source_bytes = MAX_SOURCE_BYTES;
        let c = bytes("animation:c");
        assert!(!Arc::ptr_eq(
            &next.source(&c).unwrap(),
            &next.source(&c).unwrap()
        ));
        assert_eq!(next.sources.len(), 1);
    }
    #[test]
    fn source_reuse_keeps_instance_validation_before_pose_lookup() {
        let mut frame = FramePoseCache::default();
        let bytes = bytes("animation:a");
        let source = frame.source(&bytes).unwrap();
        let mut state = serde_json::json!({"schemaVersion":"1.0.0",
            "instanceId":"animation-instance:a", "animationId":"animation:a",
            "clipId":"clip:idle", "simulationTicksPerSecond":60,"anchorTick":0,
            "positionTick":0,"speed":{"numerator":1,"denominator":1},
            "playing":true,"loop":true});
        frame
            .sample(
                &source,
                &bytes,
                &serde_json::from_value(state.clone()).unwrap(),
                2,
            )
            .unwrap();
        frame
            .sample(
                &source,
                &bytes,
                &serde_json::from_value(state.clone()).unwrap(),
                2,
            )
            .unwrap();
        assert_eq!((frame.sampled, frame.reused), (1, 1));
        let a = frame
            .sample(
                &source,
                &bytes,
                &serde_json::from_value(state.clone()).unwrap(),
                2,
            )
            .unwrap();
        let b = frame
            .sample(
                &source,
                &bytes,
                &serde_json::from_value(state.clone()).unwrap(),
                3,
            )
            .unwrap();
        assert!(
            Arc::ptr_eq(&a, &b),
            "constant poses share identity across distinct clocks"
        );
        state["animationId"] = "animation:wrong".into();
        assert!(
            frame
                .sample(
                    &source,
                    &bytes,
                    &serde_json::from_value(state.clone()).unwrap(),
                    2
                )
                .is_err()
        );
    }
}
