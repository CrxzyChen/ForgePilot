//! Bounded read reuse for one synchronous render preparation only.
//! All admitted dependencies are reread with normal path checks before drawing.
//! Content reuse may spill to length/hash records; integrity checks never spill out.
#[cfg(test)]
#[path = "animation_frame_hash_test.rs"]
mod hash_tests;
#[cfg(test)]
#[path = "animation_frame_io_pressure_test.rs"]
mod pressure_tests;
use sha2::{Digest, Sha256};
use std::{
    cell::RefCell,
    collections::BTreeMap,
    path::{Path, PathBuf},
    sync::Arc,
};

const MAX_BYTES: usize = 64 * 1024 * 1024;
const MAX_FILES: usize = 1024;
const DEPENDENCY_BUDGET: &str = "ANIMATION_FRAME_DEPENDENCY_BUDGET_EXCEEDED";
const CHANGED: &str = "Animation dependency changed during frame preparation";
fn fingerprint(bytes: &[u8]) -> [u8; 32] {
    #[cfg(test)]
    VERIFIED_DIGESTS.with(|count| count.set(count.get() + 1));
    Sha256::digest(bytes).into()
}
#[derive(Clone)]
enum Entry {
    Content {
        bytes: Arc<[u8]>,
        digest: Option<[u8; 32]>,
    },
    Fingerprint {
        len: usize,
        digest: [u8; 32],
    },
}
impl Entry {
    fn len(&self) -> usize {
        match self {
            Self::Content { bytes, .. } => bytes.len(),
            Self::Fingerprint { len, .. } => *len,
        }
    }
    fn matches(&self, bytes: &[u8]) -> bool {
        match self {
            Self::Content {
                bytes: original, ..
            } => original.as_ref() == bytes,
            Self::Fingerprint { len, digest } => {
                *len == bytes.len() && *digest == fingerprint(bytes)
            }
        }
    }
}
#[derive(Default)]
struct Cache {
    files: BTreeMap<(PathBuf, String), Entry>,
    bytes: usize,
    error: Option<&'static str>,
    work: Work,
}
#[derive(Clone, Copy, Debug, Default, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Work {
    pub physical_reads: u64,
    pub physical_bytes: u64,
    pub frame_cache_copy_bytes: u64,
}
impl Work {
    pub fn add(&mut self, value: Self) {
        self.physical_reads += value.physical_reads;
        self.physical_bytes += value.physical_bytes;
        self.frame_cache_copy_bytes += value.frame_cache_copy_bytes;
    }
}
pub fn record_physical_read(bytes: usize) {
    CACHE.with(|slot| {
        if let Some(cache) = slot.borrow_mut().as_mut() {
            cache.work.physical_reads += 1;
            cache.work.physical_bytes += bytes as u64;
        }
    });
}
thread_local! { static CACHE: RefCell<Option<Cache>> = const { RefCell::new(None) }; }

pub struct FrameReads;
impl FrameReads {
    pub fn begin() -> Result<Self, String> {
        CACHE.with(|slot| {
            let mut cache = slot.borrow_mut();
            if cache.is_some() {
                return Err("Nested animation frame reads".into());
            }
            *cache = Some(Cache::default());
            Ok(Self)
        })
    }
    pub fn verify(self) -> Result<Work, String> {
        let cache = CACHE
            .with(|slot| slot.borrow_mut().take())
            .ok_or("Missing frame reads")?;
        if let Some(error) = cache.error {
            return Err(error.into());
        }
        let mut work = cache.work;
        for ((root, path), entry) in cache.files {
            let current = crate::animation_snapshot::read_uncached(&root, &path, entry.len())?;
            work.physical_reads += 1;
            work.physical_bytes += current.len() as u64;
            if !entry.matches(&current) {
                return Err(CHANGED.into());
            }
        }
        Ok(work)
    }
}
impl Drop for FrameReads {
    fn drop(&mut self) {
        CACHE.with(|slot| *slot.borrow_mut() = None);
    }
}

#[cfg(test)]
thread_local! { pub static ENABLED: std::cell::Cell<bool> = const { std::cell::Cell::new(true) }; }

