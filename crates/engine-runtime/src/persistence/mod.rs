//! Owned gameplay checkpoints and semantic transport admission. No I/O, clock,
//! live World handle or Presentation attachment crosses this boundary.
use crate::native_execution::{
    ExecutionError, NativeCheckpoint, NativePhysicsCheckpoint, NativePhysicsTransfer,
    UntrustedNativePhysicsCheckpoint,
};
use serde_json::Value;
/// Detached, source-admitted restore data. Never a live execution handle.
#[derive(Debug)]
pub enum RestorePoint {
    Components(NativeCheckpoint),
    Physics(UntrustedNativePhysicsCheckpoint),
}
impl RestorePoint {
    /// Loading a file cannot resume the prior process's unfinished I/O. Preserve
    /// completed outcomes and terminate only requests lacking a recorded result.
    pub fn cancel_pending_external_requests(self) -> Self {
        match self {
            Self::Physics(saved) => Self::Physics(saved.cancel_pending_persistence_on_restore()),
            Self::Components(mut saved) => {
                if let Some(mailbox) = &mut saved.state.persistence {
                    for request in &mut mailbox.requests {
                        if request.outcome.is_none() {
                            request.outcome =
                                Some(crate::native_execution::PersistenceOutcome::Failed {
                                    code: "NATIVE_SAVE_RESTORE_CANCELLED".into(),
                                });
                        }
                    }
                }
                Self::Components(saved)
            }
        }
    }
}
/// Owned gameplay capture. Encoding belongs to Runtime; containers and I/O do not.
#[derive(Debug)]
pub enum SaveCapture {
    Components(NativeCheckpoint),
    Physics(NativePhysicsCheckpoint),
}

#[derive(Debug,serde::Serialize,serde::Deserialize)]
#[serde(tag="kind",deny_unknown_fields)]
pub enum EncodedSave {
    Components {
        checkpoint_json: String,
        persistence: bool,
    },
    Physics(NativePhysicsTransfer),
}
#[derive(Debug)]
pub enum PersistenceError {
    Format,
    Execution(ExecutionError),
    Encoding(String),
}
impl SaveCapture {
    /// Immutable committed progress from this same detached capture; no live owner.
    pub fn game_progress(&self) -> Option<&crate::native_execution::game_flow::State> {
        let checkpoint = match self { Self::Components(v) => v, Self::Physics(v) => v.components() };
        checkpoint.state.persistence.as_ref()?.game_flow.as_ref()
    }
    /// Consume only the detached snapshot; never serialize the live session.
    pub fn encode(self) -> Result<EncodedSave, PersistenceError> {
        match self {
            Self::Physics(saved) => Ok(EncodedSave::Physics(
                saved.to_transfer().map_err(PersistenceError::Execution)?,
            )),
            Self::Components(saved) => {
                let persistence = saved.state.persistence.is_some();
                let checkpoint_json = serde_json::to_string(&saved)
                    .map_err(|e| PersistenceError::Encoding(e.to_string()))?;
                Ok(EncodedSave::Components {
                    checkpoint_json,
                    persistence,
                })
            }
        }
    }
}
impl RestorePoint {
    pub fn tick(&self)->u64 {match self {Self::Components(v)=>v.tick,Self::Physics(v)=>v.components().tick}}
    pub fn execution_revision(&self)->&str {match self {Self::Components(v)=>&v.execution_revision,Self::Physics(v)=>&v.components().execution_revision}}
    /// Read-only portable progress after the original checkpoint decoding.
    pub fn game_progress(&self) -> Option<&crate::native_execution::game_flow::State> {
        let checkpoint = match self { Self::Components(v) => v, Self::Physics(v) => v.components() };
        checkpoint.state.persistence.as_ref()?.game_flow.as_ref()
    }
    /// The host has already admitted envelope/source/version. Runtime checks the
    /// checkpoint semantics, prepares detached solver data and terminates old I/O.
    /// Observers emit existing stage labels only; no clock enters Runtime.
    pub fn decode_save_observed(
        version: u64,
        data: &mut Value,
        mut mark: impl FnMut(&'static str),
        mut accumulate: impl FnMut(&'static str),
    ) -> Result<Self, PersistenceError> {
        let checkpoint = if version >= 4 {
            let transport = data["physicsCheckpoint"].take();
            mark("checkpoint-transfer-move");
            let transfer: NativePhysicsTransfer =
                serde_json::from_value(transport).map_err(|_| PersistenceError::Format)?;
            mark("checkpoint-transfer-json");
            if (version == 5) != transfer.is_partitioned() {
                return Err(PersistenceError::Format);
            }
            let saved = transfer
                .read_observed(&mut accumulate)
                .map_err(PersistenceError::Execution)?;
            let saved = saved.prepare_solver_observed(accumulate);
            Self::Physics(saved)
        } else {
            let checkpoint = NativeCheckpoint::read_json(
                data["checkpointJson"]
                    .as_str()
                    .ok_or(PersistenceError::Format)?
                    .as_bytes(),
            )
            .map_err(PersistenceError::Execution)?;
            if version != 3 && (version == 2) != checkpoint.state.persistence.is_some() {
                return Err(PersistenceError::Format);
            }
            Self::Components(checkpoint)
        }
        .cancel_pending_external_requests();
        Ok(checkpoint)
    }
}
