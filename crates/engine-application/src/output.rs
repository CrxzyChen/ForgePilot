//! Versioned, detached output ownership. No live gameplay state or device work.
use ai_game_presentation::frame::{CommittedFrame, PersistenceReceipt, ProjectionRefresh, stamp};
use ai_game_runtime::commit::{CommitIdentity, CommitKind};
use serde_json::{Value, json};
use std::sync::Arc;

/// Sole producer cursor. World commits and output admission are distinct:
/// an admission error retains the committed identity and terminates this stream.
pub struct Publisher {
    current: CommitIdentity,
    visual_base: CommitIdentity,
    failed: bool,
}
impl Publisher {
    pub fn new(session: &str, revision: &str, tick: u64) -> Result<Self, String> {
        let current = CommitIdentity::initial(session, revision, tick);
        current.validate().map_err(str::to_owned)?;
        Ok(Self {
            visual_base: current.clone(),
            current,
            failed: false,
        })
    }
    pub fn identity(&self) -> &CommitIdentity {
        &self.current
    }
    pub fn ensure_open(&self) -> Result<(), String> {
        if self.failed {
            Err("NATIVE_DELIVERY_REOPEN_REQUIRED".into())
        } else {
            Ok(())
        }
    }
    pub fn advance(
        &mut self,
        session: &str,
        revision: &str,
        tick: u64,
        kind: CommitKind,
    ) -> Result<CommitIdentity, String> {
        self.ensure_open()?;
        self.current = self
            .current
            .next(session, revision, tick, kind)
            .map_err(str::to_owned)?;
        Ok(self.current.clone())
    }
    pub fn bind_tick(&mut self, frame: &mut CommittedFrame) -> Result<(), String> {
        self.ensure_open()?;
        if frame.identity != self.current {
            return Err("NATIVE_COMMIT_PROJECTION_IDENTITY".into());
        }
        if let Some(job) = frame
            .shared_snapshot
            .as_mut()
            .and_then(|p| p.display.as_mut())
        {
            job.identity = self.current.clone();
        }
        if let Some(preparation) = &mut frame.preparation {
            preparation.identity = self.current.clone();
        }
        if let Some(snapshot) = &mut frame.snapshot {
            stamp(snapshot, &self.current);
        } else {
            frame.render_base = Some(self.visual_base.clone());
        }
        self.visual_base = self.current.clone();
        Ok(())
    }
    pub fn bind_receipt(&mut self, receipt: &mut PersistenceReceipt) -> Result<(), String> {
        self.ensure_open()?;
        if receipt.identity != self.current {
            return Err("NATIVE_COMMIT_PROJECTION_IDENTITY".into());
        }
        if let Some(snapshot) = &mut receipt.snapshot {
            stamp(snapshot, &self.current);
            self.visual_base = self.current.clone();
        }
        Ok(())
    }
    pub fn reject_frame(&mut self, frame: &CommittedFrame, error: &str) -> String {
        self.failed = true;
        if ai_game_presentation::budget::rejection(error).is_some() {
            return error.into();
        }
        ai_game_presentation::budget::rejected_frame(frame, error)
    }
    pub fn reject_receipt(&mut self, receipt: &PersistenceReceipt, error: &str) -> String {
        self.failed = true;
        if ai_game_presentation::budget::rejection(error).is_some() {
            return error.into();
        }
        ai_game_presentation::budget::rejected(
            &receipt.identity,
            "persistence",
            error,
            usize::from(receipt.ui.is_some()),
            receipt.audio.is_some(),
            Some(&receipt.receipt),
            vec![],
        )
    }
    /// Projection may fail after authority commits but before a frame exists.
    /// Preserve applied input and undispatched requests, then retire this stream.
    pub fn reject_unpublished_tick(
        &mut self,
        session: &str,
        revision: &str,
        tick: u64,
        error: &str,
        input_rejections: Vec<ai_game_runtime::input::InputRejection>,
        requests: Vec<ai_game_runtime::native_execution::PersistenceRequest>,
    ) -> Result<String, String> {
        if self.current.tick != tick
            || self.current.session != session
            || self.current.execution_revision != revision
        {
            self.advance(session, revision, tick, CommitKind::Tick)?;
        }
        self.failed = true;
        let mut rejected: Value = serde_json::from_str(&ai_game_presentation::budget::rejected(
            &self.current,
            "tick",
            error,
            0,
            false,
            None,
            requests.iter().map(|r| r.id.as_str()).collect(),
        ))
        .expect("structured rejection");
        rejected["inputRejections"] = json!(input_rejections);
        Ok(rejected.to_string())
    }
    pub fn admit_tick(
        &mut self,
        frame: &CommittedFrame,
        limit: usize,
    ) -> Result<usize, String> {
        self.ensure_open()?;
        ai_game_presentation::budget::frame_bytes(frame, limit)
            .map_err(|error| self.reject_frame(frame, &error))
    }
    pub fn admit_receipt(
        &mut self,
        receipt: &PersistenceReceipt,
        limit: usize,
    ) -> Result<usize, String> {
        self.ensure_open()?;
        ai_game_presentation::budget::receipt_bytes(receipt, limit)
            .map_err(|error| self.reject_receipt(receipt, &error))
    }

    pub fn admit_refresh(
        &mut self,
        refresh: &ProjectionRefresh,
        limit: usize,
    ) -> Result<usize, String> {
        self.ensure_open()?;
        if refresh.identity != self.current {
            return Err("NATIVE_PROJECTION_REFRESH_FAILED".into());
        }
        let bytes =
            ai_game_presentation::budget::refresh_bytes(refresh, limit).map_err(|error| {
                self.failed = true;
                ai_game_presentation::budget::rejected(
                    &self.current,
                    "refresh",
                    &error,
                    0,
                    false,
                    None,
                    vec![],
                )
            })?;
        self.visual_base = self.current.clone();
        Ok(bytes)
    }
}


#[cfg(test)]
#[path = "output_tests.rs"]
mod tests;

use ai_game_presentation::read_model::ReadModel;

/// A temporary disjoint borrow, not another output owner or orchestration layer.
/// Consumers can capture output without gaining mutable authority/read-model access.
pub struct ProjectionPorts<'a> {
    pub source: &'a ReadModel,
    pub runtime: &'a ai_game_runtime::execution::WorldRuntime,
    pub visual: &'a mut ai_game_presentation::projection::Projection,
    pub audio: &'a mut ai_game_presentation::audio::projection::AudioProjection,
}
