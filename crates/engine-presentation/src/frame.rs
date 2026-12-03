//! Versioned, detached output ownership. No live gameplay state or device work.
pub use ai_game_rendering::controller_frame::ControllerFrame;
use ai_game_runtime::commit::{CommitIdentity, CommitKind};
use serde_json::{Value, json};
use std::sync::Arc;

/// Recognize only the runtime's exact cancellation cause, including its private
/// post-commit envelope. Callers still own request and frontier validation.
pub fn execution_cancelled(error: &str) -> bool {
    let cause = |text: &str| {
        text == "SDK_EXECUTION_CANCELLED"
            || serde_json::from_str::<Value>(text)
                .is_ok_and(|v| v["code"] == "SDK_EXECUTION_CANCELLED")
    };
    if let Some(rejection) = crate::budget::rejection(error) {
        rejection["operation"] == "tick"
            && rejection["simulationCommitted"] == true
            && rejection["output"] == "rejected-before-transport"
            && rejection["code"].as_str().is_some_and(cause)
            && serde_json::from_value::<CommitIdentity>(rejection["identity"].clone())
                .is_ok_and(|identity| identity.validate().is_ok())
    } else {
        cause(error)
    }
}

/// Contiguous results. These are never placed in the coalescing visual mailbox.
#[derive(Default)]
pub struct ReliableOutput {
    pub game_pause: Option<ai_game_runtime::native_execution::game_pause::Clock>,
    pub input_rejections: Vec<ai_game_runtime::input::InputRejection>,
    pub ui: std::collections::BTreeMap<(String, String), ai_game_interaction::ui::Fields>,
    pub persistence_requests: Vec<ai_game_runtime::native_execution::PersistenceRequest>,
    pub persistence_inputs: Vec<ai_game_runtime::native_execution::PersistenceInput>,
}

/// Ordered audio advances before visual preparation; payload absence is a cursor update.
pub struct AudioCommit {
    pub identity: CommitIdentity,
    pub packet: Option<Value>,
}

