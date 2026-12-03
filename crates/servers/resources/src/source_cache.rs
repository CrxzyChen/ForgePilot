//! Immutable parsed CPU content with exact-byte identity and bounded retention.
pub trait Parse: Sized {
    fn parse(bytes: &[u8]) -> Result<Self, String>;
}
use std::sync::Arc;

const MAX_ENTRIES: usize = 16;
const MAX_BYTES: usize = 16 * 1024 * 1024;
struct Entry<T> {
    bytes: Box<[u8]>,
    resource: Arc<T>,
    used: bool,
}
pub struct SourceCache<T> {
    entries: Vec<Entry<T>>,
    bytes: usize,
    pub parses: u64,
    pub hits: u64,
    pub evictions: u64,
    pub skipped: u64,
}
impl<T> std::fmt::Debug for SourceCache<T> {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("SourceCache")
            .field("entries", &self.entries.len())
            .field("source_bytes", &self.bytes)
            .field("parses", &self.parses)
            .field("hits", &self.hits)
            .finish()
    }
}
impl<T: Parse> SourceCache<T> {
    #[cfg(any(test, feature = "inspection"))]
    pub fn retained(&self) -> (usize, usize) {
        (self.entries.len(), self.bytes)
    }
    #[cfg(any(test, feature = "inspection"))]
    pub fn weak_owners(&self) -> Vec<std::sync::Weak<T>> {
        self.entries
            .iter()
            .map(|entry| Arc::downgrade(&entry.resource))
            .collect()
    }
    pub fn begin_frame(&mut self) {
        for entry in &mut self.entries {
            entry.used = false;
        }
    }
    pub fn source(&mut self, bytes: &[u8]) -> Result<Arc<T>, String> {
        if let Some(entry) = self
            .entries
            .iter_mut()
            .find(|entry| entry.bytes.as_ref() == bytes)
        {
            entry.used = true;
            self.hits += 1;
            return Ok(Arc::clone(&entry.resource));
        }
        self.parses += 1;
        let resource = Arc::new(T::parse(bytes)?);
        // Admission never changes parsing, validation or the caller's output.
        while self.entries.len() >= MAX_ENTRIES || bytes.len() > MAX_BYTES - self.bytes {
            let Some(index) = self.entries.iter().position(|entry| !entry.used) else {
                self.skipped += 1;
                return Ok(resource);
            };
            self.bytes -= self.entries.remove(index).bytes.len();
            self.evictions += 1;
        }
        self.bytes += bytes.len();
        self.entries.push(Entry {
            bytes: bytes.into(),
            resource: Arc::clone(&resource),
            used: true,
        });
        Ok(resource)
    }
    pub fn end_frame(&mut self) {
        self.entries.retain(|entry| {
            if !entry.used {
                self.bytes -= entry.bytes.len();
                self.evictions += 1;
            }
            entry.used
        });
    }
    pub fn clear(&mut self) {
        self.evictions += self.entries.len() as u64;
        self.entries.clear();
        self.bytes = 0;
    }
}

impl<T> Default for SourceCache<T> {
    fn default() -> Self {
        Self {
            entries: Vec::new(),
            bytes: 0,
            parses: 0,
            hits: 0,
            evictions: 0,
            skipped: 0,
        }
    }
}
