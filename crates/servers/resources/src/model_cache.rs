//! Immutable decoded CPU content, validated by exact bytes and content hash.
pub trait Decode: Sized {
    const CHANGED_ERROR: &'static str;
    fn validate_hash(expected: &str) -> Result<(), String>;
    fn decode(bytes: &[u8]) -> Result<Self, String>;
    fn allocation_bytes(&self) -> usize;
}
use sha2::{Digest, Sha256};
use std::sync::Arc;

const MAX_ENTRIES: usize = 64;
const MAX_SOURCE_BYTES: usize = 64 * 1024 * 1024;
const MAX_DECODED_BYTES: usize = 128 * 1024 * 1024;

#[derive(Debug)]
struct Entry<T> {
    bytes: Box<[u8]>,
    digest: String,
    model: Arc<T>,
    decoded_bytes: usize,
    used: bool,
}
#[derive(Debug)]
pub struct ModelCache<T> {
    entries: Vec<Entry<T>>,
    source_bytes: usize,
    decoded_bytes: usize,
    pub decodes: u64,
    pub hits: u64,
    pub evictions: u64,
    pub skipped: u64,
    source_limit: usize,
    decoded_limit: usize,
}
impl<T> Default for ModelCache<T> {
    fn default() -> Self {
        Self {
            entries: Vec::new(),
            source_bytes: 0,
            decoded_bytes: 0,
            decodes: 0,
            hits: 0,
            evictions: 0,
            skipped: 0,
            source_limit: MAX_SOURCE_BYTES,
            decoded_limit: MAX_DECODED_BYTES,
        }
    }
}

impl<T: Decode> ModelCache<T> {
    #[cfg(any(test, feature = "inspection"))]
    pub fn limits(&self) -> (usize, usize) {
        (self.source_limit, self.decoded_limit)
    }
    #[cfg(any(test, feature = "inspection"))]
    pub fn set_source_limit(&mut self, bytes: usize) {
        self.source_limit = bytes;
    }
    #[cfg(any(test, feature = "inspection"))]
    pub fn set_decoded_limit(&mut self, bytes: usize) {
        self.decoded_limit = bytes;
    }

    #[cfg(any(test, feature = "inspection"))]
    pub fn weak_owners(&self) -> Vec<std::sync::Weak<T>> {
        self.entries
            .iter()
            .map(|entry| Arc::downgrade(&entry.model))
            .collect()
    }
    pub fn begin_frame(&mut self) {
        for entry in &mut self.entries {
            entry.used = false;
        }
    }
    pub fn model(&mut self, bytes: &[u8], expected: &str) -> Result<Arc<T>, String> {
        T::validate_hash(expected)?;
        if let Some(entry) = self
            .entries
            .iter_mut()
            .find(|entry| entry.bytes.as_ref() == bytes)
        {
            if entry.digest != expected {
                return Err(T::CHANGED_ERROR.into());
            }
            entry.used = true;
            self.hits += 1;
            return Ok(Arc::clone(&entry.model));
        }
        let digest = format!("{:x}", Sha256::digest(bytes));
        if digest != expected {
            return Err(T::CHANGED_ERROR.into());
        }
        self.decodes += 1;
        let model = Arc::new(T::decode(bytes)?);
        let decoded_bytes = model.allocation_bytes();
        if bytes.len() > self.source_limit || decoded_bytes > self.decoded_limit {
            self.skipped += 1;
            return Ok(model);
        }
        while self.entries.len() >= MAX_ENTRIES
            || bytes.len() > self.source_limit - self.source_bytes
            || decoded_bytes > self.decoded_limit - self.decoded_bytes
        {
            let Some(index) = self.entries.iter().position(|entry| !entry.used) else {
                self.skipped += 1;
                return Ok(model);
            };
            let entry = self.entries.remove(index);
            self.source_bytes -= entry.bytes.len();
            self.decoded_bytes -= entry.decoded_bytes;
            self.evictions += 1;
        }
        self.source_bytes += bytes.len();
        self.decoded_bytes += decoded_bytes;
        self.entries.push(Entry {
            bytes: bytes.into(),
            digest,
            model: Arc::clone(&model),
            decoded_bytes,
            used: true,
        });
        Ok(model)
    }
    pub fn end_frame(&mut self) {
        self.entries.retain(|entry| {
            if !entry.used {
                self.source_bytes -= entry.bytes.len();
                self.decoded_bytes -= entry.decoded_bytes;
                self.evictions += 1;
            }
            entry.used
        });
    }
    pub fn clear(&mut self) {
        self.evictions += self.entries.len() as u64;
        self.entries.clear();
        self.source_bytes = 0;
        self.decoded_bytes = 0;
    }
    #[cfg(any(test, feature = "inspection"))]
    pub fn retained(&self) -> (usize, usize, usize) {
        (self.entries.len(), self.source_bytes, self.decoded_bytes)
    }
}