pub fn read(root: &Path, path: &str, limit: usize) -> Result<Vec<u8>, String> {
    let bytes = read_shared(root, path, limit)?;
    record_cache_copy(bytes.len());
    Ok(bytes.to_vec())
}
fn record_cache_copy(bytes: usize) {
    CACHE.with(|slot| {
        if let Some(cache) = slot.borrow_mut().as_mut() {
            cache.work.frame_cache_copy_bytes += bytes as u64;
        }
    });
}
fn shared_bytes(bytes: Vec<u8>) -> Arc<[u8]> {
    record_cache_copy(bytes.len());
    Arc::from(bytes)
}
pub fn read_shared(root: &Path, path: &str, limit: usize) -> Result<Arc<[u8]>, String> {
    #[cfg(test)]
    let reuse = ENABLED.with(|v| v.get());
    #[cfg(not(test))]
    let reuse = true;
    let key = (root.to_path_buf(), path.to_owned());
    let existing = CACHE.with(|slot| -> Result<Option<Entry>, String> {
        let mut slot = slot.borrow_mut();
        let Some(cache) = slot.as_mut() else {
            return Ok(None);
        };
        if let Some(error) = cache.error {
            return Err(error.into());
        }
        if let Some(entry) = cache.files.get(&key) {
            return Ok(Some(entry.clone()));
        }
        // Refuse before reading: returning bytes here would admit an untracked dependency.
        if cache.files.len() >= MAX_FILES {
            cache.error = Some(DEPENDENCY_BUDGET);
            return Err(DEPENDENCY_BUDGET.into());
        }
        Ok(None)
    })?;
    if let Some(entry) = existing {
        if entry.len() > limit {
            return Err("Snapshot file budget/type".into());
        }
        if reuse && let Entry::Content { bytes, .. } = entry {
            return Ok(bytes);
        }
        let bytes = crate::animation_snapshot::read_uncached(root, path, limit)?;
        if !entry.matches(&bytes) {
            return Err(CHANGED.into());
        }
        return Ok(shared_bytes(bytes));
    }
    let bytes = shared_bytes(crate::animation_snapshot::read_uncached(root, path, limit)?);
    CACHE.with(|slot| {
        if let Some(cache) = slot.borrow_mut().as_mut() {
            let entry = if reuse && bytes.len() <= MAX_BYTES - cache.bytes {
                cache.bytes += bytes.len();
                Entry::Content {
                    bytes: Arc::clone(&bytes),
                    digest: None,
                }
            } else {
                Entry::Fingerprint {
                    len: bytes.len(),
                    digest: fingerprint(&bytes),
                }
            };
            cache.files.insert(key, entry);
        }
    });
    Ok(bytes)
}

#[cfg(test)]
thread_local! { pub static VERIFIED_DIGESTS: std::cell::Cell<usize> = const { std::cell::Cell::new(0) }; }

/// A digest may be reused only for the exact immutable allocation actually
/// fingerprinted by this active frame. Path or declared hash alone is insufficient.
pub fn verified_shared_digest(bytes: &Arc<[u8]>) -> Option<String> {
    CACHE.with(|slot| {
        let cache = slot.borrow();
        let cache = cache.as_ref()?;
        cache.files.values().find_map(|entry| match entry {
            Entry::Content {
                bytes: admitted,
                digest: Some(digest),
            } if Arc::ptr_eq(bytes, admitted) => {
                Some(digest.iter().map(|byte| format!("{byte:02x}")).collect())
            }
            _ => None,
        })
    })
}

