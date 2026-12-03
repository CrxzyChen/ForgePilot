//! External container admission only. Checksums establish integrity, not trust.
//! Backend graph validation is required before bytes may become a Checkpoint.
use crate::{Checkpoint, Result, error};
use sha2::{Digest, Sha256};
use std::io::Read;

const MAGIC: &[u8; 8] = b"AIGPHYS2";
const HEADER: usize = 45;
const LIMIT: usize = 32 * 1024 * 1024;
const DOMAIN: &[u8] = b"native-physics-save/2;rapier/0.36.0;engine-policy/1";

/// A bounded, integrity-checked container, NOT a solver-admitted checkpoint.
/// World::restore_untrusted performs semantic admission and canonical roundtrip
/// before returning a fresh candidate. Reading alone never admits a world.
pub struct UntrustedCheckpoint {
    dimension: u8,
    policy: u8,
    bytes: Vec<u8>,
}
impl std::fmt::Debug for UntrustedCheckpoint {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("UntrustedPhysicsCheckpoint")
            .field("dimension", &self.dimension)
            .field("encoded_len", &self.bytes.len())
            .finish_non_exhaustive()
    }
}
impl UntrustedCheckpoint {
    pub(crate) fn policy(&self)->u8 {self.policy}
    pub fn dimension(&self) -> u8 {
        self.dimension
    }
    pub fn encoded_len(&self) -> usize {
        self.bytes.len()
    }
    /// Cold structural preflight for body/collider storage. Success does not
    /// admit solver graphs, numeric invariants or source permissions and does
    /// not make this container restorable.
    pub fn validate_body_storage(&self) -> Result<()> {
        if self.policy==4{crate::checkpoint_advanced::validate(&self.bytes,self.dimension)}else if self.policy==3{crate::checkpoint_extended::validate(&self.bytes,self.dimension)}else{crate::checkpoint_storage::validate(&self.bytes, None)}
    }
    /// Includes storage relationships, physical values, fixed solver policy,
    /// derived mass properties, collider world poses, island memberships and
    /// pending object queues, contact adjacency and island contact links.
    /// Also validates solver/cache graphs and the installed engine state policy.
    /// World restoration additionally requires a canonical backend roundtrip.
    /// Project source authority is the host's responsibility.
    pub fn validate_physical_state(&self) -> Result<()> {
        if self.policy==4{crate::checkpoint_advanced::validate(&self.bytes,self.dimension)}else if self.policy==3{crate::checkpoint_extended::validate(&self.bytes,self.dimension)}else{crate::checkpoint_storage::validate(&self.bytes, Some(self.dimension))}
    }
    pub(super) fn preflighted_payload(&self, dimension: u8) -> Result<&[u8]> {
        if dimension != self.dimension {
            return Err(error("PHYSICS_CHECKPOINT_DIMENSION", None));
        }
        self.validate_physical_state()?;
        Ok(&self.bytes)
    }
    /// Reads one bounded container; rejects concatenated or trailing data.
    pub fn read(mut reader: impl Read) -> Result<Self> {
        let mut header = [0; HEADER];
        reader.read_exact(&mut header).map_err(|_| invalid())?;
        let policy=if &header[..8]==MAGIC{2}else if &header[..8]==b"AIGPHYS3"{3}else if &header[..8]==b"AIGPHYS4"{4}else{return Err(invalid());};
        if ![2, 3].contains(&header[8]) {
            return Err(invalid());
        }
        let len = u32::from_le_bytes(header[9..13].try_into().expect("header")) as usize;
        if len == 0 || len > LIMIT {
            return Err(error("PHYSICS_SAVE_LIMIT", None));
        }
        let mut bytes = Vec::with_capacity(len + 1);
        reader
            .take(len as u64 + 1)
            .read_to_end(&mut bytes)
            .map_err(|_| invalid())?;
        if bytes.len() != len || digest_policy(policy,header[8], &bytes).as_slice() != &header[13..] {
            return Err(invalid());
        }
        validate_cbor(&bytes)?;
        Ok(Self {
            dimension: header[8],
            policy,
            bytes,
        })
    }
}
fn invalid() -> crate::Error {
    error("PHYSICS_SAVE_INVALID", None)
}
#[cfg(test)]
fn digest(dimension: u8, bytes: &[u8]) -> [u8; 32] {digest_policy(2,dimension,bytes)}
fn digest_policy(policy:u8,dimension:u8,bytes:&[u8])->[u8;32] {
    let mut digest = Sha256::new();
    digest.update(if policy==2{DOMAIN}else if policy==3{b"native-physics-save/3;rapier/0.36.0;compound-joint-policy/1".as_slice()}else{b"native-physics-save/4;rapier/0.36.0;assembly-policy/1".as_slice()});
    digest.update([dimension]);
    digest.update(bytes);
    digest.finalize().into()
}
#[cfg(test)]
pub(crate) fn encode(dimension: u8, bytes: &[u8]) -> Result<Vec<u8>> {encode_policy(2,dimension,bytes)}
fn encode_policy(policy:u8,dimension:u8,bytes:&[u8])->Result<Vec<u8>> {
    if ![2, 3].contains(&dimension) || bytes.is_empty() || bytes.len() > LIMIT {
        return Err(invalid());
    }
    validate_cbor(bytes)?;
    let mut output = Vec::with_capacity(HEADER + bytes.len());
    output.extend_from_slice(if policy==2{MAGIC}else if policy==3{b"AIGPHYS3"}else{b"AIGPHYS4"});
    output.push(dimension);
    output.extend_from_slice(&(bytes.len() as u32).to_le_bytes());
    output.extend_from_slice(&digest_policy(policy,dimension, bytes));
    output.extend_from_slice(bytes);
    Ok(output)
}
impl Checkpoint {
    /// Cold v2 export. Import still requires semantic admission and roundtrip.
    pub fn encode_untrusted(&self) -> Result<Vec<u8>> {
        if <[u8; 32]>::from(Sha256::digest(self.payload())) != self.fingerprint() {
            return Err(invalid());
        }
        encode_policy(self.policy(),self.dimension(), self.payload())
    }
}

