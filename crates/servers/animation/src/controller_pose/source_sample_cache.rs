//! Disposable, source-local exact samples. Never retains actor or world state.
use crate::{animation_hierarchy::Pose, animation_instance::AdmittedClip};
use std::{
    collections::{BTreeMap, VecDeque},
    sync::Mutex,
};
const MAX_ENTRIES: usize = 32;
const MAX_BYTES: usize = 256 * 1024;
const CONTAINER_BYTES: usize = 4096;
#[derive(Debug)]
struct Entry {
    clip: String,
    phase: u64,
    poses: BTreeMap<String, Pose>,
    bytes: usize,
}
#[derive(Debug, Default)]
struct Cache {
    entries: VecDeque<Entry>,
    bytes: usize,
}
#[derive(Debug, Default)]
pub(super) struct SourceSampleCache(Mutex<Cache>);
fn charge(id: &str, poses: &BTreeMap<String, Pose>) -> Option<usize> {
    let mut bytes = 256usize.checked_add(id.len())?;
    for name in poses.keys() {
        bytes = bytes
            .checked_add(name.len())?
            .checked_add(std::mem::size_of::<String>())?
            .checked_add(std::mem::size_of::<Pose>())?
            .checked_add(256)?;
    }
    Some(bytes)
}
impl SourceSampleCache {
    pub(super) fn sample(
        &self,
        id: &str,
        clip: &AdmittedClip,
        local: f64,
    ) -> Result<BTreeMap<String, Pose>, String> {
        // Validate even on hits. Caller already validated absolute phase and source clip identity.
        if !local.is_finite() || local < 0.0 || local > clip.duration_ticks {
            return Err("Invalid source sample tick".into());
        }
        let key = local.to_bits();
        {
            let cache = self
                .0
                .lock()
                .map_err(|_| "Controller source sample cache poisoned")?;
            if let Some(entry) = cache
                .entries
                .iter()
                .find(|e| e.phase == key && e.clip == id)
            {
                return Ok(entry.poses.clone());
            }
        }
        let poses = clip.sample(local)?.1;
        if let Some(bytes) = charge(id, &poses).filter(|b| *b <= MAX_BYTES - CONTAINER_BYTES) {
            let mut cache = self
                .0
                .lock()
                .map_err(|_| "Controller source sample cache poisoned")?;
            // Concurrent misses may have already installed this exact immutable sample.
            if !cache.entries.iter().any(|e| e.phase == key && e.clip == id) {
                while cache.entries.len() >= MAX_ENTRIES
                    || cache.bytes > MAX_BYTES - CONTAINER_BYTES - bytes
                {
                    let old = cache
                        .entries
                        .pop_front()
                        .expect("nonempty over-budget sample cache");
                    cache.bytes -= old.bytes;
                }
                cache.entries.push_back(Entry {
                    clip: id.into(),
                    phase: key,
                    poses: poses.clone(),
                    bytes,
                });
                cache.bytes += bytes;
            }
        }
        Ok(poses)
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        animation_hierarchy::Node,
        animation_instance::{Clip, sample_clip_at},
    };
    use serde_json::json;
    fn raw(offset: f64) -> Clip {
        serde_json::from_value(json!({"id":"clip:idle","durationTicks":59,"tracks":[{"id":"track:root","target":{"kind":"bone","id":"bone:root"},"path":"translation","interpolation":"LINEAR","keys":(0..60).map(|i|json!({"id":format!("key:{i}"),"tick":i,"value":[offset+i as f64*0.125,0,-0.0]})).collect::<Vec<_>>()}]})).unwrap()
    }
    fn bones() -> Vec<Node> {
        vec![serde_json::from_value(json!({"id":"bone:root","parentId":null,"pose":{"translation":[0,0,0],"rotation":[0,0,0,1],"scale":[1,1,1]}})).unwrap()]
    }
    fn bits(p: &Pose) -> Vec<u64> {
        p.translation
            .iter()
            .chain(&p.rotation)
            .chain(&p.scale)
            .map(|x| x.to_bits())
            .collect()
    }
    #[test]
    fn exact_original_samples_hits_signed_zero_and_owned_outputs() {
        let b = bones();
        let original = raw(0.0);
        let clip = AdmittedClip::new(raw(0.0), &[], &b).unwrap();
        let cache = SourceSampleCache::default();
        for tick in [-0.0, 0.0]
            .into_iter()
            .chain((0..=236).map(|i| i as f64 * 0.25))
        {
            let expected = sample_clip_at(&original, &[], &b, tick).unwrap().1;
            for _ in 0..3 {
                let mut actual = cache.sample("clip:idle", &clip, tick).unwrap();
                assert_eq!(bits(&actual["bone:root"]), bits(&expected["bone:root"]));
                actual.get_mut("bone:root").unwrap().translation = [999.0; 3];
            }
            let guard = cache.0.lock().unwrap();
            assert!(guard.entries.len() <= MAX_ENTRIES);
            assert!(guard.bytes + CONTAINER_BYTES <= MAX_BYTES);
        }
        let fresh = SourceSampleCache::default();
        fresh.sample("clip:idle", &clip, -0.0).unwrap();
        fresh.sample("clip:idle", &clip, 0.0).unwrap();
        assert_eq!(fresh.0.lock().unwrap().entries.len(), 2);
        for bad in [-1.0, 60.0, f64::NAN, f64::INFINITY] {
            assert_eq!(
                cache.sample("clip:idle", &clip, bad).unwrap_err(),
                clip.sample(bad).unwrap_err()
            );
        }
    }
    #[test]
    fn source_clip_separation_eviction_large_fallback_and_poison_rejection() {
        fn thread_safe<T: Send + Sync>() {}
        thread_safe::<SourceSampleCache>();
        let b = bones();
        let a = AdmittedClip::new(raw(0.0), &[], &b).unwrap();
        let other = AdmittedClip::new(raw(100.0), &[], &b).unwrap();
        let cache = SourceSampleCache::default();
        assert_ne!(
            bits(&cache.sample("clip:idle", &a, 1.0).unwrap()["bone:root"]),
            bits(&cache.sample("clip:walk", &other, 1.0).unwrap()["bone:root"])
        );
        let fresh = SourceSampleCache::default();
        assert_eq!(
            bits(&fresh.sample("clip:idle", &other, 1.0).unwrap()["bone:root"]),
            bits(&other.sample(1.0).unwrap().1["bone:root"])
        );
        for i in 0..40 {
            cache.sample("clip:idle", &a, i as f64).unwrap();
        }
        assert_eq!(cache.0.lock().unwrap().entries.len(), 32);
        assert!(
            !cache
                .0
                .lock()
                .unwrap()
                .entries
                .iter()
                .any(|e| e.phase == 0.0f64.to_bits())
        );
        let mut large = b.clone();
        for i in 0..1000 {
            let mut n = b[0].clone();
            n.id = format!("bone:other-{i}");
            large.push(n);
        }
        let large = AdmittedClip::new(raw(0.0), &[], &large).unwrap();
        let fallback = SourceSampleCache::default();
        assert_eq!(
            fallback.sample("clip:idle", &large, 1.0).unwrap().len(),
            1001
        );
        assert!(fallback.0.lock().unwrap().entries.is_empty());
        let poison = SourceSampleCache::default();
        let _ = std::panic::catch_unwind(|| {
            let _guard = poison.0.lock().unwrap();
            panic!("test poison");
        });
        assert_eq!(
            poison.sample("clip:idle", &a, 1.0).unwrap_err(),
            "Controller source sample cache poisoned"
        );
    }
    #[test]
    fn late_cubic_overflow_never_cached() {
        let clip:Clip=serde_json::from_value(json!({"id":"clip:idle","durationTicks":8,"tracks":[{"id":"track:root","target":{"kind":"bone","id":"bone:root"},"path":"translation","interpolation":"CUBICSPLINE","keys":[{"id":"key:a","tick":0,"value":[0,0,0],"inTangent":[0,0,0],"outTangent":[1.7e308,0,0]},{"id":"key:b","tick":8,"value":[0,0,0],"inTangent":[-1.7e308,0,0],"outTangent":[0,0,0]}]}]})).unwrap();
        let admitted = AdmittedClip::new(clip, &[], &bones()).unwrap();
        let cache = SourceSampleCache::default();
        for _ in 0..2 {
            assert_eq!(
                cache.sample("clip:idle", &admitted, 4.0).unwrap_err(),
                admitted.sample(4.0).unwrap_err()
            );
        }
        assert!(cache.0.lock().unwrap().entries.is_empty());
    }
    #[test]
    fn dense_source_byte_eviction_and_concurrent_identical_misses_are_bounded() {
        let b = bones();
        let mut dense = b.clone();
        for i in 0..143 {
            let mut n = b[0].clone();
            n.id = format!("node:other-{i}");
            dense.push(n);
        }
        let clip = AdmittedClip::new(raw(0.0), &[], &dense).unwrap();
        let cache = SourceSampleCache::default();
        for i in 0..40 {
            cache.sample("clip:idle", &clip, i as f64).unwrap();
        }
        {
            let g = cache.0.lock().unwrap();
            assert!(g.entries.len() < 32);
            assert!(g.bytes + CONTAINER_BYTES <= MAX_BYTES);
            assert_eq!(g.bytes, g.entries.iter().map(|e| e.bytes).sum::<usize>());
        }
        let cache = SourceSampleCache::default();
        std::thread::scope(|scope| {
            for _ in 0..8 {
                let cache = &cache;
                let clip = &clip;
                scope.spawn(move || {
                    for _ in 0..40 {
                        let p = cache.sample("clip:idle", clip, 10.25).unwrap();
                        assert_eq!(
                            bits(&p["bone:root"]),
                            bits(&clip.sample(10.25).unwrap().1["bone:root"])
                        );
                    }
                });
            }
        });
        let g = cache.0.lock().unwrap();
        assert_eq!(g.entries.len(), 1);
        assert!(g.bytes + CONTAINER_BYTES <= MAX_BYTES);
    }
}
