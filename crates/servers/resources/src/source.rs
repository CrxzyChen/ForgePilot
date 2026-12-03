//! CPU byte admission over a Host-selected provider. No OS handles or domain decode.
use ai_game_platform_api::files::Files;
pub use ai_game_platform_api::files::{Metadata, ReadStream};
use sha2::{Digest, Sha256};
use std::io::{self, Read};

#[derive(Debug)]
pub enum Error {
    Io(io::Error),
    Limit,
    Cancelled,
    Hash,
}
impl From<io::Error> for Error {
    fn from(error: io::Error) -> Self {
        Self::Io(error)
    }
}

pub fn open<F: Files>(path: &F::Path) -> io::Result<F::Reader> {
    F::open_read(path)
}

/// Preserve the caller's existing size policy, checking cancellation between
/// bounded chunks. On every failure the owned reader and partial bytes retire.
pub fn read<F: Files>(
    path: &F::Path,
    limit: usize,
    cancelled: impl FnMut() -> bool,
) -> Result<Vec<u8>, Error> {
    read_stream(open::<F>(path)?, limit, 0, cancelled)
}

pub fn read_stream(
    reader: impl Read,
    limit: usize,
    capacity: usize,
    mut cancelled: impl FnMut() -> bool,
) -> Result<Vec<u8>, Error> {
    if cancelled() {
        return Err(Error::Cancelled);
    }
    let mut reader = reader.take((limit as u64).saturating_add(1));
    let mut bytes = Vec::with_capacity(capacity.min(limit));
    let mut chunk = [0u8; 64 * 1024];
    loop {
        if cancelled() {
            return Err(Error::Cancelled);
        }
        let count = match reader.read(&mut chunk) {
            Err(e) if e.kind() == io::ErrorKind::Interrupted => continue,
            result => result?,
        };
        if cancelled() {
            return Err(Error::Cancelled);
        }
        if count == 0 {
            return Ok(bytes);
        }
        if count > limit - bytes.len() {
            return Err(Error::Limit);
        }
        bytes.extend_from_slice(&chunk[..count]);
    }
}

pub fn verify(bytes: &[u8], expected: &str) -> Result<(), Error> {
    if format!("{:x}", Sha256::digest(bytes)) != expected {
        return Err(Error::Hash);
    }
    Ok(())
}
