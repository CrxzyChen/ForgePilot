//! One atomic mixer insertion for starts from one committed audio plan. Native
//! callback scheduling cannot split same-content voices across render quanta.
use crate::backend::mixer::{Output, mixer};
use crate::residency::PcmSource;
/// Opaque CPU batch. Backend Source stays private to the server.
pub struct Batch(pub(crate) Output);
impl Iterator for Batch {
    type Item = f32;
    fn next(&mut self) -> Option<f32> {
        self.0.next()
    }
}
use rodio::{Source, source::UniformSourceIterator};
use std::{
    collections::BTreeMap,
    sync::{
        Arc,
        atomic::{AtomicBool, AtomicU32, Ordering},
    },
    time::Duration,
};
#[derive(Clone)]
struct Control {
    live: Arc<AtomicBool>,
    gain: Arc<AtomicU32>,
}
struct Voice {
    source: UniformSourceIterator<crate::backend::rodio_cpu::Pcm>,
    control: Control,
    permits: [Option<Arc<AtomicBool>>; 3],
}
impl Iterator for Voice {
    type Item = f32;
    fn next(&mut self) -> Option<f32> {
        if !self.control.live.load(Ordering::Acquire)
            || self
                .permits
                .iter()
                .flatten()
                .any(|p| !p.load(Ordering::Acquire))
        {
            return None;
        }
        self.source
            .next()
            .map(|s| s * f32::from_bits(self.control.gain.load(Ordering::Acquire)))
    }
}
impl Source for Voice {
    fn current_span_len(&self) -> Option<usize> {
        self.source.current_span_len()
    }
    fn channels(&self) -> u16 {
        self.source.channels()
    }
    fn sample_rate(&self) -> u32 {
        self.source.sample_rate()
    }
    fn total_duration(&self) -> Option<Duration> {
        self.source.total_duration()
    }
}
#[derive(Default)]
pub struct Voices {
    controls: BTreeMap<String, Control>,
    pending: BTreeMap<String, PcmSource>,
}
impl Voices {
    pub fn start(&mut self, id: &str, source: PcmSource, gain: f32) {
        self.stop(id);
        self.controls.insert(
            id.into(),
            Control {
                live: Arc::new(AtomicBool::new(true)),
                gain: Arc::new(AtomicU32::new(gain.to_bits())),
            },
        );
        self.pending.insert(id.into(), source);
    }
    pub fn stop(&mut self, id: &str) {
        self.pending.remove(id);
        if let Some(c) = self.controls.remove(id) {
            c.live.store(false, Ordering::Release);
        }
    }
    pub fn gain(&self, id: &str, gain: f32) {
        if let Some(c) = self.controls.get(id) {
            c.gain.store(gain.to_bits(), Ordering::Release);
        }
    }
    pub fn clear(&mut self) {
        self.pending.clear();
        for c in self.controls.values() {
            c.live.store(false, Ordering::Release);
        }
        self.controls.clear();
    }
    pub fn take(&mut self, channels: u16, rate: u32) -> Option<Batch> {
        if self.pending.is_empty() {
            return None;
        }
        let (input, output) = mixer(channels, rate);
        for (id, source) in std::mem::take(&mut self.pending) {
            let permits = source.permits();
            input.add(Voice {
                source: UniformSourceIterator::new(
                    crate::backend::rodio_cpu::Pcm(source),
                    channels,
                    rate,
                ),
                control: self.controls[&id].clone(),
                permits,
            });
        }
        Some(Batch(output))
    }
}
impl Drop for Voices {
    fn drop(&mut self) {
        self.clear();
    }
}
#[cfg(test)]
#[path = "voices_tests.rs"]
mod tests;
