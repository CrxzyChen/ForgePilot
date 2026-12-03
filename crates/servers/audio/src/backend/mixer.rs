//! Rodio-compatible insertion order and channel alignment. Growth is prepared
//! by the owner before publication; the callback never grows mixer vectors.
use ai_game_platform_api::audio::{PcmStream, StreamFormat};
use rodio::{Source, source::UniformSourceIterator};
use std::{
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, AtomicUsize, Ordering},
    },
    time::Duration,
};
type Input = Box<dyn Source + Send>;
struct Pending {
    sources: Vec<Input>,
    growth: Option<(Vec<Input>, Vec<Input>)>,
}
struct Shared {
    pending: Mutex<Pending>,
    has_pending: AtomicBool,
    count: AtomicUsize,
    capacity: AtomicUsize,
    format: StreamFormat,
}
#[derive(Clone)]
pub(crate) struct Mixer(Arc<Shared>);
pub(crate) struct Output {
    input: Mixer,
    current: Vec<Input>,
    scratch: Vec<Input>,
    sample_count: usize,
}
pub(crate) fn mixer(channels: u16, sample_rate: u32) -> (Mixer, Output) {
    let input = Mixer(Arc::new(Shared {
        pending: Mutex::new(Pending {
            sources: Vec::new(),
            growth: None,
        }),
        has_pending: AtomicBool::new(false),
        count: AtomicUsize::new(0),
        capacity: AtomicUsize::new(16),
        format: StreamFormat {
            channels,
            sample_rate,
        },
    }));
    let output = Output {
        input: input.clone(),
        current: Vec::with_capacity(16),
        scratch: Vec::with_capacity(16),
        sample_count: 0,
    };
    (input, output)
}
impl Mixer {
    pub(crate) fn add<T: Source + Send + 'static>(&self, source: T) {
        let uniform =
            UniformSourceIterator::new(source, self.0.format.channels, self.0.format.sample_rate);
        let mut pending = self.0.pending.lock().unwrap();
        let count = self.0.count.fetch_add(1, Ordering::AcqRel) + 1;
        let capacity = self.0.capacity.load(Ordering::Acquire);
        if count > capacity
            && pending
                .growth
                .as_ref()
                .is_none_or(|(a, _)| a.capacity() < count)
        {
            let capacity = count.next_power_of_two();
            pending.growth = Some((Vec::with_capacity(capacity), Vec::with_capacity(capacity)));
        }
        pending.sources.push(Box::new(uniform));
        self.0.has_pending.store(true, Ordering::SeqCst);
    }
}
impl Iterator for Output {
    type Item = f32;
    fn next(&mut self) -> Option<f32> {
        if self.input.0.has_pending.load(Ordering::SeqCst)
            && self.sample_count % usize::from(self.input.0.format.channels) == 0
        {
            let mut pending = self.input.0.pending.lock().unwrap();
            if let Some((mut current, scratch)) = pending.growth.take() {
                current.append(&mut self.current);
                self.current = current;
                self.scratch = scratch;
                self.input
                    .0
                    .capacity
                    .store(self.current.capacity(), Ordering::Release);
            }
            // Every published source has storage reserved on the owner thread.
            debug_assert!(self.current.capacity() >= self.current.len() + pending.sources.len());
            self.current.append(&mut pending.sources);
            self.input.0.has_pending.store(false, Ordering::SeqCst);
        }
        self.sample_count += 1;
        let mut sum = 0.0;
        for mut source in self.current.drain(..) {
            if let Some(value) = source.next() {
                sum += value;
                debug_assert!(self.scratch.len() < self.scratch.capacity());
                self.scratch.push(source);
            } else {
                self.input.0.count.fetch_sub(1, Ordering::AcqRel);
            }
        }
        std::mem::swap(&mut self.current, &mut self.scratch);
        if self.current.is_empty() {
            None
        } else {
            Some(sum)
        }
    }
}
impl Source for Output {
    fn current_span_len(&self) -> Option<usize> {
        None
    }
    fn channels(&self) -> u16 {
        self.input.0.format.channels
    }
    fn sample_rate(&self) -> u32 {
        self.input.0.format.sample_rate
    }
    fn total_duration(&self) -> Option<Duration> {
        None
    }
}
pub(crate) struct Continuous(pub Output);
impl PcmStream for Continuous {
    fn format(&self) -> StreamFormat {
        self.0.input.0.format
    }
    fn next_sample(&mut self) -> Option<f32> {
        Some(self.0.next().unwrap_or(0.0))
    }
}

#[cfg(test)]
#[path = "mixer_tests.rs"]
mod tests;
