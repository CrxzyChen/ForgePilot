//! Output-thread consumer. No file/decoder work runs on the window thread.
use crate::device_port::Device;
use crate::{
    residency::AudioResidency,
    state::{State, Voice},
};
use std::{
    collections::BTreeMap,
    path::Path,
    sync::{Arc, atomic::Ordering},
};

struct Live {
    voice: Voice,
    gain: f32,
}
pub struct AudioServer<D: Device, C: crate::context::AudioContext> {
    pub device: D,
    pub cache: AudioResidency<C>,
    pub observation: crate::observation::Observation,
    pub delivery: Option<Arc<crate::ledger::Ledger>>,
    state: Option<Arc<State>>,
    live: BTreeMap<String, Live>,
    buses: BTreeMap<String, f32>,
    routing_active: bool,
}
impl<D: Device, C: crate::context::AudioContext> AudioServer<D, C> {
    pub fn new(root: &Path, device: D, buses: BTreeMap<String, f32>) -> Result<Self, String> {
        Ok(Self {
            device,
            cache: AudioResidency::new(root, &[])?,
            observation: None,
            delivery: None,
            state: None,
            live: BTreeMap::new(),
            buses,
            routing_active: false,
        })
    }
    pub fn replace(&mut self, state: Arc<State>) -> Result<(), String> {
        let reset = self
            .state
            .as_ref()
            .is_none_or(|old| !Arc::ptr_eq(&old.clock, &state.clock));
        if reset {
            // Stop old voices before their cache ownership is removed. A failed
            // new resource catalog must never leave the old scene audible.
            self.stop();
            if state.audio2.is_some() {
                self.cache.replace_audio2_catalog(&state.resources)?;
            } else {
                self.cache.replace_catalog(&state.resources)?;
            }
        }
        self.state = Some(state);
        Ok(())
    }
    /// Bounded owner metric, also used by explicit device inspection.
    pub fn active_count(&self) -> usize {
        self.live.len()
    }
    pub fn stop(&mut self) {
        for (id, live) in &self.live {
            self.device.stop(id);
            if let (Some(trace), Some(state)) = (&self.observation, &self.state) {
                trace.stopped(
                    state,
                    state.clock.tick.load(Ordering::Acquire),
                    id,
                    &live.voice,
                    "output-stop",
                );
            }
        }
        self.live.clear();
        self.device.flush_retirements();
    }
    pub fn poll(&mut self) -> Result<(), String> {
        let Some(state) = self.state.clone() else {
            return Ok(());
        };
        if state.clock.paused.load(Ordering::Acquire) {
            self.stop();
            return Ok(());
        }
        if state.clock.revision.load(Ordering::Acquire) != state.revision {
            return Ok(());
        }
        let tick = state.clock.tick.load(Ordering::Acquire);
        let routing = state.audio2.as_ref().and_then(|a|a.routing.as_ref());
        if routing.is_some() || self.routing_active {
            self.device.routing(routing)?;
            self.routing_active = routing.is_some();
        }
        let mut changed = false;
        let mut attempts: Vec<(String, crate::ledger::StartPermit)> = Vec::new();
        // A decode completion during this scan must not start only the later
        // aliases of the same content. Observe each audio2 hash once per batch.
        let mut ready = BTreeMap::new();
        for (id, row) in &state.voices {
            let voice = row.state.as_ref();
            let playback = voice.and_then(|v| {
                state
                    .clips
                    .get(&v.clip_id)
                    .map(|clip| (clip, v.position(clip, tick)))
            });
            if !row.active || playback.is_none_or(|(_, (_, playing))| !playing) {
                if let Some(live) = self.live.remove(id) {
                    self.device.stop(id);
                    changed = true;
                    if let Some(trace) = &self.observation {
                        trace.stopped(&state, tick, id, &live.voice, "voice-inactive");
                    }
                }
                continue;
            }
            let voice = voice.unwrap();
            let (metadata, _) = playback.unwrap();
            let gain = state.audio2.as_ref().map_or_else(
                || voice.volume as f32 * self.buses.get(&voice.bus_id).copied().unwrap_or(1.),
                |audio| audio.gains.get(id).copied().unwrap_or(0.),
            );
            let restart = self
                .live
                .get(id)
                .is_none_or(|old| !old.voice.same_timeline(voice, metadata));
            if restart {
                if let Some(live) = self.live.remove(id) {
                    self.device.stop(id);
                    changed = true;
                    if let Some(trace) = &self.observation {
                        trace.stopped(&state, tick, id, &live.voice, "timeline-replaced");
                    }
                }
                let clip = if let Some(audio) = &state.audio2 {
                    let hash = &audio
                        .clips
                        .get(&voice.clip_id)
                        .ok_or("NATIVE_AUDIO2_CLIP_UNKNOWN")?
                        .sha256;
                    if !ready.contains_key(hash) {
                        ready.insert(hash.clone(), self.cache.poll(&voice.clip_id)?);
                    }
                    ready[hash].clone()
                } else {
                    self.cache.poll(&voice.clip_id)?
                };
                let Some(clip) = clip else {
                    continue;
                };
                if clip.sample_rate != metadata.sample_rate || clip.frames() != metadata.frames {
                    return Err(format!("NATIVE_AUDIO_METADATA_MISMATCH: {}", voice.clip_id));
                }
                if let Some(audio) = &state.audio2 {
                    let metadata = audio
                        .clips
                        .get(&voice.clip_id)
                        .ok_or("NATIVE_AUDIO2_CLIP_UNKNOWN")?;
                    if clip.channels != metadata.channels
                        || clip.samples().len() as u64 * 4 != metadata.decoded_bytes
                    {
                        return Err(format!("NATIVE_AUDIO_METADATA_MISMATCH: {}", voice.clip_id));
                    }
                }
                let attempt = if let Some(delivery) = &self.delivery {
                    let Some(attempt) = delivery.claim(&state, voice) else {
                        continue;
                    };
                    Some(attempt)
                } else {
                    None
                };
                self.device.prepare()?;
                if state.clock.paused.load(Ordering::Acquire)
                    || state.clock.revision.load(Ordering::Acquire) != state.revision
                {
                    if state.audio2.is_some() {
                        self.stop();
                    }
                    if let Some(attempt) = attempt {
                        attempt.defer();
                    }
                    for (_, attempt) in attempts {
                        attempt.defer();
                    }
                    return Ok(());
                }
                let start_tick = if state.audio2.is_some() {
                    tick
                } else {
                    state.clock.tick.load(Ordering::Acquire)
                };
                let (position, playing) = voice.position(metadata, start_tick);
                if !playing {
                    continue;
                }
                if attempt.as_ref().is_some_and(|a| a.cancelled()) {
                    continue;
                }
                let mut source = clip.source(position / 60, voice.looping)?;
                if let Some(attempt) = &attempt {
                    source = source.with_delivery_permit(attempt.permit());
                }
                self.device.start(id, source, gain)?;
                if attempt.as_ref().is_some_and(|a| a.cancelled()) {
                    self.device.stop(id);
                    continue;
                }
                if let Some(attempt) = attempt {
                    attempts.push((id.clone(), attempt));
                }
                changed = true;
                if let Some(trace) = &self.observation {
                    trace.started(&state, start_tick, id, voice, position / 60);
                }
                self.live.insert(
                    id.clone(),
                    Live {
                        voice: voice.clone(),
                        gain,
                    },
                );
            } else {
                let old = self.live.get_mut(id).unwrap();
                if old.gain != gain {
                    self.device.gain(id, gain);
                    changed = true;
                    old.gain = gain;
                }
                if old.voice != *voice {
                    old.voice = voice.clone();
                }
            }
        }
        if let Some(audio) = state.audio2.as_ref().filter(|a|a.routing.is_some()) {
            for (id, mix) in &audio.mixes { if self.live.contains_key(id) { self.device.voice_mix(id, mix)?; } }
        }
        if state.audio2.is_some()
            && (state.clock.paused.load(Ordering::Acquire)
                || state.clock.revision.load(Ordering::Acquire) != state.revision)
        {
            self.stop();
            for (_, attempt) in attempts {
                attempt.defer();
            }
            return Ok(());
        }
        self.device.commit()?;
        for (id, attempt) in attempts {
            if attempt.cancelled() {
                self.device.stop(&id);
                self.live.remove(&id);
            }
            attempt.committed();
        }
        if changed {
            if let Some(trace) = &self.observation {
                trace.committed(&state, tick, self.live.len());
            }
        }
        Ok(())
    }
}
impl<D: Device, C: crate::context::AudioContext> Drop for AudioServer<D, C> {
    fn drop(&mut self) {
        self.stop();
    }
}
