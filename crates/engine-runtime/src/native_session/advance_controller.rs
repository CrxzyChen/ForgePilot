//! One committed transaction followed by a bounded, read-only presentation.
use super::{AdvanceReceipt, AdvanceRequest, AnimationPoseObservation, AnimationPoseObservationRequest, NativeSession, PROTOCOL, error};
use crate::{native_components::ComponentValidator, native_execution::ExecutionError};
use ai_game_core::execution::{AnimationPoseRequest, AnimationPoseSelection};
use serde::Deserialize;
use std::rc::Rc;

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct AdvanceControllerRequest {
    pub version: String,
    pub advance: AdvanceRequest,
    pub actors: Vec<AnimationPoseSelection>,
}

#[derive(Debug)]
pub struct AdvanceControllerReceipt {
    pub advance: Rc<AdvanceReceipt>,
    pub actors: Option<Vec<AnimationPoseRequest>>,
    pub pose: Option<AnimationPoseObservation>,
    pub presentation_failure: Option<ExecutionError>,
}

impl<V: ComponentValidator + 'static> NativeSession<V> {
    /// Keep postcommit presentation failures addressable alongside committed ticks.
    pub fn advance_controller(&mut self, request: AdvanceControllerRequest) -> Result<AdvanceControllerReceipt, ExecutionError> {
        if request.version != "native-advance-controller/1" { return Err(error("SDK_ADVANCE_CONTROLLER_VERSION")); }
        let execution = self.execution.as_ref().ok_or_else(|| error("SDK_SESSION_CLOSED"))?;
        let advance = &request.advance;
        if advance.protocol != PROTOCOL || advance.session != self.id || advance.revision != execution.revision() {
            return Err(error("SDK_SESSION_IDENTITY_CONFLICT"));
        }
        let retry = self.last.as_ref().is_some_and(|(last, _)| last.sequence == advance.sequence);
        if retry {
            if self.last.as_ref().is_none_or(|(last, _)| last != advance) || self.last_controller_selection.as_ref().is_none_or(|(sequence, actors)| *sequence != advance.sequence || actors != &request.actors) {
                return Err(error("SDK_REQUEST_CONFLICT"));
            }
        } else {
            if advance.sequence != self.next_sequence || self.next_sequence == u64::MAX { return Err(error("SDK_SEQUENCE_CONFLICT")); }
            if advance.expected_tick != execution.tick() { return Err(error("SDK_TICK_CONFLICT")); }
            // Preflight the selection without committing, copying a world or sampling poses.
            execution.committed_animation_pose_requests(&request.actors)?;
        }
        let sequence = advance.sequence;
        let committed = self.advance(request.advance)?;
        self.last_controller_selection = Some((sequence, request.actors.clone()));
        let mut receipt = AdvanceControllerReceipt {advance: committed, actors: None, pose: None, presentation_failure: None};
        if receipt.advance.failure.is_some() { return Ok(receipt); }
        let presented = (|| {
            let execution = self.execution.as_ref().ok_or_else(|| error("SDK_SESSION_CLOSED"))?;
            let actors = execution.committed_animation_pose_requests(&request.actors)?;
            let pose = self.observe_animation_poses(&AnimationPoseObservationRequest {
                version: "native-animation-pose-observation/1".into(), session: self.id.clone(), revision: execution.revision().into(),
                expected_tick: receipt.advance.next_tick, actors: actors.clone(),
            })?;
            Ok::<_, ExecutionError>((actors, pose))
        })();
        match presented {
            Ok((actors, pose)) => { receipt.actors = Some(actors); receipt.pose = Some(pose); }
            Err(error) => receipt.presentation_failure = Some(error),
        }
        Ok(receipt)
    }
}
