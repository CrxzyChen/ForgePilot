use super::*;
use physics::checkpoint::PhysicsCheckpoint;
mod transfer;
mod wire;
pub use transfer::NativePhysicsTransfer;
pub use wire::UntrustedNativePhysicsCheckpoint;

// One strict decode establishes canonical Base64 without allocating and filling
// a second complete encoded copy. Freeze each relevant option explicitly.
pub(crate) const CANONICAL_BASE64: base64::engine::general_purpose::GeneralPurpose =
    base64::engine::general_purpose::GeneralPurpose::new(
        &base64::alphabet::STANDARD,
        base64::engine::general_purpose::GeneralPurposeConfig::new()
            .with_encode_padding(true)
            .with_decode_allow_trailing_bits(false)
            .with_decode_padding_mode(base64::engine::DecodePaddingMode::RequireCanonical),
    );

/// Complete engine-issued in-memory snapshot. Exported bytes remain untrusted.
pub struct NativePhysicsCheckpoint {
    pub(crate) components: NativeCheckpoint,
    pub(crate) physics: PhysicsCheckpoint,
    pub(crate) navigation: Option<navigation::NavigationCheckpoint>,
}

impl std::fmt::Debug for NativePhysicsCheckpoint {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("NativePhysicsCheckpoint")
            .field("tick", &self.components.tick)
            .finish_non_exhaustive()
    }
}

impl NativePhysicsCheckpoint {
    /// Project host outcomes into this owned snapshot, never into the live world.
    /// Validation covers the whole batch before any request changes.
    pub fn project_persistence_outcomes(
        &mut self,
        inputs: Vec<PersistenceInput>,
    ) -> Result<(), ExecutionError> {
        if inputs.is_empty() {
            return Ok(());
        }
        let mailbox = self
            .components
            .state
            .persistence
            .as_mut()
            .ok_or_else(|| failure("SDK_PERSISTENCE_UNAVAILABLE", "Mailbox not enabled"))?;
        mailbox
            .validate_inputs(&inputs)
            .map_err(|e| failure(e.code, e.detail))?;
        mailbox.apply_inputs(inputs);
        Ok(())
    }
    pub(crate) fn components(&self) -> &NativeCheckpoint {
        &self.components
    }
}

impl<V: ComponentValidator + 'static> NativeExecution<V> {
    /// Capture a committed physics execution, including solver and script state.
    /// # Errors
    /// Rejects failed/cancelled execution or pending work.
    pub fn capture_physics_checkpoint(&self) -> Result<NativePhysicsCheckpoint, ExecutionError> {
        if !self.systems.terrain.is_empty() {
            return Err(failure("TERRAIN_SAVE_UNAVAILABLE","Surface solver persistence has no admitted external save contract"));
        }
        if self.failed || self.cancellation.is_cancelled() {
            return Err(failure(
                "SDK_SESSION_FAILED",
                "Cannot capture failed execution",
            ));
        }
        let physics = self.systems
            .physics
            .as_ref()
            .ok_or_else(|| failure("SDK_PHYSICS_CHECKPOINT_INVALID", "No physics driver"))?;
        Ok(NativePhysicsCheckpoint {
            components: self.checkpoint(),
            physics: physics.borrow().capture_full(&self.revision)?,
            navigation: self.systems
                .navigation
                .as_ref()
                .map(|n| n.borrow().capture_full())
                .transpose()?,
        })
    }

    /// Restore into this freshly opened source execution. The original live
    /// execution and snapshot are untouched; caller swaps only on success.
    /// # Errors
    /// Rejects source/model/policy, tick, component/solver and state inconsistencies.
    pub fn restore_physics_checkpoint(
        self,
        saved: &NativePhysicsCheckpoint,
    ) -> Result<Self, ExecutionError> {
        self.restore_physics_checkpoint_observed(saved,&mut |_|{})
    }
    fn restore_physics_checkpoint_observed(self,saved:&NativePhysicsCheckpoint,observed:&mut dyn FnMut(&'static str))->Result<Self,ExecutionError>{
        let (definition,assembly)=restore_source::Definition::take_cold(self)?;
        definition.restore_checked(saved,assembly,observed)
    }
}
