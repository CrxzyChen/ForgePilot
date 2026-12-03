use super::{Result, error};
use serde::{Serialize, de::DeserializeOwned};
use sha2::{Digest, Sha256};
use std::io::{Cursor, Write};

const LIMIT: usize = 32 * 1024 * 1024;
/// Opaque engine-issued state. External persistence must not deserialize backend
/// structures without a separate admission contract. No raw-byte constructor.
#[derive(Clone, PartialEq, Eq)]
pub struct Checkpoint {
    dimension: u8,
    policy: u8,
    bytes: Vec<u8>,
    digest: [u8; 32],
}
impl std::fmt::Debug for Checkpoint {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("PhysicsCheckpoint")
            .field("dimension", &self.dimension)
            .field("encoded_len", &self.bytes.len())
            .finish_non_exhaustive()
    }
}
impl Checkpoint {
    pub(crate) fn policy(&self) -> u8 { self.policy }
    pub(crate) fn dimension(&self) -> u8 {
        self.dimension
    }
    pub(crate) fn payload(&self) -> &[u8] {
        &self.bytes
    }
    /// Content identity for binding a cold engine checkpoint to its source assembly.
    pub fn fingerprint(&self) -> [u8; 32] {
        self.digest
    }
    pub fn encoded_len(&self) -> usize {
        self.bytes.len()
    }
}
struct Bounded(Vec<u8>);
impl Write for Bounded {
    fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
        if bytes.len() > LIMIT.saturating_sub(self.0.len()) {
            return Err(std::io::Error::other("physics checkpoint exceeds budget"));
        }
        self.0.extend_from_slice(bytes);
        Ok(bytes.len())
    }
    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}
pub(super) fn capture(dimension: u8, value: &impl Serialize) -> Result<Checkpoint> {
    let mut buffer = Bounded(Vec::new());
    ciborium::into_writer(value, &mut buffer)
        .map_err(|_| error("PHYSICS_CHECKPOINT_LIMIT", None))?;
    let digest = Sha256::digest(&buffer.0).into();
    Ok(Checkpoint {
        dimension,
        policy: 2,
        bytes: buffer.0,
        digest,
    })
}
pub(super) fn capture_extended(dimension:u8,value:&impl Serialize)->Result<Checkpoint>{
    let mut saved=capture(dimension,value)?;saved.policy=3;Ok(saved)
}
pub(super) fn capture_advanced(dimension:u8,value:&impl Serialize)->Result<Checkpoint>{
    let mut saved=capture(dimension,value)?;saved.policy=4;Ok(saved)
}
pub(super) fn restore<T: DeserializeOwned>(dimension: u8, saved: &Checkpoint) -> Result<T> {
    if saved.dimension != dimension {
        return Err(error("PHYSICS_CHECKPOINT_DIMENSION", None));
    }
    if saved.bytes.len() > LIMIT || <[u8; 32]>::from(Sha256::digest(&saved.bytes)) != saved.digest {
        return Err(error("PHYSICS_CHECKPOINT_INVALID", None));
    }
    let mut reader = Cursor::new(&saved.bytes);
    let value = ciborium::from_reader(&mut reader)
        .map_err(|_| error("PHYSICS_CHECKPOINT_INVALID", None))?;
    if reader.position() != saved.bytes.len() as u64 {
        return Err(error("PHYSICS_CHECKPOINT_INVALID", None));
    }
    Ok(value)
}

/// Private temporary token, never returned to callers before typed roundtrip.
pub(super) fn external_candidate(
    dimension: u8,
    input: &crate::UntrustedCheckpoint,
) -> Result<Checkpoint> {
    let bytes = input.preflighted_payload(dimension)?.to_vec();
    let digest = Sha256::digest(&bytes).into();
    Ok(Checkpoint {
        dimension,
        policy: input.policy(),
        bytes,
        digest,
    })
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn checkpoint_corruption_and_budget_are_rejected() {
        let mut saved = capture(2, &vec![1_u8, 2, 3]).unwrap();
        saved.bytes[0] ^= 1;
        assert_eq!(
            restore::<Vec<u8>>(2, &saved).unwrap_err().code,
            "PHYSICS_CHECKPOINT_INVALID"
        );
        assert_eq!(
            restore::<Vec<u8>>(3, &saved).unwrap_err().code,
            "PHYSICS_CHECKPOINT_DIMENSION"
        );
        let mut writer = Bounded(vec![0; LIMIT - 1]);
        assert!(writer.write_all(&[1, 2]).is_err());
        assert_eq!(writer.0.len(), LIMIT - 1);
        // Still valid CBOR must not acquire a new external digest after damage.
        let mut altered = capture(2, &vec![1_u8, 2, 3]).unwrap();
        *altered.bytes.last_mut().unwrap() ^= 1;
        assert_eq!(
            altered.encode_untrusted().unwrap_err().code,
            "PHYSICS_SAVE_INVALID"
        );
    }
}
