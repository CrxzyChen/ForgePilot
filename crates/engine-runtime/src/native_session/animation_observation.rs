use super::{NativeSession, error};
use crate::{native_components::ComponentValidator, native_execution::ExecutionError};
use ai_game_core::execution::{AnimationPoseRequest, AnimationPoseSnapshot};
use serde::{Deserialize, Serialize};

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct AnimationPoseObservationRequest {
    pub version: String,
    pub session: String,
    pub revision: String,
    pub expected_tick: u64,
    pub actors: Vec<AnimationPoseRequest>,
}
#[derive(Debug, Serialize)]
pub struct AnimationPoseObservation {
    pub version: &'static str,
    pub session: String,
    pub revision: String,
    pub tick: u64,
    pub actors: Vec<AnimationPoseSnapshot>,
}
impl<V: ComponentValidator + 'static> NativeSession<V> {
    /// Owned committed poses for host presentation. Leaves advance/retry ordering intact.
    /// # Errors
    /// Rejects stale identities/Ticks, unavailable or invalid pose batches.
    pub fn observe_animation_poses(
        &self,
        request: &AnimationPoseObservationRequest,
    ) -> Result<AnimationPoseObservation, ExecutionError> {
        let execution = self
            .execution
            .as_ref()
            .ok_or_else(|| error("SDK_SESSION_CLOSED"))?;
        if request.version != "native-animation-pose-observation/1" {
            return Err(error("SDK_OBSERVATION_VERSION"));
        }
        if request.session != self.id || request.revision != execution.revision() {
            return Err(error("SDK_SESSION_IDENTITY_CONFLICT"));
        }
        if request.expected_tick != execution.tick() {
            return Err(error("SDK_OBSERVATION_TICK"));
        }
        Ok(AnimationPoseObservation {
            version: "native-animation-pose-observation/1",
            session: self.id.clone(),
            revision: execution.revision().into(),
            tick: execution.tick(),
            actors: execution.prepare_animation_poses(&request.actors)?,
        })
    }
}
