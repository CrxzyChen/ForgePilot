//! Interaction diagnostics only; sequence and timestamps never enter guest input state.
use serde_json::{Value, json};
use std::{
    collections::VecDeque,
    sync::{Arc, Mutex},
    time::Instant,
};

const TRACE_CAPACITY: usize = 4096;
struct Audit {
    started: Instant,
    capture: bool,
    accepted: u64,
    rejected: u64,
    submitted: u64,
    applied: u64,
    cancelled: u64,
    queue_peak: usize,
    truncated: u64,
    events: VecDeque<Value>,
}
impl Default for Audit {
    fn default() -> Self {
        Self {
            started: Instant::now(),
            capture: false,
            accepted: 0,
            rejected: 0,
            submitted: 0,
            applied: 0,
            cancelled: 0,
            queue_peak: 0,
            truncated: 0,
            events: VecDeque::new(),
        }
    }
}
impl Audit {
    pub fn enable_capture(&mut self) {
        self.capture = true;
    }
    fn record(&mut self, mut event: Value) {
        if !self.capture {
            return;
        }
        event["atMicros"] = json!(self.started.elapsed().as_micros() as u64);
        if self.events.len() == TRACE_CAPACITY {
            self.events.pop_front();
            self.truncated += 1;
        }
        self.events.push_back(event);
    }
    pub fn accept(
        &mut self,
        action: &str,
        value: f64,
        tick: u64,
        queued: usize,
        origin: &str,
    ) -> u64 {
        self.accepted += 1;
        self.queue_peak = self.queue_peak.max(queued);
        if self.capture {
            self.record(json!({"stage":"accepted","sequence":self.accepted,
            "action":action,"value":value,"tick":tick,"origin":origin}));
        }
        self.accepted
    }
    pub fn reject(&mut self, action: &str, value: f64, tick: u64, code: &str) {
        self.rejected += 1;
        if self.capture {
            self.record(
                json!({"stage":"rejected","action":action,"value":value,"tick":tick,"code":code}),
            );
        }
    }
    fn frame(&mut self, stage: &str, inputs: &[Value], tick: u64) {
        for input in inputs {
            let Some(sequence) = input.get("auditSequence").and_then(Value::as_u64) else {
                continue;
            };
            match stage {
                "submitted" => self.submitted += 1,
                "applied" => self.applied += 1,
                "cancelled" => self.cancelled += 1,
                _ => unreachable!(),
            }
            if self.capture {
                self.record(json!({"stage":stage,"sequence":sequence,"tick":tick}));
            }
        }
    }
    pub fn submitted(&mut self, inputs: &[Value], tick: u64) {
        self.frame("submitted", inputs, tick);
    }
    pub fn applied(&mut self, inputs: &[Value], tick: u64) {
        self.frame("applied", inputs, tick);
    }
    pub fn cancelled(&mut self, inputs: &[Value], tick: u64) {
        self.frame("cancelled", inputs, tick);
    }
    pub fn applied_count(&self) -> u64 {
        self.applied
    }
    pub fn report(&self) -> Value {
        json!({"accepted":self.accepted,"rejected":self.rejected,"submitted":self.submitted,
            "applied":self.applied,"cancelled":self.cancelled,"queuePeak":self.queue_peak,
            "captureEnabled":self.capture,"traceCapacity":TRACE_CAPACITY,"truncatedEvents":self.truncated,
            "events":self.events,"scope":"Window input acceptance and committed native Tick application; host monotonic time, not guest time or input-to-visible timing"})
    }
}

/// Window acceptance and host-thread commitment share one ordered, bounded audit.
/// This contains diagnostics only; no guest/world state crosses the lock.
#[derive(Clone, Default)]
pub struct NativeInputAudit(Arc<Mutex<Audit>>);
impl NativeInputAudit {
    pub fn enable_capture(&mut self) {
        self.0.lock().expect("input audit").enable_capture();
    }
    pub fn accept(
        &mut self,
        action: &str,
        value: f64,
        tick: u64,
        queued: usize,
        origin: &str,
    ) -> u64 {
        self.0
            .lock()
            .expect("input audit")
            .accept(action, value, tick, queued, origin)
    }
    pub fn reject(&mut self, action: &str, value: f64, tick: u64, code: &str) {
        self.0
            .lock()
            .expect("input audit")
            .reject(action, value, tick, code);
    }
    pub fn committed(
        &mut self,
        inputs: &[Value],
        tick: u64,
        rejections: &[ai_game_runtime::input::InputRejection],
    ) {
        let mut audit = self.0.lock().expect("input audit");
        for (index, input) in inputs.iter().enumerate() {
            if let Some(rejection) = rejections.iter().find(|r| r.index == index) {
                audit.frame("cancelled", std::slice::from_ref(input), tick);
                audit.record(json!({"stage":"commit-rejected","sequence":input["auditSequence"],"tick":tick,"code":rejection.code}));
            } else {
                audit.frame("applied", std::slice::from_ref(input), tick);
            }
        }
    }
    pub fn submitted(&mut self, inputs: &[Value], tick: u64) {
        self.0.lock().expect("input audit").submitted(inputs, tick);
    }
    pub fn applied(&mut self, inputs: &[Value], tick: u64) {
        self.0.lock().expect("input audit").applied(inputs, tick);
    }
    pub fn cancelled(&mut self, inputs: &[Value], tick: u64) {
        self.0.lock().expect("input audit").cancelled(inputs, tick);
    }
    pub fn applied_count(&self) -> u64 {
        self.0.lock().expect("input audit").applied_count()
    }
    pub fn report(&self) -> Value {
        self.0.lock().expect("input audit").report()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn native_input_audit_is_bounded_and_distinguishes_rejection_from_acceptance() {
        let mut audit = NativeInputAudit::default();
        assert_eq!(audit.accept("input:move", 1., 0, 1, "key"), 1);
        assert_eq!(audit.report()["events"], json!([]));
        audit.enable_capture();
        for tick in 0..4200 {
            audit.reject("input:move", 1., tick, "NATIVE_INPUT_QUEUE_LIMIT");
        }
        let report = audit.report();
        assert_eq!(report["accepted"], 1);
        assert_eq!(report["rejected"], 4200);
        assert_eq!(report["events"].as_array().unwrap().len(), TRACE_CAPACITY);
        assert_eq!(report["truncatedEvents"], 104);
        assert_eq!(report["events"][0]["tick"], 104);
    }
}
