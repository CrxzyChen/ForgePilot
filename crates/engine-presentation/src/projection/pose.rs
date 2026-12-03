//! Versioned owned preparation after scheduler credit has been returned.
use ai_game_rendering::native_controller_projection::Projection;
use crate::frame::CommittedFrame;
use crate::frame::ControllerFrame;
use ai_game_runtime::native_execution::CapturedAnimationPoses;
use std::sync::Arc;
pub struct Preparation {
    pub identity: ai_game_runtime::commit::CommitIdentity,
    pub profile: bool,
    pub input: CapturedAnimationPoses,
    pub projection: Projection,
    pub bytes: usize,
    pub cold: Arc<ai_game_rendering::native_controller_resources::Batch>,
    pub full_observation: bool,
    pub runtime_work: serde_json::Value,
}

impl Preparation {
    pub fn complete(mut self, frame: &mut CommittedFrame) -> Result<(), String> {
        let identity = &frame.identity;
        identity.validate().map_err(str::to_owned)?;
        let header = frame
            .snapshot
            .as_mut()
            .ok_or("NATIVE_POSE_PREPARATION_HEADER")?;
        if &self.identity != identity
            || frame.identity.tick != identity.tick
            || self.input.version() != "native-captured-animation-input/1"
            || self.input.tick() != identity.tick
            || self.input.revision() != identity.execution_revision
            || header["commitIdentity"]["generation"] != identity.generation
            || header["commitIdentity"]["sequence"] != identity.sequence
            || header["sessionId"] != identity.session
            || header["payload"]["controller"]["observation"]["session"] != identity.session
            || header["payload"]["controller"]["observation"]["revision"]
                != identity.execution_revision
            || header["payload"]["controller"]["observation"]["tick"] != identity.tick
        {
            return Err("NATIVE_POSE_PREPARATION_IDENTITY".into());
        }
        let mut last = self.profile.then(std::time::Instant::now);
        let mut costs = [std::time::Duration::ZERO; 4];
        let poses = self
            .input
            .sample_profiled(|phase| {
                if let Some(before) = last {
                    let now = std::time::Instant::now();
                    costs[match phase {
                        ai_game_runtime::native_execution::PosePreparationPhase::Sampling => 0,
                        ai_game_runtime::native_execution::PosePreparationPhase::Packing => 1,
                    }] += now.duration_since(before);
                    last = Some(now);
                }
            })
            .map_err(|e| serde_json::to_string(&e).unwrap_or_else(|_| e.code.into()))?;
        self.projection.accept(
            &identity.session,
            &identity.execution_revision,
            identity.tick,
            poses,
        )?;
        if let Some(before) = last {
            let now = std::time::Instant::now();
            costs[2] = now.duration_since(before);
            last = Some(now);
        }
        let poses = self
            .projection
            .accepted_poses(
                &identity.session,
                &identity.execution_revision,
                identity.tick,
            )?
            .ok_or("NATIVE_POSE_PREPARATION_MISSING")?;
        let (_, palette) = self
            .cold
            .owned_typed_frame(header, &identity.execution_revision, poses)?
            .ok_or("NATIVE_POSE_PREPARATION_PALETTE")?;
        let controller = ControllerFrame {
            identity: ai_game_rendering::data::controller::Identity::from_snapshot(
                header,
                &identity.execution_revision,
                &palette,
            )?,
            frame: palette,
            catalog: header["payload"]["controller"]["catalog"].clone(),
            runtime_work: self.runtime_work,
        };
        let packet = frame
            .shared_snapshot
            .as_mut()
            .ok_or("NATIVE_POSE_PREPARATION_PACKET")?;
        packet.attachments = self.projection.attachment_plan();
        if self.full_observation {
            packet.observer = self.projection.deferred_observer();
        }
        frame.controller = Some(controller);
        if let Some(before) = last {
            costs[3] = before.elapsed();
            eprintln!(
                "{}",
                serde_json::json!({"version":"native-pose-preparation-cost/1","tick":identity.tick,"session":identity.session,"revision":identity.execution_revision,"actors":self.input.len(),"mathMs":costs[0].as_secs_f64()*1000.,"packingMs":costs[1].as_secs_f64()*1000.,"admissionMs":costs[2].as_secs_f64()*1000.,"paletteMs":costs[3].as_secs_f64()*1000.,"reservedBytes":self.bytes})
            );
        }

        Ok(())
    }
}
