//! Device inventory metadata. Voices, buses and playback order belong above.
pub mod input;
#[derive(Debug)]
pub struct EndpointInfo {
    pub key: String,
    pub label: String,
    pub is_default: bool,
    pub available: bool,
}

use std::sync::{
    Arc,
    atomic::{AtomicBool, Ordering},
};
#[derive(Clone)]
pub struct Signal {
    pub permit: Arc<AtomicBool>,
    pub playback: Arc<AtomicBool>,
    lost: Arc<AtomicBool>,
    wake: Arc<dyn Fn() + Send + Sync>,
}
impl Signal {
    pub fn new(wake: Arc<dyn Fn() + Send + Sync>) -> Self {
        Self {
            permit: Arc::new(AtomicBool::new(true)),
            playback: Arc::new(AtomicBool::new(true)),
            lost: Arc::new(AtomicBool::new(false)),
            wake,
        }
    }
    pub fn lose(&self) {
        self.permit.store(false, Ordering::Release);
        self.lost.store(true, Ordering::Release);
        (self.wake)();
    }
    pub fn live(&self) -> bool {
        self.permit.load(Ordering::Acquire) && !self.lost.load(Ordering::Acquire)
    }
}

/// Interleaved f32 PCM at the negotiated stream format. No device/backend type.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct StreamFormat {
    pub channels: u16,
    pub sample_rate: u32,
}
pub trait PcmStream: Send + 'static {
    fn format(&self) -> StreamFormat;
    fn next_sample(&mut self) -> Option<f32>;
}
pub trait OutputStream {
    fn activate(&mut self) -> Result<(), String>;
    fn format(&self) -> Option<StreamFormat>;
    fn attach(&mut self, pcm: Box<dyn PcmStream>) -> Result<(), String>;
    fn retire(&mut self) -> Result<(), String>;
}
pub trait Backend {
    type Stream: OutputStream;
    fn inventory(&mut self) -> Result<Vec<EndpointInfo>, String>;
    fn create(&mut self, key: &str, signal: Signal) -> Result<Self::Stream, String>;
}
