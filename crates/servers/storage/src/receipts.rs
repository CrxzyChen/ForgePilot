use serde_json::Value;
use std::collections::VecDeque;

/// Bounded idempotent outcomes across session replacement. Runtime pending
/// requests remain authoritative; a repeated delivery does not repeat file I/O.
#[derive(Default, Debug)]
pub struct Receipts(VecDeque<(String, String, Value)>);
impl Receipts {
    pub fn record(&mut self, session: &str, receipt: &Value) {
        let id = receipt["requestId"].as_str().expect("identified receipt");
        self.0
            .push_back((session.into(), id.into(), receipt.clone()));
        while self.0.len() > 16 {
            self.0.pop_front();
        }
    }
    pub fn find(&self, session: &str, id: &str) -> Option<Value> {
        self.0
            .iter()
            .find(|(s, r, _)| s == session && r == id)
            .map(|(_, _, receipt)| receipt.clone())
    }
}
