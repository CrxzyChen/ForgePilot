//! Explicit recovery UI; guest failures never trigger automatic save or retry.
use crate::GameHost;
use serde_json::{Value, json};
use std::time::Instant;

impl GameHost {
    pub(super) fn native_recovery_title(&self) -> String {
        let name = &self.package.project.name;
        if self.application.replacement.failure().is_none() {
            return name.clone();
        }
        if self.application.replacement.recovery_id().is_some() {
            return format!("{name} — Loading save… | Esc: close");
        }
        if self.application.replacement.recovery_failed() {
            return format!("{name} — Save could not be loaded | F9: retry | Esc: close");
        }
        match self.application.replacement.recovery_slot() {
            Some(slot) => format!("{name} — Game stopped | F9: load {slot} | Esc: close"),
            None => format!("{name} — Game stopped; no save completed this session | Esc: close"),
        }
    }
    pub(super) fn refresh_native_recovery_title(&self) {
        if let Some(window) = &self.window {
            window.set_title(&self.native_recovery_title());
        }
    }
    pub(super) fn suspend_native_failure(&mut self, error: &str) -> bool {
        let detail: Value = serde_json::from_str(error).unwrap_or(Value::Null);
        if !matches!(
            detail["code"].as_str(),
            Some("SDK_SYSTEM_FAILED" | "SDK_EXECUTION_TIMEOUT" | "SDK_SESSION_FAILED")
        ) {
            return false;
        }
        if let Some(profile) = self
            .render_output
            .as_mut()
            .and_then(|o| o.complete_frame_profile.as_mut())
        {
            profile.boundary("session-failed");
        }
        self.application.replacement.stop(error, !self.application.schedule.paused());
        let now = Instant::now();
        self.application.schedule.pause(now);
        self.application.schedule.restored(now, &mut self.last_tick);
        let submitted = std::mem::take(&mut self.native_submitted_inputs);
        let queued = std::mem::take(&mut self.interaction.pending);
        self.interaction.audit.cancelled(&submitted, self.tick);
        self.interaction.audit.cancelled(&queued, self.tick);
        self.interaction.terminate();
        self.cancel_native_persistence(false);
        self.refresh_native_recovery_title();
        eprintln!(
            "{}",
            json!({"kind":"native-failure/1","tick":self.tick,"diagnostic":detail,
            "cancelledSubmittedInputs":submitted,"cancelledQueuedInputs":queued,
            "recoverySlot":self.application.replacement.recovery_slot()})
        );
        true
    }
    pub(super) fn request_native_recovery(&mut self) -> Result<(), String> {
        let (id, slot) = self.application.replacement.recovery_request()?;
        self.native_worker
            .as_mut()
            .ok_or("NATIVE_WORKER_MISSING")?
            .submit_persistence(&id, &slot, true)?;
        self.application.replacement.recovery_submitted(id);
        self.refresh_native_recovery_title();
        Ok(())
    }
}
