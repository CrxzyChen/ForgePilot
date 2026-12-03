//! Neutral input stream contract. A permit is host authority, never content data.
use super::StreamFormat;
use std::sync::{Arc, atomic::{AtomicBool, Ordering}};

#[derive(Clone)]
pub struct InputPermit(Arc<AtomicBool>, Option<std::time::Instant>);
impl InputPermit {
    /// Host calls only after explicit user consent. Not deserializable or in the SDK.
    pub fn granted() -> Self { Self(Arc::new(AtomicBool::new(true)), None) }
    pub fn granted_until(deadline: std::time::Instant) -> Self { Self(Arc::new(AtomicBool::new(true)), Some(deadline)) }
    pub fn revoke(&self) { self.0.store(false, Ordering::Release); }
    pub fn live(&self) -> bool { self.0.load(Ordering::Acquire) && self.1.is_none_or(|t| std::time::Instant::now() < t) }
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum InputFailure { PermissionDenied, DeviceLost, Overflow, InvalidPcm, Retired }
pub trait InputSink: Send + Sync + 'static {
    /// Borrowed interleaved samples; the callback must not allocate or wait.
    fn push(&self, samples: &[f32]);
    fn fail(&self, reason: InputFailure);
}
pub trait InputStream {
    fn retire(&mut self) -> Result<(), String>;
}
pub trait InputBackend {
    type Stream: InputStream;
    fn inventory(&mut self) -> Result<Vec<super::EndpointInfo>, String>;
    fn format(&self, key: &str) -> Result<StreamFormat, String>;
    fn start(&mut self, key: &str, format: StreamFormat, permit: InputPermit,
        sink: Arc<dyn InputSink>) -> Result<Self::Stream, String>;
}
