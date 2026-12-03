//! Counters at real device allocation sites; no inferred frame/performance claim.
#[derive(Debug, Default, Clone, Copy, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Work {
    pub buffer_allocations: u64,
    pub initial_upload_bytes: u64,
}
impl Work {
    pub fn allocated(&mut self, bytes: usize) {
        self.buffer_allocations = self.buffer_allocations.saturating_add(1);
        self.initial_upload_bytes = self.initial_upload_bytes.saturating_add(bytes as u64);
    }
}
