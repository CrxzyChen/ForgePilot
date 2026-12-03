//! Exceptional projection repair. Reliable commits remain owned and ordered;
//! neither simulation nor one-shot output is replayed to obtain a new baseline.
use crate::delivery_budget as budget;
use crate::GameHost;
use ai_game_presentation::frame::CommittedFrame;
use ai_game_presentation::frame::PersistenceReceipt;
use ai_game_presentation::frame::ProjectionRefresh;
use ai_game_runtime::commit::{CommitIdentity, CommitKind};
use serde::Serialize;
use serde_json::{Value, json};
use std::time::{Duration, Instant};

pub(crate) const PENDING_LIMIT: usize = 8;
const PENDING_BYTES: usize = 32 * 1024 * 1024;
const MAX_AGE: Duration = Duration::from_secs(5);
enum Pending {
    Frame(CommittedFrame, Vec<Value>),
    Persistence(PersistenceReceipt),
}
impl Pending {
    fn bytes(&self) -> Result<usize, String> {
        match self {
            Self::Frame(f, inputs) => {
                Ok(budget::frame_bytes(f, budget::frame_limit())? + budget::input_bytes(inputs)?)
            }
            Self::Persistence(r) => budget::receipt_bytes(r, budget::reservation()),
        }
    }
    fn disposition(&self, outcome: &str) -> Value {
        match self {
            Self::Frame(f, _) => json!({"identity":f.identity,"outcome":outcome,
                "audioPackets":u64::from(f.audio.is_some()),"uiUpdates":f.reliable.ui.len()}),
            Self::Persistence(r) => json!({"identity":r.identity,"outcome":outcome,
                "persistenceReceipt":receipt_summary(&r.receipt)}),
        }
    }
}
// Never retain a rejected world/checkpoint inside terminal diagnostics.
fn receipt_summary(receipt: &Value) -> Value {
    let mut result = json!({"details":"terminal-summary"});
    for key in ["requestId", "originSession", "status", "slot", "code"] {
        if let Some(s) = receipt[key].as_str() {
            result[key] = json!(s.chars().take(256).collect::<String>());
        }
    }
    if let Some(tick) = receipt["tick"].as_u64() {
        result["tick"] = json!(tick);
    }
    result
}
pub(crate) struct Recovery {
    request: u64,
    cursor: CommitIdentity,
    pending: Vec<(Pending, usize)>,
    started: Instant,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Stats {
    capacity_bytes: usize,
    pending_bytes: usize,
    peak_bytes: usize,
    failure: Option<String>,
    rejected: Option<Value>,
    terminal: Option<Value>,
    requested: u64,
    completed: u64,
    peak_pending: usize,
    frames: u64,
    audio_packets: u64,
    ui_updates: u64,
}
impl Default for Stats {
    fn default() -> Self {
        Self {
            capacity_bytes: PENDING_BYTES,
            pending_bytes: 0,
            peak_bytes: 0,
            failure: None,
            rejected: None,
            terminal: None,
            requested: 0,
            completed: 0,
            peak_pending: 0,
            frames: 0,
            audio_packets: 0,
            ui_updates: 0,
        }
    }
}
impl GameHost {
    pub(crate) fn projection_deadline(&self) -> Option<Instant> {
        self.native_projection_recovery
            .as_ref()
            .map(|r| r.started + MAX_AGE)
    }
    fn fail_projection(&mut self, code: String) -> String {
        self.native_projection_stats
            .failure
            .get_or_insert_with(|| code.clone());
        if let Some(worker) = &mut self.native_worker {
            worker.request_cancel();
        }
        code
    }
    pub(crate) fn check_projection_deadline(&mut self, now: Instant) -> Result<(), String> {
        if let Some(code) = &self.native_projection_stats.failure {
            return Err(code.clone());
        }
        if self.application.cancel_requested_at().is_none()
            && self.projection_deadline().is_some_and(|d| now >= d)
        {
            return Err(self.fail_projection("NATIVE_REFRESH_TIMEOUT".into()));
        }
        Ok(())
    }
    fn stage_projection_commit(&mut self, pending: Pending) -> Result<(), String> {
        if let Err(error) = self.check_projection_deadline(Instant::now()) {
            self.native_projection_stats
                .rejected
                .get_or_insert_with(|| pending.disposition("rejected-before-presentation"));
            return Err(error);
        }
        let charged = pending.bytes();
        let error = match &charged {
            Err(e) => Some(e.clone()),
            Ok(bytes) if self.native_projection_stats.pending_bytes + bytes > PENDING_BYTES => {
                Some("NATIVE_REFRESH_PENDING_BYTES".into())
            }
            _ if self
                .native_projection_recovery
                .as_ref()
                .is_some_and(|r| r.pending.len() >= PENDING_LIMIT) =>
            {
                Some("NATIVE_REFRESH_PENDING_LIMIT".into())
            }
            _ => None,
        };
        if let Some(error) = error {
            self.native_projection_stats.rejected =
                Some(pending.disposition("rejected-before-presentation"));
            return Err(self.fail_projection(error));
        }
        let recovery = self
            .native_projection_recovery
            .as_mut()
            .ok_or("NATIVE_REFRESH_NOT_REQUESTED")?;
        if recovery.pending.len() >= PENDING_LIMIT {
            return Err("NATIVE_REFRESH_PENDING_LIMIT".into());
        }
        let (identity, tick, kind, audio, snapshot, base) = match &pending {
            Pending::Frame(frame, _) => {
                frame.identity.validate().map_err(str::to_owned)?;
                (
                    &frame.identity,
                    frame.identity.tick,
                    CommitKind::Tick,
                    frame.audio.as_ref(),
                    frame.projection(),
                    frame.render_base.as_ref(),
                )
            }
            Pending::Persistence(r) => (
                &r.identity,
                r.tick,
                if r.snapshot.is_some() {
                    CommitKind::Replacement
                } else {
                    CommitKind::Control
                },
                r.audio.as_ref(),
                r.snapshot.as_ref(),
                None,
            ),
        };
        crate::commit_identity::validate_header(
            &recovery.cursor,
            identity,
            tick,
            kind,
            audio,
        )?;
        match kind {
            CommitKind::Control => {
                if snapshot.is_some() || audio.is_some() {
                    return Err("NATIVE_COMMIT_CONTROL_OUTPUT".into());
                }
            }
            _ => {
                crate::commit_identity::validate_repair_projection(identity, base, snapshot)?
            }
        }
        recovery.cursor = identity.clone();
        let bytes = charged?;
        recovery.pending.push((pending, bytes));
        self.native_projection_stats.pending_bytes += bytes;
        self.native_projection_stats.peak_bytes = self
            .native_projection_stats
            .peak_bytes
            .max(self.native_projection_stats.pending_bytes);
        self.native_projection_stats.peak_pending = self
            .native_projection_stats
            .peak_pending
            .max(recovery.pending.len());
        Ok(())
    }
    pub(crate) fn receive_native_frame(&mut self, frame: CommittedFrame) -> Result<(), String> {
        if let Err(error) = self.check_projection_deadline(Instant::now()) {
            self.native_projection_stats
                .rejected
                .get_or_insert_with(|| {
                    Pending::Frame(frame, vec![]).disposition("rejected-before-presentation")
                });
            return Err(error);
        }
        if self.native_debug_controls
            && self.native_projection_fault_once
            && frame.render_base.is_some()
        {
            self.native_projection_fault_once = false;
            self.render_input.clear();
            self.view.replace_snapshot(None);
        }
        if self.native_projection_recovery.is_none() {
            let check = self.validate_native_commit(
                &frame.identity,
                frame.identity.tick,
                CommitKind::Tick,
                frame.projection(),
                frame.render_base.as_ref(),
                frame.audio.as_ref(),
            );
            if check.as_ref().err().map(String::as_str) != Some("NATIVE_COMMIT_REFRESH_REQUIRED") {
                return self.commit_native_frame(frame);
            }
            frame.identity.validate().map_err(str::to_owned)?;
            let cursor = self
                .native_commit_identity
                .clone()
                .ok_or("NATIVE_COMMIT_INITIAL_REQUIRED")?;
            // The ordinary window uses the independent host. Its barrier accounts
            // for queued and in-flight work before generating the full projection.
            let worker = self.native_worker.as_mut().ok_or("NATIVE_WORKER_MISSING")?;
            let control = worker
                .scheduled_control()
                .ok_or("NATIVE_COMMIT_REFRESH_REQUIRED")?;
            let request = self
                .native_projection_stats
                .requested
                .checked_add(1)
                .ok_or("NATIVE_REFRESH_REQUEST_LIMIT")?;
            let request = if self.application.cancel_requested_at().is_some() {
                0
            } else {
                control.request_projection_refresh(request)?;
                self.native_projection_stats.requested = request;
                request
            };
            self.native_projection_recovery = Some(Recovery {
                request,
                cursor,
                pending: Vec::new(),
                started: Instant::now(),
            });
        }
        let inputs = self.native_worker.as_mut().unwrap().take_committed_inputs();
        self.stage_projection_commit(Pending::Frame(frame, inputs))
    }
    pub(crate) fn receive_native_persistence(
        &mut self,
        receipt: PersistenceReceipt,
    ) -> Result<(), String> {
        if let Err(error) = self.check_projection_deadline(Instant::now()) {
            self.native_projection_stats
                .rejected
                .get_or_insert_with(|| {
                    Pending::Persistence(receipt).disposition("rejected-before-presentation")
                });
            return Err(error);
        }
        if self.native_projection_recovery.is_some() {
            self.stage_projection_commit(Pending::Persistence(receipt))
        } else {
            self.commit_native_persistence(receipt)
        }
    }
    pub(crate) fn receive_projection_refresh(
        &mut self,
        refresh: ProjectionRefresh,
    ) -> Result<(), String> {
        if let Err(error) = self.check_projection_deadline(Instant::now()) {
            self.native_projection_stats.rejected.get_or_insert_with(||json!({"identity":refresh.identity,"outcome":"refresh-rejected-before-presentation"}));
            return Err(error);
        }
        let recovery = self
            .native_projection_recovery
            .as_ref()
            .ok_or("NATIVE_REFRESH_NOT_REQUESTED")?;
        if self.application.is_closed()
            || refresh.request != recovery.request
            || refresh.identity != recovery.cursor
        {
            return Err("NATIVE_REFRESH_RESPONSE_IDENTITY".into());
        }
        if let Err(error) = if refresh.pending_scene.is_some() {
            Err("NATIVE_REFRESH_SCENE_OWNER_REQUIRED".to_owned())
        } else if refresh.snapshot["status"] == "failed" {
            refresh.validate_snapshot()
        } else {
            Ok(())
        } {
            self.native_projection_stats.rejected = Some(
                json!({"identity":refresh.identity,"outcome":"refresh-rejected-before-presentation"}),
            );
            return Err(self.fail_projection(error));
        }
        crate::commit_identity::validate_projection(
            &refresh.identity,
            None,
            Some(&refresh.snapshot),
            None,
        )?;
        // A foreign/stale response above is rejected without changing the
        // pending repair. Only this matching completed result may fail its
        // materialization budget and terminate the active projection stream.
        if let Err(error) = budget::refresh_bytes(&refresh, budget::frame_limit()) {
            self.native_projection_stats.rejected = Some(
                json!({"identity":refresh.identity,"outcome":"refresh-rejected-before-presentation"}),
            );
            return Err(self.fail_projection(error));
        }
        // Closing has already retired audio ownership. Preserve explicit terminal
        // dispositions instead of reporting suppressed outputs as presented.
        if self.application.cancel_requested_at().is_some() {
            return Ok(());
        }
        // No mutations preceded validation of the complete stream and refresh.
        // A frame callback cannot render during this synchronous drain. Audio/UI
        // retain their original ordered packets, not a synthesized latest state.
        while !self
            .native_projection_recovery
            .as_ref()
            .unwrap()
            .pending
            .is_empty()
        {
            let (item, bytes) = self
                .native_projection_recovery
                .as_mut()
                .unwrap()
                .pending
                .remove(0);
            self.native_projection_stats.pending_bytes -= bytes;
            let failed = item.disposition("presentation-application-failed");
            let applied = match item {
                Pending::Frame(frame, inputs) => {
                    self.native_projection_stats.frames += 1;
                    self.native_projection_stats.audio_packets += u64::from(frame.audio.is_some());
                    self.native_projection_stats.ui_updates += frame.reliable.ui.len() as u64;
                    self.apply_native_frame(frame, Some(inputs), true)
                }
                Pending::Persistence(receipt) => self.commit_native_persistence(receipt),
            };
            if let Err(error) = applied {
                self.native_projection_stats.rejected = Some(failed);
                return Err(self.fail_projection(error));
            }
            if self.application.replacement.awaiting_render() {
                // Continue this already validated reliable stream after the GPU
                // replacement barrier; never acknowledge a partially applied repair.
                self.application.replacement.defer_refresh(refresh)?;
                return Ok(());
            }
        }
        if self.native_commit_identity.as_ref() != Some(&refresh.identity) {
            return Err("NATIVE_REFRESH_COMMIT_FRONTIER".into());
        }
        self.render_input.clear();
        self.view.replace_snapshot(Some(refresh.snapshot.into()));
        self.render_frame_changed = true;
        self.render_input.controller = refresh.controller.map(std::sync::Arc::new);
        let control = self
            .native_worker
            .as_ref()
            .and_then(|w| w.scheduled_control())
            .ok_or("NATIVE_WORKER_MISSING")?;
        if let Some(visual) = control.visual() {
            visual.install(
                self.view.snapshot
                    .clone()
                    .ok_or("VISUAL_REFRESH_MISSING")?,
                self.render_input.controller.clone(),
                self.render_input.versions.clone(),
            )?;
        }
        control.projection_refreshed(refresh.request)?;
        self.native_projection_stats.completed += 1;
        self.native_projection_recovery = None;
        self.report_native_debug("projection-refreshed");
        if let Some(window) = &self.window {
            window.request_redraw();
        }
        Ok(())
    }
    pub(crate) fn terminate_projection_refresh(&mut self) -> Option<Value> {
        let recovery = self.native_projection_recovery.take()?;
        let failure = self.native_projection_stats.failure.as_ref();
        let outcome = if failure.is_some() {
            "rejected-before-presentation"
        } else {
            "cancelled-before-presentation"
        };
        let commits = recovery
            .pending
            .into_iter()
            .map(|(p, _)| p.disposition(outcome))
            .collect::<Vec<_>>();
        self.native_projection_stats.pending_bytes = 0;
        let terminal = json!({"version":"player-projection-refresh/1","request":recovery.request,
            "status":if failure.is_some(){"failed"}else{"cancelled"},"code":failure,
            "rejected":self.native_projection_stats.rejected,"commits":commits});
        self.native_projection_stats.terminal = Some(terminal.clone());
        Some(terminal)
    }
}
