//! One bounded stereo DSP stream. The callback never allocates, drops PCM
//! owners, or waits for a lock. Transfer/reclamation belongs to the audio owner.
use crate::{
    buses::{MAX_BUSES, MAX_VOICES, RoutingPlan, VoiceMix},
    effects::{Effects, Plan},
    residency::PcmSource,
};
use ai_game_platform_api::audio::StreamFormat;
use rodio::Source;
use std::{
    collections::BTreeMap,
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, Ordering},
    },
    time::Duration,
};

#[derive(Clone, Copy, Default, PartialEq)]
struct Mix {
    bus: usize,
    gain: f32,
    spatial: bool,
    left: f32,
    right: f32,
    binaural: crate::advanced::SpatialPlan,
}
struct Voice {
    source: PcmSource,
    live: Arc<AtomicBool>,
    permits: [Option<Arc<AtomicBool>>; 3],
    a: Option<[f32; 2]>,
    b: Option<[f32; 2]>,
    phase: u64,
    rate: u32,
    initialized: bool,
}
impl Voice {
    fn permitted(&self) -> bool {
        self.live.load(Ordering::Acquire)
            && self
                .permits
                .iter()
                .flatten()
                .all(|p| p.load(Ordering::Acquire))
    }
    fn read(&mut self) -> Option<[f32; 2]> {
        let a = self.source.next()?;
        Some([
            a,
            if self.source.channels() == 2 {
                self.source.next()?
            } else {
                a
            },
        ])
    }
    fn frame(&mut self) -> Option<[f32; 2]> {
        if !self.permitted() {
            return None;
        }
        if !self.initialized {
            self.a = self.read();
            self.b = self.read();
            self.initialized = true;
        }
        let a = self.a?;
        let b = self.b.unwrap_or(a);
        let t = self.phase as f32 / self.rate as f32;
        let result = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        self.phase += u64::from(self.source.sample_rate());
        // Admission limits input/output rates to 8k..192k: at most 24 source frames.
        while self.phase >= u64::from(self.rate) {
            self.phase -= u64::from(self.rate);
            self.a = self.b;
            self.b = if self.a.is_some() { self.read() } else { None };
        }
        Some(result)
    }
}
struct Transfer {
    starts: [Option<Voice>; MAX_VOICES],
    retired: [Option<Voice>; MAX_VOICES],
    stops: [bool; MAX_VOICES],
    mixes: [Mix; MAX_VOICES],
    plan: Option<Plan>,
    reset: bool,
}
struct Shared {
    transfer: Mutex<Transfer>,
    live: AtomicBool,
}
pub(crate) struct Owner {
    shared: Arc<Shared>,
    format: StreamFormat,
    ids: BTreeMap<String, (usize, Arc<AtomicBool>)>,
    plan: RoutingPlan,
    starts: [Option<Voice>; MAX_VOICES],
    stops: [bool; MAX_VOICES],
    mixes: [Mix; MAX_VOICES],
    changed: bool,
    reset: bool,
    plan_dirty: bool,
}
pub(crate) struct Output {
    shared: Arc<Shared>,
    format: StreamFormat,
    voices: [Option<Voice>; MAX_VOICES],
    mixes: [Mix; MAX_VOICES],
    effects: Effects,
    channel: u16,
    frame: [f32; 2],
    contributors: [bool; MAX_VOICES],
    spatial: [crate::advanced::Binaural; MAX_VOICES],
}
pub(crate) fn create(plan: &RoutingPlan, format: StreamFormat) -> Result<(Owner, Output), String> {
    if !(1..=8).contains(&format.channels) || !(8000..=192000).contains(&format.sample_rate) {
        return Err("NATIVE_AUDIO_GRAPH_FORMAT_UNSUPPORTED".into());
    }
    let shared = Arc::new(Shared {
        live: AtomicBool::new(true),
        transfer: Mutex::new(Transfer {
            starts: std::array::from_fn(|_| None),
            retired: std::array::from_fn(|_| None),
            stops: [false; MAX_VOICES],
            mixes: [Mix::default(); MAX_VOICES],
            plan: None,
            reset: false,
        }),
    });
    Ok((
        Owner {
            shared: shared.clone(),
            format,
            ids: BTreeMap::new(),
            plan: plan.clone(),
            starts: std::array::from_fn(|_| None),
            stops: [false; MAX_VOICES],
            mixes: [Mix::default(); MAX_VOICES],
            changed: false,
            reset: false,
            plan_dirty: false,
        },
        Output {
            shared,
            format,
            voices: std::array::from_fn(|_| None),
            mixes: [Mix::default(); MAX_VOICES],
            effects: Effects::new(Plan::new(plan.compiled, format.sample_rate), format.sample_rate),
            channel: 0,
            frame: [0.; 2],
            contributors: [false; MAX_VOICES],
            spatial: std::array::from_fn(|_| crate::advanced::Binaural::new(format.sample_rate)),
        },
    ))
}
impl Owner {
    pub fn configure(&mut self, plan: &RoutingPlan) -> Result<(), String> {
        if self.plan.ids != plan.ids {
            if !self.ids.is_empty() {
                return Err("NATIVE_AUDIO_GRAPH_RESET_REQUIRED".into());
            }
            self.reset = true;
        }
        if self.plan != *plan {
            self.plan = plan.clone();
            self.changed = true;
            self.plan_dirty = true;
        }
        Ok(())
    }
    pub fn start(&mut self, id: &str, source: PcmSource, gain: f32) -> Result<(), String> {
        self.stop(id);
        let slot = (0..MAX_VOICES)
            .find(|i| !self.ids.values().any(|(n, _)| n == i))
            .ok_or("NATIVE_AUDIO_GRAPH_VOICE_LIMIT")?;
        let live = Arc::new(AtomicBool::new(true));
        let permits = source.permits();
        self.starts[slot] = Some(Voice {
            source,
            live: live.clone(),
            permits,
            a: None,
            b: None,
            phase: 0,
            rate: self.format.sample_rate,
            initialized: false,
        });
        self.ids.insert(id.into(), (slot, live));
        self.mixes[slot] = Mix {
            bus: self.plan.compiled.master,
            gain,
            spatial: false,
            left: 1.,
            right: 1.,
            binaural: crate::advanced::SpatialPlan::default(),
        };
        self.changed = true;
        self.reset = true;
        Ok(())
    }
    pub fn mix(&mut self, id: &str, value: &VoiceMix) -> Result<(), String> {
        let bus = self
            .plan
            .ids
            .iter()
            .position(|b| b == &value.bus)
            .ok_or("NATIVE_AUDIO_GRAPH_BUS_UNKNOWN")?;
        if !value.gain.is_finite()
            || !(0.0..=1.0).contains(&value.gain)
            || value
                .pan
                .is_some_and(|p| !p.is_finite() || !(-1.0..=1.0).contains(&p))
        {
            return Err(crate::buses::invalid());
        }
        if let Some((slot, _)) = self.ids.get(id) {
            let (left, right) = value.pan.map_or((1., 1.), |p| {
                (((1. - p) * 0.5).sqrt(), ((1. + p) * 0.5).sqrt())
            });
            let next = Mix {
                bus,
                gain: value.gain,
                spatial: value.pan.is_some(),
                left,
                right,
                binaural: crate::advanced::SpatialPlan::new(self.format.sample_rate,value.pan.unwrap_or(0.)),
            };
            if self.mixes[*slot] != next {
                self.mixes[*slot] = next;
                self.changed = true;
            }
        }
        Ok(())
    }
    pub fn stop(&mut self, id: &str) {
        if let Some((slot, live)) = self.ids.remove(id) {
            live.store(false, Ordering::Release);
            self.starts[slot] = None;
            self.stops[slot] = true;
            self.changed = true;
            self.reset = true;
        }
    }
    pub fn clear(&mut self) {
        for (slot, live) in self.ids.values() {
            live.store(false, Ordering::Release);
            self.starts[*slot] = None;
            self.stops[*slot] = true;
        }
        self.ids.clear();
        self.changed = true;
        self.reset = true;
    }
    pub fn commit(&mut self) {
        let mut transfer = self.shared.transfer.lock().unwrap();
        // All reference drops and potential PCM deallocation occur on this owner.
        for retired in &mut transfer.retired {
            *retired = None;
        }
        if !self.changed {
            return;
        }
        for i in 0..MAX_VOICES {
            if self.stops[i] {
                transfer.starts[i] = None;
                transfer.stops[i] = true;
                self.stops[i] = false;
            }
            if let Some(start) = self.starts[i].take() {
                transfer.starts[i] = Some(start);
            }
        }
        transfer.mixes = self.mixes;
        if self.plan_dirty {
            transfer.plan = Some(Plan::new(self.plan.compiled, self.format.sample_rate));
            self.plan_dirty = false;
        }
        transfer.reset |= self.reset;
        self.reset = false;
        self.changed = false;
    }
}
impl Drop for Owner {
    fn drop(&mut self) {
        self.clear();
        self.shared.live.store(false, Ordering::Release);
    }
}
impl Output {
    fn render(&mut self) -> [f32; 2] {
        // Clear shared history on the contribution-to-revoked transition only.
        if self.voices.iter().enumerate().any(|(i, v)| self.contributors[i] && v.as_ref().is_some_and(|voice| !voice.permitted())) { self.effects.reset(); }
        self.contributors.fill(false);
        if !self.shared.live.load(Ordering::Acquire) {
            self.effects.reset();
            return [0.; 2];
        }
        if let Ok(mut transfer) = self.shared.transfer.try_lock() {
            if let Some(plan) = transfer.plan.take() {
                self.effects.replace(plan);
            }
            if transfer.reset {
                self.effects.reset();
                for spatial in &mut self.spatial { spatial.reset(); }
                transfer.reset = false;
            }
            self.mixes = transfer.mixes;
            for i in 0..MAX_VOICES {
                if transfer.retired[i].is_none()
                    && (transfer.stops[i] || transfer.starts[i].is_some())
                {
                    transfer.retired[i] = self.voices[i].take();
                    self.voices[i] = transfer.starts[i].take();
                    transfer.stops[i] = false;
                }
            }
        }
        let mut buses = [[0.; 2]; MAX_BUSES];
        let mut playing = false;
        for (i, voice) in self.voices.iter_mut().enumerate() {
            let Some(samples) = voice.as_mut().and_then(Voice::frame) else {
                self.spatial[i].reset();
                continue;
            };
            playing = true;
            self.contributors[i] = true;
            let m = self.mixes[i];
            let value = if m.spatial {
                let mono = (samples[0] + samples[1]) * 0.5;
                if self.effects.plan.graph.advanced {
                    self.spatial[i].frame(mono, m.binaural)
                } else { [mono * m.left, mono * m.right] }
            } else {
                samples
            };
            if !self.effects.plan.graph.buses[m.bus].input {
                continue;
            }
            buses[m.bus][0] += value[0] * m.gain;
            buses[m.bus][1] += value[1] * m.gain;
        }
        if !playing {
            self.effects.reset();
            [0.; 2]
        } else {
            self.effects.frame(buses)
        }
    }
}
impl Iterator for Output {
    type Item = f32;
    fn next(&mut self) -> Option<f32> {
        if self.channel == 0 {
            self.frame = self.render();
        }
        if !self.shared.live.load(Ordering::Acquire)
            || self
                .voices
                .iter()
                .enumerate()
                .any(|(i, v)| self.contributors[i] && v.as_ref().is_none_or(|v| !v.permitted()))
        {
            self.frame = [0.; 2];
        }
        let value = if self.format.channels == 1 {
            (self.frame[0] + self.frame[1]) * 0.5
        } else if self.channel < 2 {
            self.frame[self.channel as usize]
        } else {
            0.
        };
        self.channel = (self.channel + 1) % self.format.channels;
        Some(value)
    }
}
impl Source for Output {
    fn current_span_len(&self) -> Option<usize> {
        None
    }
    fn channels(&self) -> u16 {
        self.format.channels
    }
    fn sample_rate(&self) -> u32 {
        self.format.sample_rate
    }
    fn total_duration(&self) -> Option<Duration> {
        None
    }
}
#[cfg(test)]
#[path = "graph_tests.rs"]
mod tests;
#[cfg(test)]
#[path = "advanced_output_tests.rs"]
mod advanced_tests;