pub struct PersistenceReceipt {
    /// Derived committed clock for a replacement; never part of the SDK receipt.
    pub game_pause: Option<ai_game_runtime::native_execution::game_pause::Clock>,
    pub identity: CommitIdentity,
    pub controller: Option<ControllerFrame>,
    /// Only replacement receipts carry UI; Some(null) explicitly clears it.
    pub ui: Option<Value>,
    pub audio: Option<Value>,
    pub receipt: Value,
    pub tick: u64,
    pub snapshot: Option<Value>,
    pub input_actions: Option<Value>,
}
pub struct ProjectionRefresh {
    pub request: u64,
    pub identity: CommitIdentity,
    pub snapshot: Value,
    pub controller: Option<ControllerFrame>,
    /// Private unfinished controller context. Only the ordered Scene owner
    /// may complete it; a window must reject it even if its header is valid.
    pub pending_scene: Option<crate::projection::packet::Packet>,
}
impl ProjectionRefresh {
    pub fn validate_snapshot(&self) -> Result<(), String> {
        // Snapshot producers retain their original error as a diagnostic Value.
        // A smaller diagnostic is not a successfully materialized projection.
        if self.snapshot["status"] == "failed" {
            return Err(self.snapshot["code"]
                .as_str()
                .unwrap_or("NATIVE_REFRESH_SNAPSHOT_INVALID")
                .to_owned());
        }
        if !self.snapshot["payload"].is_object()
            || crate::identity::snapshot_identity(&self.snapshot)? != self.identity
        {
            return Err("NATIVE_REFRESH_RESPONSE_IDENTITY".into());
        }
        Ok(())
    }
}
pub struct CommittedFrame {
    pub reliable: ReliableOutput,
    pub visual: Option<Arc<crate::delivery::Visual>>,
    pub preparation: Option<crate::projection::pose::Preparation>,
    pub render_versions: Option<crate::projection::packet::Versions>,
    pub shared_snapshot: Option<crate::projection::packet::Packet>,
    pub identity: CommitIdentity,
    pub render_base: Option<CommitIdentity>,
    pub controller: Option<ControllerFrame>,
    pub audio: Option<Value>,
    pub snapshot: Option<Value>,
}
impl CommittedFrame {
    pub fn projection(&self) -> Option<&Value> {
        self.snapshot.as_ref().or_else(|| {
            if self.render_base.is_none() {
                self.visual.as_ref().map(|v| v.snapshot.header())
            } else {
                None
            }
        })
    }
    pub fn materialize(&mut self) -> Result<(), String> {
        if self.has_display_job() {
            return Err("NATIVE_DISPLAY_PREPARATION_OWNER_REQUIRED".into());
        }
        self.materialize_in(None).map(|_| ())
    }
    pub fn has_display_job(&self) -> bool {
        self.shared_snapshot
            .as_ref()
            .is_some_and(|p| p.display.is_some())
    }
    /// Returns the final admitted byte charge for a display job. The caller
    /// consumes it before any further frame mutation; no persistent charge cache.
    pub fn materialize_in(
        &mut self,
        owner: Option<&mut crate::projection::prepare::Owner>,
    ) -> Result<Option<usize>, String> {
        if self
            .shared_snapshot
            .as_ref()
            .is_some_and(|p| p.prepared.is_some())
        {
            if owner.is_none() {
                // Explicit synchronous/diagnostic consumer, outside the ordinary visual lane.
                let packet = self.shared_snapshot.take().unwrap();
                self.snapshot
                    .as_mut()
                    .ok_or("NATIVE_COMMIT_PROJECTION_IDENTITY")?["payload"]["drawables"] =
                    packet.prepared.unwrap().iter().cloned().collect();
            }
            return Ok(None);
        }
        let shared = owner.is_some();
        let display = self.has_display_job();
        let precharge = ai_game_rendering::render_timeline::scope("preparation.precharge");
        let reservation = if self.preparation.is_some() {
            Some(crate::budget::frame_bytes(
                self,
                crate::budget::frame_limit(),
            )?)
        } else {
            None
        };
        drop(precharge);
        let display_span = ai_game_rendering::render_timeline::scope("preparation.display");
        let converted = if display {
            let owner = owner.ok_or("NATIVE_DISPLAY_PREPARATION_OWNER_REQUIRED")?;
            let packet = self.shared_snapshot.as_mut().unwrap();
            let job = packet.display.take().unwrap();
            Some(
                owner.prepare(
                    job,
                    &self.identity,
                    self.snapshot
                        .as_mut()
                        .ok_or("NATIVE_COMMIT_PROJECTION_IDENTITY")?,
                    packet,
                )?,
            )
        } else {
            None
        };
        drop(display_span);
        let pose_span = ai_game_rendering::render_timeline::scope("preparation.pose");
        if let Some(preparation) = self.preparation.take() {
            preparation.complete(self)?;
        }
        if let (Some(converted), Some(controller)) = (converted, self.controller.as_mut()) {
            controller.runtime_work["convertedObjects"] = json!(converted);
        }
        drop(pose_span);
        let postcharge = ai_game_rendering::render_timeline::scope("preparation.post-pose-charge");
        if let Some(reserved) = reservation {
            if crate::budget::frame_bytes(
                self,
                crate::budget::frame_limit(),
            )? > reserved
            {
                return Err("NATIVE_POSE_PREPARATION_RESERVATION".into());
            }
        }
        drop(postcharge);
        let expand = ai_game_rendering::render_timeline::scope("preparation.expand");
        if shared && self.shared_snapshot.is_some() {
            let packet = self.shared_snapshot.as_mut().unwrap();
            self.render_versions = Some(
                packet.prepare(
                    self.snapshot
                        .as_mut()
                        .ok_or("NATIVE_COMMIT_PROJECTION_IDENTITY")?,
                )?,
            );
        } else if let Some(packet) = self.shared_snapshot.take() {
            let header = self
                .snapshot
                .take()
                .ok_or("NATIVE_COMMIT_PROJECTION_IDENTITY")?;
            let (snapshot, versions) = packet.expand_versioned(header)?;
            self.snapshot = Some(snapshot);
            self.render_versions = Some(versions);
        }
        drop(expand);
        if display {
            let _phase = ai_game_rendering::render_timeline::scope("preparation.final-charge");
            return crate::budget::frame_bytes(
                self,
                crate::budget::frame_limit(),
            )
            .map(Some);
        }
        Ok(None)
    }
}
/// Detached presentation data. No VM, ECS or live-world handles cross the channel.


pub fn stamp(snapshot: &mut Value, identity: &CommitIdentity) {
    snapshot["sessionId"] = json!(identity.session);
    snapshot["generation"] = json!(identity.generation);
    snapshot["sequence"] = json!(identity.sequence);
    snapshot["tick"] = json!(identity.tick);
    snapshot["commitIdentity"] = json!(identity);
}

pub enum Delivery {
    ProjectionRefresh(ProjectionRefresh),
    Frame(CommittedFrame),
    Persistence(PersistenceReceipt),
    Cancelled {
        inputs: Vec<Value>,
        requests: Vec<String>,
        save_outcomes: Vec<Value>,
        failure: Option<String>,
    },
}
