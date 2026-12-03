//! Verified immutable CPU bytes. File/stream ownership stays in the provider.
use std::{io::Read, sync::Arc};
#[derive(Clone, Debug)]
pub struct Lease {
    bytes: Arc<[u8]>,
    hash: String,
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn verified_bytes_reject_partial_changed_cancelled_and_release() {
        let hash = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
        let lease = Lease::read(&b"abc"[..], 3, hash, || false).unwrap();
        let bytes = lease.shared();
        let weak = Arc::downgrade(&bytes);
        assert_eq!(&*bytes, b"abc");
        assert_eq!(lease.sha256(), hash);
        assert!(Lease::read(&b"ab"[..], 3, hash, || false).is_err());
        assert!(Lease::read(&b"abc!"[..], 3, hash, || false).is_err());
        assert!(Lease::read(&b"abd"[..], 3, hash, || false).is_err());
        assert!(Lease::read(&b"abc"[..], 3, hash, || true).is_err());
        drop(lease);
        assert!(weak.upgrade().is_some());
        drop(bytes);
        assert!(weak.upgrade().is_none());
    }
}
impl Lease {
    pub fn read(
        reader: impl Read,
        bytes: usize,
        hash: &str,
        cancelled: impl FnMut() -> bool,
    ) -> Result<Self, super::source::Error> {
        if bytes == 0 || bytes > 32 * 1024 * 1024 {
            return Err(super::source::Error::Limit);
        }
        let data = super::source::read_stream(reader, bytes, 0, cancelled)?;
        if data.len() != bytes {
            return Err(super::source::Error::Limit);
        }
        super::source::verify(&data, hash)?;
        Ok(Self {
            bytes: data.into(),
            hash: hash.into(),
        })
    }
    pub fn shared(&self) -> Arc<[u8]> {
        Arc::clone(&self.bytes)
    }
    pub fn sha256(&self) -> &str {
        &self.hash
    }
}
