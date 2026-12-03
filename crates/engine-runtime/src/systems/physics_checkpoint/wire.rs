//! Bounded external execution envelope. Integrity never substitutes for source authority.
use super::*;
use crate::systems::physics::checkpoint::{SystemMetadata, PreparedPhysics};
use sha2::{Digest, Sha256};
use std::io::Read;

const MAGIC: &[u8; 8] = b"AIGEXEC1";
const NAV_MAGIC: &[u8; 8] = b"AIGEXEC2";
const HEADER: usize = 48;
const METADATA_LIMIT: usize = 256 * 1024 * 1024;
const SOLVER_LIMIT: usize = 32 * 1024 * 1024 + 45;
const DOMAIN: &[u8] = b"native-physics-execution-save/1";
const NAV_DOMAIN: &[u8] = b"native-physics-execution-save/2";

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Metadata {
    components: NativeCheckpoint,
    driver: SystemMetadata,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    navigation: Option<navigation::NavigationCheckpoint>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    partitions: Option<Vec<partitions::PartRef>>,
}
// Preserve the canonical owned Metadata field order without cloning an already
// captured world a second time just to serialize it.
#[derive(Serialize)]
struct MetadataRef<'a> {
    components: &'a NativeCheckpoint,
    driver: &'a SystemMetadata,
    #[serde(skip_serializing_if = "Option::is_none")]
    navigation: Option<&'a navigation::NavigationCheckpoint>,
    #[serde(skip_serializing_if = "Option::is_none")]
    partitions: Option<&'a [partitions::PartRef]>,
}
/// Bounded, integrity-checked data. Optional detached solver preparation does
/// not admit project permissions, a Runtime execution or a live session.
pub struct UntrustedNativePhysicsCheckpoint {
    components: NativeCheckpoint,
    navigation: Option<navigation::NavigationCheckpoint>,
    partitions: Option<Vec<partitions::PartRef>>,
    solver: SolverPreparation,
    cancel_pending: bool,
}
enum SolverPreparation {
    Encoded { driver: SystemMetadata, bytes: Vec<u8> },
    Prepared(Result<PreparedPhysics, ExecutionError>),
}
pub(crate) struct PreparedNativePhysicsCheckpoint {
    pub(crate) components: NativeCheckpoint,
    pub(crate) physics: PreparedPhysics,
    pub(crate) navigation: Option<navigation::NavigationCheckpoint>,
}
// This token alone may cross the existing storage task boundary. In particular,
// no unsafe Send and no source Definition/Rc/VM may enter its representation.
const _: fn() = || {
    fn require_send<T: Send>() {}
    require_send::<UntrustedNativePhysicsCheckpoint>();
};
impl std::fmt::Debug for UntrustedNativePhysicsCheckpoint {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        let (bytes, prepared) = match &self.solver {
            SolverPreparation::Encoded { bytes, .. } => (bytes.len(), false),
            SolverPreparation::Prepared(_) => (0, true),
        };
        f.debug_struct("UntrustedNativePhysicsCheckpoint")
            .field("solver_bytes", &bytes)
            .field("solver_prepared", &prepared)
            .finish_non_exhaustive()
    }
}

