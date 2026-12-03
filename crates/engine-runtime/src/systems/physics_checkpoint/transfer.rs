//! Cold, versioned JSON transport for a complete binary checkpoint.
use super::*;
use base64::Engine;
use super::CANONICAL_BASE64 as STANDARD;
const LIMIT: usize = 128 * 1024 * 1024;
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct NativePhysicsTransfer {
    version: String,
    base64: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    regions: Option<Vec<partitions::Part>>,
}
impl std::fmt::Debug for NativePhysicsTransfer {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("NativePhysicsTransfer")
            .field("version", &self.version)
            .field("encoded_len", &self.base64.len())
            .finish()
    }
}
impl NativePhysicsCheckpoint {
    pub fn to_transfer(&self) -> Result<NativePhysicsTransfer, ExecutionError> {
        let (bytes, regions) = if self.components.persistence_regions.is_some() {
            let (global, refs, parts) = partitions::split(self.components.clone())?;
            (self.encode_components(&global, Some(&refs))?, Some(parts))
        } else { (self.encode_untrusted()?, None) };
        if bytes.len().div_ceil(3) * 4 + regions.as_ref().map_or(0, |parts| parts.iter().map(|p| p.base64.len()).sum::<usize>()) > LIMIT {
            return Err(failure(
                "SDK_PHYSICS_TRANSFER_LIMIT",
                "Encoded checkpoint exceeds transport budget",
            ));
        }
        Ok(NativePhysicsTransfer {
            version: if regions.is_some() {"native-physics-transfer/2"} else {"native-physics-transfer/1"}.into(),
            regions,
            base64: STANDARD.encode(bytes),
        })
    }
}
impl NativePhysicsTransfer {
    pub fn is_partitioned(&self) -> bool { self.regions.is_some() }
    pub fn read(self) -> Result<UntrustedNativePhysicsCheckpoint, ExecutionError> {
        self.read_observed(|_|{})
    }
    /// Emit bounded stage labels; the runtime itself never reads a clock.
    pub fn read_observed(self, mut observed:impl FnMut(&'static str)) -> Result<UntrustedNativePhysicsCheckpoint, ExecutionError> {
        if !matches!((self.version.as_str(),self.regions.is_some()), ("native-physics-transfer/1",false)|("native-physics-transfer/2",true)) {
            return Err(failure(
                "SDK_PHYSICS_TRANSFER_INVALID",
                "Unsupported transfer version",
            ));
        }
        if self.regions.as_ref().is_some_and(|p| p.is_empty() || p.len() > 256)
            || self.base64.len() + self.regions.as_ref().map_or(0, |p| p.iter().map(|p| p.base64.len()).sum::<usize>()) > LIMIT {
            return Err(failure(
                "SDK_PHYSICS_TRANSFER_LIMIT",
                "Encoded checkpoint exceeds transport budget",
            ));
        }
        observed("checkpoint-transfer-budget");
        let bytes = STANDARD
            .decode(self.base64.as_bytes())
            .map_err(|e| failure("SDK_PHYSICS_TRANSFER_INVALID", e))?;
        // Canonical padding and zero unused tail bits are checked by this decode.
        observed("checkpoint-root-base64");
        match self.regions {
            Some(parts) => UntrustedNativePhysicsCheckpoint::read_root_observed(bytes.as_slice(),&mut observed)?.join_parts_observed(parts,&mut observed),
            None => UntrustedNativePhysicsCheckpoint::read_observed(bytes.as_slice(),&mut observed),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn canonical_base64_keeps_padding_tail_bits_and_alphabet_strict() {
        const ALPHABET:&[u8]=b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        for len in 0..=65 {
            let bytes:Vec<u8>=(0..len).map(|i|(i*73+19) as u8).collect();
            let canonical=base64::engine::general_purpose::STANDARD.encode(&bytes);
            assert_eq!(STANDARD.encode(&bytes),canonical);
            assert_eq!(STANDARD.decode(&canonical).unwrap(),bytes);
            for bad in [format!(" {canonical}"),format!("{canonical}\n"),format!("{canonical}="),format!("{canonical}-"),format!("{canonical}é")] {
                assert!(STANDARD.decode(&bad).is_err(),"{bad:?}");
            }
            if len%3!=0 {
                assert!(STANDARD.decode(canonical.trim_end_matches('=')).is_err());
                let mut alias=canonical.as_bytes().to_vec();
                let last=canonical.trim_end_matches('=').len()-1;
                let index=ALPHABET.iter().position(|&b|b==alias[last]).unwrap();
                alias[last]=ALPHABET[index|1]; // nonzero unused low bit
                assert!(STANDARD.decode(alias).is_err());
            }
        }
    }
    #[test]
    fn noncanonical_transfer_is_rejected_before_execution_envelope_admission() {
        for alias in ["AQ","AR==","AQ==="," AQ==","AQ==\n","_Q=="] {
            let transfer=NativePhysicsTransfer{version:"native-physics-transfer/1".into(),base64:alias.into(),regions:None};
            assert_eq!(transfer.read().unwrap_err().code,"SDK_PHYSICS_TRANSFER_INVALID", "{alias}");
        }
    }
}
