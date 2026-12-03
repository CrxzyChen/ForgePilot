//! Application lifecycle and replacement coordination. Only control handles and
//! bounded receipt metadata live here; each service retires its own resources.
use crate::replacement::Replacement;
use crate::persistence::delivery::Controller;
use crate::schedule::{Control, Schedule};
use serde_json::{Value, json};
use std::time::Instant;

pub trait CancelWorker {
    fn request_cancel(&mut self);
    fn in_flight(&self) -> bool;
}
pub struct GameSession<C: Control> {
    pub lifecycle: crate::lifecycle::Lifecycle,
    pub replacement: Replacement,
    pub schedule: Schedule<C>,
    pub persistence: Controller,
    closed: bool,
    close_requested_at: Option<Instant>,
    cancel_requested_at: Option<Instant>,
    pub control_receipt: Option<Value>,
    pub close_receipt: Option<Value>,
    pub cancel_receipt: Option<Value>,
}
impl<C: Control> Default for GameSession<C> {
    fn default() -> Self {
        Self { lifecycle: Default::default(), replacement: Replacement::default(), schedule: Schedule::default(),
            persistence: Controller::default(), closed: false, close_requested_at: None,
            cancel_requested_at: None, control_receipt: None, close_receipt: None,
            cancel_receipt: None }
    }
}
impl<C: Control> GameSession<C> {
    pub fn is_closed(&self) -> bool { self.closed }
    pub fn close_requested_at(&self) -> Option<Instant> { self.close_requested_at }
    pub fn cancel_requested_at(&self) -> Option<Instant> { self.cancel_requested_at }
    /// Preserve the original cancellation order and idempotence. Device callbacks
    /// only request retirement; they never gain access to authoritative state.
    pub fn cancel<W: CancelWorker>(
        &mut self, worker: Option<&mut W>, close_audio: impl FnOnce(),
        requested: impl FnOnce(), tick: u64, pending_inputs: usize, submitted_inputs: usize,
    ) -> Result<bool, String> {
        if self.cancel_requested_at.is_some() { return Ok(false); }
        if self.closed { return Err("NATIVE_WORKER_CLOSED".into()); }
        let worker = worker.ok_or("NATIVE_WORKER_MISSING")?;
        let sent = Instant::now();
        worker.request_cancel();
        close_audio();
        self.schedule.pause(sent);
        self.cancel_requested_at = Some(sent);
        requested();
        self.cancel_receipt = Some(json!({"operation":"cancel","accepted":true,
            "status":"pending","tick":tick,"acknowledgedMs":sent.elapsed().as_secs_f64()*1000.,
            "pendingInputs":pending_inputs,"inFlight":worker.in_flight(),
            "submittedInputCount":submitted_inputs}));
        Ok(true)
    }
    pub fn request_close(&mut self, sent: Instant, tick: u64, in_flight: bool) {
        self.close_requested_at = Some(sent);
        self.close_receipt = Some(json!({"acknowledgedMs":sent.elapsed().as_secs_f64()*1000.,
            "inFlight":in_flight,"tick":tick,"status":"pending"}));
    }
    pub fn complete_close(&mut self) {
        if let Some(receipt) = &mut self.close_receipt {
            receipt["status"] = json!("completed");
            receipt["ok"] = json!(true);
            receipt["workerCompletedMs"] = json!(self.close_requested_at.unwrap().elapsed().as_secs_f64() * 1000.);
        }
    }
    pub fn complete_cancel(&mut self, tick: u64, pending_inputs: usize) {
        if let Some(receipt) = &mut self.cancel_receipt {
            receipt["status"] = json!("completed");
            receipt["tick"] = json!(tick);
            receipt["completedMs"] = json!(self.cancel_requested_at.unwrap().elapsed().as_secs_f64() * 1000.);
            receipt["pendingInputs"] = json!(pending_inputs);
        }
    }
    /// Every retirement attempt has already run. Always join the execution owner,
    /// even after a device/UI failure; preserve the original first-error ordering.
    pub fn finish_retirement(&mut self, render: Result<(), String>, ui: Result<(), String>,
        audio: Result<(), String>, join: impl FnOnce() -> Result<(), String>) -> Result<(), String> {
        self.closed = true;
        let worker = join();
        render.and(ui).and(audio).and(worker)
    }
    #[cfg(feature = "inspection")]
    pub fn force_closed_for_test(&mut self) { self.closed = true; }
}

#[cfg(test)]
#[path = "session_tests.rs"]
mod tests;