fn invalid(detail: impl ToString) -> ExecutionError {
    failure("SDK_PHYSICS_SAVE_INVALID", detail)
}
fn digest_version(metadata: &[u8], solver: &[u8], navigation: bool) -> [u8; 32] {
    let mut hash = Sha256::new();
    hash.update(if navigation { NAV_DOMAIN } else { DOMAIN });
    hash.update((metadata.len() as u32).to_le_bytes());
    hash.update((solver.len() as u32).to_le_bytes());
    hash.update(metadata);
    hash.update(solver);
    hash.finalize().into()
}
fn encode(metadata: &[u8], solver: &[u8]) -> Result<Vec<u8>, ExecutionError> {
    encode_version(metadata, solver, false)
}
fn encode_version(
    metadata: &[u8],
    solver: &[u8],
    navigation: bool,
) -> Result<Vec<u8>, ExecutionError> {
    lengths(metadata.len(), solver.len())?;
    let mut bytes = Vec::with_capacity(HEADER + metadata.len() + solver.len());
    bytes.extend_from_slice(if navigation { NAV_MAGIC } else { MAGIC });
    bytes.extend_from_slice(&(metadata.len() as u32).to_le_bytes());
    bytes.extend_from_slice(&(solver.len() as u32).to_le_bytes());
    bytes.extend_from_slice(&digest_version(metadata, solver, navigation));
    bytes.extend_from_slice(metadata);
    bytes.extend_from_slice(solver);
    Ok(bytes)
}
fn lengths(metadata: usize, solver: usize) -> Result<(), ExecutionError> {
    if metadata == 0 || metadata > METADATA_LIMIT || solver == 0 || solver > SOLVER_LIMIT {
        return Err(failure(
            "SDK_PHYSICS_SAVE_LIMIT",
            "External execution segment exceeds limit",
        ));
    }
    Ok(())
}
impl NativePhysicsCheckpoint {
    /// Export complete committed state. Returned bytes must be admitted on import.
    pub fn encode_untrusted(&self) -> Result<Vec<u8>, ExecutionError> {
        self.encode_components(&self.components, None)
    }
    pub(crate) fn encode_components(&self, components: &NativeCheckpoint, partitions: Option<&[partitions::PartRef]>) -> Result<Vec<u8>, ExecutionError> {
        let (driver, solver) = self.physics.export_parts()?;
        let metadata = serde_json::to_vec(&MetadataRef {
            components,
            driver: &driver,
            navigation: self.navigation.as_ref(),
            partitions,
        })
        .map_err(invalid)?;
        if self.navigation.is_some() {
            encode_version(&metadata, &solver, true)
        } else {
            encode(&metadata, &solver)
        }
    }
}
impl UntrustedNativePhysicsCheckpoint {
    /// Read one envelope with bounded segments and one trailing-data sentinel.
    /// This checks syntax and integrity; restore performs source/solver admission.
    pub fn read(reader: impl Read) -> Result<Self, ExecutionError> {
        Self::read_observed(reader,&mut |_|{})
    }
    pub(crate) fn read_observed(reader:impl Read,observed:&mut dyn FnMut(&'static str))->Result<Self,ExecutionError>{
        let saved = Self::read_root_observed(reader,observed)?;
        if saved.partitions.is_some() { return Err(invalid("Partition dependencies require the complete transfer")); }
        Ok(saved)
    }
    pub(crate) fn read_root_observed(mut reader: impl Read, observed:&mut dyn FnMut(&'static str)) -> Result<Self, ExecutionError> {
        let mut header = [0; HEADER];
        reader.read_exact(&mut header).map_err(invalid)?;
        let navigation = &header[..8] == NAV_MAGIC;
        if &header[..8] != MAGIC && !navigation {
            return Err(invalid("Unsupported envelope"));
        }
        let metadata_len = u32::from_le_bytes(header[8..12].try_into().expect("header")) as usize;
        let solver_len = u32::from_le_bytes(header[12..16].try_into().expect("header")) as usize;
        lengths(metadata_len, solver_len)?;
        let total = metadata_len + solver_len;
        let mut payload = Vec::new();
        reader
            .take(total as u64 + 1)
            .read_to_end(&mut payload)
            .map_err(invalid)?;
        if payload.len() != total {
            return Err(invalid("Truncated or trailing envelope"));
        }
        let (metadata_bytes, solver) = payload.split_at(metadata_len);
        observed("checkpoint-root-envelope-read");
        if digest_version(metadata_bytes, solver, navigation).as_slice() != &header[16..] {
            return Err(invalid("Envelope digest mismatch"));
        }
        observed("checkpoint-root-digest");
        let metadata: Metadata = serde_json::from_slice(metadata_bytes).map_err(invalid)?;
        observed("checkpoint-root-metadata-decode");
        if metadata.navigation.is_some() != navigation {
            return Err(invalid("Envelope navigation version differs"));
        }
        let canonical = serde_json::to_vec(&metadata).map_err(invalid)?;
        if canonical != metadata_bytes {
            return Err(invalid("Noncanonical execution metadata"));
        }
        observed("checkpoint-root-metadata-canonical");
        let Metadata { components, driver, navigation, partitions } = metadata;
        let result=Self {
            components, navigation, partitions,
            solver: SolverPreparation::Encoded { driver, bytes: solver.to_vec() },
            cancel_pending: false,
        };
        observed("checkpoint-root-solver-copy");
        Ok(result)
    }
    pub(crate) fn join_parts_observed(mut self, parts: Vec<partitions::Part>, observed:&mut dyn FnMut(&'static str)) -> Result<Self, ExecutionError> {
        let refs = self.partitions.take().ok_or_else(|| invalid("Missing partition manifest"))?;
        self.components = partitions::join_observed(self.components, &refs, parts,observed)?;
        Ok(self)
    }
    /// Prepare only the detached solver using the existing external semantic and
    /// canonical validation. Errors are retained until owner-side admission, after
    /// its execution-revision check. Already prepared tokens are inert; transport
    /// solver bytes are dropped on success or failure and cannot be replayed.
    pub fn prepare_solver_observed(mut self, mut observed: impl FnMut(&'static str)) -> Self {
        self.solver = match self.solver {
            SolverPreparation::Encoded { driver, bytes } => {
                let result = PreparedPhysics::admit_parts_observed(driver, &bytes, &mut observed);
                SolverPreparation::Prepared(result)
            }
            prepared @ SolverPreparation::Prepared(_) => prepared,
        };
        self
    }
    /// Host load policy applied only after complete source and state admission.
    /// Completed results are retained; unresolved old-world IO cannot be replayed.
    pub fn cancel_pending_persistence_on_restore(mut self) -> Self {
        self.cancel_pending = true;
        self
    }
    pub(crate) fn components(&self) -> &NativeCheckpoint {
        &self.components
    }
}
impl<V: ComponentValidator + 'static> NativeExecution<V> {
    /// Build a fresh candidate from external bytes. No live execution is replaced.
    pub fn restore_untrusted_physics(
        self,
        saved: UntrustedNativePhysicsCheckpoint,
    ) -> Result<Self, ExecutionError> {
        self.restore_untrusted_physics_observed(saved,&mut |_|{})
    }
    pub(crate) fn restore_untrusted_physics_observed(self,saved:UntrustedNativePhysicsCheckpoint,observed:&mut dyn FnMut(&'static str))->Result<Self,ExecutionError>{
        let (definition,assembly)=restore_source::Definition::take_cold(self)?;
        definition.restore_untrusted(saved,assembly,observed)
    }
}
impl UntrustedNativePhysicsCheckpoint {
    pub(crate) fn admit(self,revision:&str,observed:&mut dyn FnMut(&'static str))->Result<(PreparedNativePhysicsCheckpoint,bool),ExecutionError>{
        if revision!=self.components.execution_revision {return Err(failure("SDK_REVISION_CONFLICT","External execution source differs"));}
        let saved = self.prepare_solver_observed(observed);
        let SolverPreparation::Prepared(physics) = saved.solver else {
            unreachable!("prepare_solver_observed always prepares encoded input")
        };
        Ok((PreparedNativePhysicsCheckpoint {
            components: saved.components, physics: physics?, navigation: saved.navigation,
        }, saved.cancel_pending))
    }
}

#[cfg(test)]
mod tests;