/// Uses only a dependency admitted by read above. Entries never change within a
/// frame; pressure-mode reads compare their bytes before reaching this lookup.
pub fn read_verified(
    root: &Path,
    path: &str,
    expected: &str,
    limit: usize,
) -> Result<Vec<u8>, String> {
    let bytes = read_verified_shared(root, path, expected, limit)?;
    record_cache_copy(bytes.len());
    Ok(bytes.to_vec())
}
pub fn read_verified_shared(
    root: &Path,
    path: &str,
    expected: &str,
    limit: usize,
) -> Result<Arc<[u8]>, String> {
    let bytes = read_shared(root, path, limit)?;
    let key = (root.to_path_buf(), path.to_owned());
    let digest = CACHE.with(|slot| {
        let mut slot = slot.borrow_mut();
        let entry = slot.as_mut().and_then(|cache| cache.files.get_mut(&key));
        match entry {
            Some(Entry::Fingerprint { digest, .. }) => *digest,
            Some(Entry::Content {
                digest: Some(digest),
                ..
            }) => *digest,
            entry => {
                let digest = fingerprint(&bytes);
                if let Some(Entry::Content { digest: cached, .. }) = entry {
                    *cached = Some(digest);
                }
                digest
            }
        }
    });
    let actual: String = digest.iter().map(|byte| format!("{byte:02x}")).collect();
    if actual != expected {
        return Err("Published animation mesh changed; refresh runtime snapshot".into());
    }
    Ok(bytes)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn shared_frame_bytes_preserve_detachment_limits_hashes_and_integrity() {
        let root =
            std::env::temp_dir().join(format!("animation-shared-bytes-{}", std::process::id()));
        std::fs::create_dir_all(&root).unwrap();
        std::fs::write(root.join("bytes.bin"), b"first").unwrap();
        let hash = format!("{:x}", Sha256::digest(b"first"));
        let frame = FrameReads::begin().unwrap();
        let first = read_verified_shared(&root, "bytes.bin", &hash, 5).unwrap();
        for _ in 0..128 {
            assert!(Arc::ptr_eq(
                &first,
                &read_verified_shared(&root, "bytes.bin", &hash, 5).unwrap()
            ));
        }
        assert!(read_shared(&root, "bytes.bin", 4).is_err());
        assert!(read_verified_shared(&root, "bytes.bin", &"0".repeat(64), 5).is_err());
        let mut detached = read(&root, "bytes.bin", 5).unwrap();
        detached[0] = b'x';
        assert_eq!(first.as_ref(), b"first");
        let work = frame.verify().unwrap();
        assert_eq!(work.physical_reads, 2);
        assert_eq!(work.physical_bytes, 10);
        assert_eq!(work.frame_cache_copy_bytes, 10); // One cold Arc conversion and one detached Vec.
        let frame = FrameReads::begin().unwrap();
        let next = read_shared(&root, "bytes.bin", 5).unwrap();
        assert!(!Arc::ptr_eq(&first, &next));
        std::fs::write(root.join("bytes.bin"), b"other").unwrap();
        assert!(frame.verify().is_err());
        assert_eq!(next.as_ref(), b"first");
        let frame = FrameReads::begin().unwrap();
        assert!(read_verified_shared(&root, "bytes.bin", &hash, 5).is_err());
        drop(frame);
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn frame_reads_preserve_limits_revisions_and_cleanup() {
        let root = std::env::temp_dir().join(format!(
            "animation-frame-io-{}",
            format!(
                "{}-{}",
                std::process::id(),
                std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .unwrap()
                    .as_nanos()
            )
        ));
        std::fs::create_dir_all(root.join("other")).unwrap();
        std::fs::write(root.join("source.json"), b"first").unwrap();
        std::fs::write(root.join("other/source.json"), b"other").unwrap();
        let frame = FrameReads::begin().unwrap();
        assert!(FrameReads::begin().is_err());
        assert_eq!(read(&root, "source.json", 5).unwrap(), b"first");
        assert!(read(&root, "source.json", 4).is_err());
        assert_eq!(
            read(&root.join("other"), "source.json", 5).unwrap(),
            b"other"
        );
        assert!(read(&root, "../source.json", 100).is_err());
        std::fs::write(root.join("source.json"), b"later").unwrap();
        assert_eq!(read(&root, "source.json", 5).unwrap(), b"first");
        assert!(frame.verify().is_err());
        let frame = FrameReads::begin().unwrap();
        assert_eq!(read(&root, "source.json", 5).unwrap(), b"later");
        frame.verify().unwrap();
        let frame = FrameReads::begin().unwrap();
        read(&root, "source.json", 5).unwrap();
        drop(frame);
        assert!(CACHE.with(|slot| slot.borrow().is_none()));
        let frame = FrameReads::begin().unwrap();
        CACHE.with(|slot| slot.borrow_mut().as_mut().unwrap().bytes = MAX_BYTES);
        assert_eq!(read(&root, "source.json", 5).unwrap(), b"later");
        std::fs::write(root.join("source.json"), b"final").unwrap();
        assert!(read(&root, "source.json", 5).is_err());
        assert_eq!(
            CACHE.with(|slot| slot.borrow().as_ref().unwrap().files.len()),
            1
        );
        assert!(frame.verify().is_err());
        // Disabling reuse for a reference render must not disable integrity checks.
        ENABLED.with(|v| v.set(false));
        let frame = FrameReads::begin().unwrap();
        assert_eq!(read(&root, "source.json", 5).unwrap(), b"final");
        assert_eq!(CACHE.with(|slot| slot.borrow().as_ref().unwrap().bytes), 0);
        std::fs::write(root.join("source.json"), b"again").unwrap();
        let repeated = read(&root, "source.json", 5);
        let verified = frame.verify();
        ENABLED.with(|v| v.set(true));
        assert!(repeated.is_err() && verified.is_err());
        std::fs::remove_dir_all(root).unwrap();
    }
}
