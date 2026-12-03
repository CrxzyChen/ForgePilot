//! Bounded storage request and receipt accounting; session recovery belongs to replacement.
use serde_json::{Value, json};
use std::collections::VecDeque;
#[derive(Default)]
pub struct Controller {
    pub pending: VecDeque<(String, String)>,
    pub in_flight: Option<(String, String)>,
    pub receipts: VecDeque<Value>,
    pub last_inputs: Vec<ai_game_runtime::native_execution::PersistenceInput>,
}

impl Controller {
    pub fn accept_frame(
        &mut self,
        frame: &mut ai_game_presentation::frame::CommittedFrame,
        scheduled: bool,
    ) -> Result<(), String> {
        if !scheduled {
            let session = &frame.identity.session;
            let mut pending = self.pending.clone();
            for request in &frame.reliable.persistence_requests {
                if !pending
                    .iter()
                    .chain(self.in_flight.iter())
                    .any(|(s, id)| s == session && id == &request.id)
                {
                    if pending.len() >= 16 {
                        return Err("NATIVE_SAVE_QUEUE_LIMIT".into());
                    }
                    pending.push_back((session.clone(), request.id.clone()));
                }
            }
            self.pending = pending;
        }
        self.last_inputs = std::mem::take(&mut frame.reliable.persistence_inputs);
        Ok(())
    }
    pub fn validate_receipt(&self, receipt: &Value) -> Result<(), String> {
        if let Some((session, id)) = &self.in_flight {
            if receipt["originSession"] != *session || receipt["requestId"] != *id {
                return Err("NATIVE_SAVE_RECEIPT_IDENTITY".into());
            }
        }
        Ok(())
    }
    pub fn admit_receipt(&mut self, receipt: &Value) -> Result<(), String> {
        self.validate_receipt(receipt)?;
        self.in_flight.take();
        Ok(())
    }
    pub fn complete(&mut self, receipt: &Value) {
        if let Some(cancelled) = receipt["cancelled"].as_array() {
            for item in cancelled {
                self.record(item.clone());
            }
        }
    }
    pub fn cancel(&mut self, inflight: bool) {
        self.cancel_queue();
        if inflight && let Some((session, id)) = self.in_flight.take() {
            self.record(json!({"originSession":session,"requestId":id,"status":"failed","code":"NATIVE_SAVE_CANCELLED"}));
        }
    }
    pub fn record(&mut self, receipt: Value) {
        self.receipts.push_back(receipt);
        while self.receipts.len() > 16 {
            self.receipts.pop_front();
        }
    }
    pub fn cancel_queue(&mut self) {
        while let Some((session, id)) = self.pending.pop_front() {
            self.record(json!({"originSession":session,"requestId":id,"status":"failed","code":"NATIVE_SAVE_CANCELLED"}));
        }
    }
}
