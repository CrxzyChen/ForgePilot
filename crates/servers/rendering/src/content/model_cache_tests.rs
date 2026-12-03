use super::cache_adapters::allocation_bytes;
use super::static_glb::StaticModel;
use sha2::{Digest, Sha256};
use std::sync::Arc;
type ModelCache = ai_game_resources::model_cache::ModelCache<StaticModel>;
const MAX_ENTRIES: usize = 64;
const MAX_SOURCE_BYTES: usize = 64 * 1024 * 1024;
const MAX_DECODED_BYTES: usize = 128 * 1024 * 1024;
mod tests {
    use super::*;
    fn digest(bytes: &[u8]) -> String {
        format!("{:x}", Sha256::digest(bytes))
    }
    fn variant(bytes: &[u8], index: usize) -> Vec<u8> {
        let length = u32::from_le_bytes(bytes[12..16].try_into().unwrap()) as usize;
        let mut json: serde_json::Value = serde_json::from_slice(&bytes[20..20 + length]).unwrap();
        json["asset"]["extras"] = serde_json::json!({"cacheFixture": index});
        let mut json = serde_json::to_vec(&json).unwrap();
        while json.len() % 4 != 0 {
            json.push(b' ');
        }
        let mut result = bytes[..12].to_vec();
        result.extend_from_slice(&(json.len() as u32).to_le_bytes());
        result.extend_from_slice(&bytes[16..20]);
        result.extend_from_slice(&json);
        result.extend_from_slice(&bytes[20 + length..]);
        let total = result.len() as u32;
        result[8..12].copy_from_slice(&total.to_le_bytes());
        result
    }
    #[test]
    #[ignore = "requires neutral GLB fixture"]
    fn animation_model_cache_hash_capacity_and_release() {
        let root =
            std::path::PathBuf::from(std::env::var("AIGAME_ANIMATION_SOURCE_FIXTURE").unwrap());
        let bytes = std::fs::read(root.join("part-0.glb")).unwrap();
        let hash = digest(&bytes);
        let mut cache = ModelCache::default();
        let first = cache.model(&bytes, &hash).unwrap();
        let weak = Arc::downgrade(&first);
        for _ in 0..8 {
            cache.begin_frame();
            assert!(Arc::ptr_eq(&first, &cache.model(&bytes, &hash).unwrap()));
            cache.end_frame();
        }
        assert_eq!((cache.decodes, cache.hits), (1, 8));
        assert!(cache.model(&bytes, &"0".repeat(64)).is_err());
        assert!(cache.model(&bytes, "INVALID").is_err());
        let mut corrupt = bytes.clone();
        corrupt[0] ^= 1;
        assert!(cache.model(&corrupt, &hash).is_err());
        assert!(cache.model(&corrupt, &digest(&corrupt)).is_err());
        for index in 0..MAX_ENTRIES - 1 {
            let other = variant(&bytes, index);
            cache.model(&other, &digest(&other)).unwrap();
        }
        assert_eq!(cache.retained().0, MAX_ENTRIES);
        let extra = variant(&bytes, MAX_ENTRIES);
        assert!(!Arc::ptr_eq(
            &cache.model(&extra, &digest(&extra)).unwrap(),
            &cache.model(&extra, &digest(&extra)).unwrap()
        ));
        assert_eq!(cache.skipped, 2);
        cache.begin_frame();
        cache.model(&extra, &digest(&extra)).unwrap();
        cache.end_frame();
        assert_eq!(cache.retained().0, 1);
        drop(first);
        assert!(weak.upgrade().is_none());
        cache.clear();
        assert_eq!(cache.retained(), (0, 0, 0));
        // Exercise the same admission rules at the exact size of one real asset.
        for source_limited in [true, false] {
            let mut cache = ModelCache::default();
            let decoded = crate::static_glb::decode(&bytes).unwrap();
            if source_limited {
                cache.set_source_limit(bytes.len());
            } else {
                cache.set_decoded_limit(allocation_bytes(&decoded));
            }
            cache.model(&bytes, &hash).unwrap();
            cache.model(&extra, &digest(&extra)).unwrap();
            assert_eq!(cache.retained().0, 1);
            assert_eq!(cache.skipped, 1);
            assert!(cache.retained().1 <= cache.limits().0);
            assert!(cache.retained().2 <= cache.limits().1);
            cache.clear();
            assert_eq!(cache.retained(), (0, 0, 0));
        }
    }
}