// Allocation-free syntax/resource preflight before any backend Deserialize call.
// Counts actual tokens, checks declared sizes before iteration, and bounds nesting.
struct Scanner<'a> {
    bytes: &'a [u8],
    offset: usize,
    nodes: usize,
}
impl Scanner<'_> {
    fn take(&mut self, n: usize) -> Result<&[u8]> {
        let end = self
            .offset
            .checked_add(n)
            .filter(|end| *end <= self.bytes.len())
            .ok_or_else(invalid)?;
        let value = &self.bytes[self.offset..end];
        self.offset = end;
        Ok(value)
    }
    fn argument(&mut self, info: u8) -> Result<u64> {
        Ok(match info {
            0..=23 => info as u64,
            24 => self.take(1)?[0] as u64,
            25 => u16::from_be_bytes(self.take(2)?.try_into().expect("short")) as u64,
            26 => u32::from_be_bytes(self.take(4)?.try_into().expect("word")) as u64,
            27 => u64::from_be_bytes(self.take(8)?.try_into().expect("long")),
            _ => return Err(invalid()),
        })
    }
    fn item(&mut self, depth: usize) -> Result<()> {
        if depth > 64 || self.nodes >= 1_048_576 {
            return Err(error("PHYSICS_SAVE_LIMIT", None));
        }
        self.nodes += 1;
        let head = self.take(1)?[0];
        let major = head >> 5;
        let info = head & 31;
        if [4, 5].contains(&major) && info == 31 {
            let mut count = 0;
            while self.bytes.get(self.offset) != Some(&255) {
                if count >= 262_144 {
                    return Err(error("PHYSICS_SAVE_LIMIT", None));
                }
                self.item(depth + 1)?;
                if major == 5 {
                    self.item(depth + 1)?;
                }
                count += 1;
            }
            self.take(1)?;
            return Ok(());
        }
        let value = self.argument(info)?;
        match major {
            0 | 1 => {}
            2 | 3 => {
                let n = usize::try_from(value).map_err(|_| invalid())?;
                let data = self.take(n)?;
                if major == 3 && std::str::from_utf8(data).is_err() {
                    return Err(invalid());
                }
            }
            4 | 5 => {
                if value > 262_144 {
                    return Err(error("PHYSICS_SAVE_LIMIT", None));
                }
                let count = value as usize * if major == 5 { 2 } else { 1 };
                if count > self.bytes.len() - self.offset {
                    return Err(invalid());
                }
                for _ in 0..count {
                    self.item(depth + 1)?;
                }
            }
            6 => {
                // Only bounded CBOR bignums used by backend u128 fields.
                if ![2, 3].contains(&value) {
                    return Err(invalid());
                }
                let head = self.take(1)?[0];
                if head >> 5 != 2 {
                    return Err(invalid());
                }
                let len = self.argument(head & 31)?;
                if len > 16 {
                    return Err(invalid());
                }
                self.take(len as usize)?;
            }
            7 => match info {
                20..=22 => {}
                25 if value & 0x7c00 != 0x7c00 => {}
                26 if f32::from_bits(value as u32).is_finite() => {}
                27 if f64::from_bits(value).is_finite() => {}
                _ => return Err(invalid()),
            },
            _ => return Err(invalid()),
        }
        Ok(())
    }
}
fn validate_cbor(bytes: &[u8]) -> Result<()> {
    let mut scanner = Scanner {
        bytes,
        offset: 0,
        nodes: 0,
    };
    scanner.item(0)?;
    if scanner.offset != bytes.len() {
        return Err(invalid());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    fn container(bytes: &[u8]) -> Vec<u8> {
        let mut result = MAGIC.to_vec();
        result.push(3);
        result.extend_from_slice(&(bytes.len() as u32).to_le_bytes());
        result.extend_from_slice(&digest(3, bytes));
        result.extend_from_slice(bytes);
        result
    }
    #[test]
    fn external_container_bounds_and_corruption_reject() {
        let encoded = encode(3, &[0x81, 0]).unwrap();
        assert_eq!(
            UntrustedCheckpoint::read(encoded.as_slice())
                .unwrap()
                .dimension(),
            3
        );
        for i in [0, 8, 9, 13, 45] {
            let mut broken = encoded.clone();
            broken[i] ^= 0xff;
            assert!(UntrustedCheckpoint::read(broken.as_slice()).is_err());
        }
        for size in 0..encoded.len() {
            assert!(UntrustedCheckpoint::read(&encoded[..size]).is_err());
        }
        let mut trailing = encoded.clone();
        trailing.push(0);
        assert!(UntrustedCheckpoint::read(trailing.as_slice()).is_err());
        struct Endless {
            bytes: Vec<u8>,
            read: usize,
        }
        impl Read for Endless {
            fn read(&mut self, out: &mut [u8]) -> std::io::Result<usize> {
                for byte in out.iter_mut() {
                    *byte = self.bytes.get(self.read).copied().unwrap_or(0);
                    self.read += 1;
                }
                Ok(out.len())
            }
        }
        let mut endless = Endless {
            bytes: encoded,
            read: 0,
        };
        assert!(UntrustedCheckpoint::read(&mut endless).is_err());
        assert_eq!(endless.read, HEADER + 3);
        let mut oversized = container(&[0]);
        oversized[9..13].copy_from_slice(&((LIMIT + 1) as u32).to_le_bytes());
        let mut endless = Endless {
            bytes: oversized,
            read: 0,
        };
        assert_eq!(
            UntrustedCheckpoint::read(&mut endless).unwrap_err().code,
            "PHYSICS_SAVE_LIMIT"
        );
        assert_eq!(endless.read, HEADER);
    }
    #[test]
    fn external_container_checks_well_checksummed_cbor_before_deserialization() {
        let mut deep = vec![0x81; 66];
        deep.push(0);
        for payload in [
            deep,
            vec![0x9a, 0, 4, 0, 1],
            vec![0x61, 255],
            vec![0xfa, 0x7f, 0x80, 0, 0],
            vec![0xf9, 0x7e, 0],
            vec![0xc4, 0],
            vec![0xa1, 0],
            vec![0x9f, 0],
            vec![0xff],
        ] {
            assert!(UntrustedCheckpoint::read(container(&payload).as_slice()).is_err());
        }
        for payload in [
            vec![0x9f, 0, 255],
            vec![0xbf, 0, 1, 255],
            vec![0xc2, 0x41, 1],
        ] {
            assert!(UntrustedCheckpoint::read(container(&payload).as_slice()).is_ok());
        }
    }
    #[test]
    fn external_container_aggregate_nodes_are_bounded() {
        // Every individual array is in budget; their aggregate is not.
        let mut payload = vec![0x84];
        for _ in 0..4 {
            payload.extend_from_slice(&[0x9a, 0, 4, 0, 0]);
            payload.extend(std::iter::repeat_n(0, 262_144));
        }
        assert_eq!(
            UntrustedCheckpoint::read(container(&payload).as_slice())
                .unwrap_err()
                .code,
            "PHYSICS_SAVE_LIMIT"
        );
        let mut wrong_dimension = container(&[0]);
        wrong_dimension[8] = 2;
        assert_eq!(
            UntrustedCheckpoint::read(wrong_dimension.as_slice())
                .unwrap_err()
                .code,
            "PHYSICS_SAVE_INVALID"
        );
    }
}
