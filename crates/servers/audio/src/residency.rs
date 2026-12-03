//! Immutable CPU PCM, shared by voices and independent of the output device.
//! One background read/decode lane; cache hits never reopen or decode files.
//! Window consumption is a separate integration step, not implied by this API.
#![allow(dead_code)]
use crate::wave as decode;
use ai_game_platform_api::files::Files;
use ai_game_resources::read::ReadLane;
use serde_json::Value;
use std::{
    collections::{BTreeMap, BTreeSet},
    path::{Path, PathBuf},
    sync::{
        Arc,
        atomic::{AtomicBool, AtomicU64, Ordering},
    },
    time::Duration,
};

#[derive(Default)]
struct Budget {
    bytes: AtomicU64,
}
struct Lease {
    budget: Arc<Budget>,
    bytes: u64,
}
impl Lease {
    fn reserve(budget: &Arc<Budget>, bytes: u64, limit: u64) -> Result<Self, String> {
        budget
            .bytes
            .fetch_update(Ordering::AcqRel, Ordering::Acquire, |used| {
                used.checked_add(bytes).filter(|next| *next <= limit)
            })
            .map_err(|_| "AUDIO_RESIDENT_BUDGET_EXCEEDED")?;
        Ok(Self {
            budget: budget.clone(),
            bytes,
        })
    }
}
impl Drop for Lease {
    fn drop(&mut self) {
        self.budget.bytes.fetch_sub(self.bytes, Ordering::AcqRel);
    }
}
pub struct PcmClip {
    samples: Box<[f32]>,
    pub sample_rate: u32,
    pub channels: u16,
    _lease: Lease,
}
impl PcmClip {
    #[cfg(test)]
    pub(crate) fn test_pcm(samples: Vec<f32>, sample_rate: u32, channels: u16) -> Arc<Self> {
        let budget = Arc::new(Budget::default());
        let lease = Lease::reserve(&budget, samples.len() as u64 * 4, u64::MAX).unwrap();
        Arc::new(Self { samples:samples.into_boxed_slice(),sample_rate,channels,_lease:lease })
    }
    pub fn frames(&self) -> u64 {
        self.samples.len() as u64 / u64::from(self.channels)
    }
    pub fn samples(&self) -> &[f32] {
        &self.samples
    }
    pub fn source(self: &Arc<Self>, frame: u64, looping: bool) -> Result<PcmSource, String> {
        if frame > self.frames() {
            return Err("AUDIO_SEEK_INVALID".into());
        }
        Ok(PcmSource {
            clip: self.clone(),
            position: frame as usize * usize::from(self.channels),
            looping,
            permit: None,
            playback_permit: None,
            delivery_permit: None,
        })
    }
}
/// Each voice owns only a cursor. Sample storage and its budget lease are shared.
#[derive(Clone)]
pub struct PcmSource {
    clip: Arc<PcmClip>,
    position: usize,
    looping: bool,
    permit: Option<Arc<AtomicBool>>,
    playback_permit: Option<Arc<AtomicBool>>,
    delivery_permit: Option<Arc<AtomicBool>>,
}
impl PcmSource {
    pub(crate) fn permits(&self) -> [Option<Arc<AtomicBool>>; 3] {
        [
            self.permit.clone(),
            self.playback_permit.clone(),
            self.delivery_permit.clone(),
        ]
    }
    pub(crate) fn with_delivery_permit(mut self, permit: Arc<AtomicBool>) -> Self {
        self.delivery_permit = Some(permit);
        self
    }
    pub fn with_playback_permit(mut self, permit: Arc<AtomicBool>) -> Self {
        self.playback_permit = Some(permit);
        self
    }
    /// A device generation can silence its cursors while its native owner is
    /// blocked in retirement. This never changes the authoritative voice clock.
    pub fn with_permit(mut self, permit: Arc<AtomicBool>) -> Self {
        self.permit = Some(permit);
        self
    }
}
impl Iterator for PcmSource {
    type Item = f32;
    fn next(&mut self) -> Option<f32> {
        if self
            .delivery_permit
            .as_ref()
            .is_some_and(|p| !p.load(Ordering::Acquire))
        {
            return None;
        }
        if self
            .playback_permit
            .as_ref()
            .is_some_and(|p| !p.load(Ordering::Acquire))
        {
            return None;
        }
        if self
            .permit
            .as_ref()
            .is_some_and(|p| !p.load(Ordering::Acquire))
        {
            return None;
        }
        if self.position == self.clip.samples.len() {
            if !self.looping {
                return None;
            }
            self.position = 0;
        }
        let sample = self.clip.samples.get(self.position).copied()?;
        self.position += 1;
        Some(sample)
    }
}
impl PcmSource {
    pub fn current_span_len(&self) -> Option<usize> {
        None
    }
    pub fn channels(&self) -> u16 {
        self.clip.channels
    }
    pub fn sample_rate(&self) -> u32 {
        self.clip.sample_rate
    }
    pub fn total_duration(&self) -> Option<Duration> {
        (!self.looping).then(|| {
            Duration::from_secs_f64(self.clip.frames() as f64 / f64::from(self.clip.sample_rate))
        })
    }
    pub fn try_seek(&mut self, position: Duration) -> Result<(), String> {
        let frame = (position.as_nanos() * u128::from(self.clip.sample_rate) / 1_000_000_000)
            .min(u128::from(self.clip.frames())) as usize;
        self.position = frame * usize::from(self.clip.channels);
        Ok(())
    }
}

#[derive(Clone)]
struct Binding {
    path: String,
    hash: String,
    key: String,
}
#[derive(Default, serde::Serialize)]
pub struct Work {
    pub hits: u64,
    pub loads: u64,
    pub failures: u64,
    pub evictions: u64,
}
pub struct AudioResidency<C: crate::context::AudioContext> {
    root: PathBuf,
    bindings: BTreeMap<String, Binding>,
    clips: BTreeMap<String, Arc<PcmClip>>,
    errors: BTreeMap<String, String>,
    lane: ReadLane<Arc<PcmClip>, C>,
    loading: Option<Binding>,
    budget: Arc<Budget>,
    limit: u64,
    pub work: Work,
}
impl<C: crate::context::AudioContext> AudioResidency<C> {
    pub fn new(root: &Path, resources: &[Value]) -> Result<Self, String> {
        let mut result = Self {
            root: C::Files::canonicalize(root).map_err(|e| format!("NATIVE_AUDIO_ROOT: {e}"))?,
            bindings: BTreeMap::new(),
            clips: BTreeMap::new(),
            errors: BTreeMap::new(),
            lane: ReadLane::default(),
            loading: None,
            budget: Arc::new(Budget::default()),
            limit: decode::MAX_TOTAL_DECODED_BYTES,
            work: Work::default(),
        };
        result.replace_catalog(resources)?;
        Ok(result)
    }
    pub fn set_wake(&mut self, wake: Arc<dyn Fn() + Send + Sync>) {
        self.lane.wake = Some(wake);
    }
    pub fn resident_bytes(&self) -> u64 {
        self.budget.bytes.load(Ordering::Acquire)
    }
    /// Validate the entire new catalog before mutation. Exact path/hash identities
    /// survive scene changes; obsolete jobs and entries cannot enter the new view.
    pub fn replace_catalog(&mut self, resources: &[Value]) -> Result<(), String> {
        self.replace_versioned_catalog(resources, false)
    }
    /// Audio2 admits content metadata independently and shares one decoded
    /// owner per hash, including semantic aliases at distinct source paths.
    /// The selected read still verifies the exact file hash; errors do not
    /// silently fall back to another path. Audio1 retains its path/hash key.
    pub fn replace_audio2_catalog(&mut self, resources: &[Value]) -> Result<(), String> {
        self.replace_versioned_catalog(resources, true)
    }
    fn replace_versioned_catalog(
        &mut self,
        resources: &[Value],
        audio2: bool,
    ) -> Result<(), String> {
        let catalog = crate::catalog::catalog_versioned(resources, true)?;
        let mut bindings = BTreeMap::new();
        let mut paths = BTreeMap::new();
        for (id, entry) in catalog.into_iter().filter(|(_, e)| e["kind"] == "audio") {
            let path = entry["projectPath"]
                .as_str()
                .ok_or("NATIVE_RESOURCE_PATH")?
                .to_owned();
            let hash = ai_game_resources::identity::artifact_hash(Some(&entry))?
                .ok_or("RESOURCE_HASH_INVALID")?;
            if paths
                .insert(path.clone(), hash.clone())
                .is_some_and(|old| old != hash)
            {
                return Err("NATIVE_AUDIO_RESOURCE_CONFLICT".into());
            }
            let key = if audio2 {
                serde_json::to_string(&("native-pcm/2", &hash))
            } else {
                serde_json::to_string(&("native-pcm/1", &path, &hash))
            }
            .map_err(|e| e.to_string())?;
            bindings.insert(id, Binding { path, hash, key });
        }
        let live: BTreeSet<_> = bindings.values().map(|b| b.key.as_str()).collect();
        self.lane.retain(&live);
        if self
            .loading
            .as_ref()
            .is_some_and(|b| !live.contains(b.key.as_str()))
        {
            self.loading = None;
        }
        let before = self.clips.len();
        self.clips.retain(|key, _| live.contains(key.as_str()));
        self.work.evictions += (before - self.clips.len()) as u64;
        self.errors.retain(|key, _| live.contains(key.as_str()));
        self.bindings = bindings;
        Ok(())
    }
    /// Reopen resources only at an explicit revision boundary. Existing voices
    /// retain their samples and count against the same budget until dropped.
    pub fn invalidate(&mut self) {
        self.lane.cancel();
        self.loading = None;
        self.work.evictions += self.clips.len() as u64;
        self.clips.clear();
        self.errors.clear();
    }
    pub fn poll(&mut self, id: &str) -> Result<Option<Arc<PcmClip>>, String> {
        let binding = self.bindings.get(id).ok_or("NATIVE_AUDIO_CLIP_UNKNOWN")?;
        if let Some(clip) = self.clips.get(&binding.key) {
            self.work.hits += 1;
            return Ok(Some(clip.clone()));
        }
        if let Some(error) = self.errors.get(&binding.key) {
            return Err(error.clone());
        }
        let requested = binding.key.clone();
        // Drain the existing job even if callers changed the requested voice;
        // never require them to keep polling an obsolete first request.
        let binding = self.loading.clone().unwrap_or_else(|| binding.clone());
        let root = self.root.clone();
        let path = binding.path.clone();
        let hash = binding.hash.clone();
        let budget = self.budget.clone();
        let limit = self.limit;
        let key = binding.key.clone();
        let result = self.lane.poll(&key, move || {
            let (bytes, decoded_bytes) =
                decode::read_wave::<C::Files>(&root, &path, &hash, decode::MAX_DECODED_BYTES)?;
            if decoded_bytes == 0 {
                return Err("NATIVE_AUDIO_EMPTY".into());
            }
            let lease = Lease::reserve(&budget, decoded_bytes, limit)?;
            let mut samples = Vec::new();
            samples
                .try_reserve_exact((decoded_bytes / 4) as usize)
                .map_err(|_| "AUDIO_ALLOCATION_FAILED")?;
            let info =
                ai_game_resources::resource_decode_live::with_verified(&path, &hash, || {
                    decode::decode_wave(bytes, decoded_bytes, decoded_bytes, |chunk, _, _, _| {
                        samples.extend_from_slice(chunk)
                    })
                })?;
            Ok(Arc::new(PcmClip {
                samples: samples.into_boxed_slice(),
                sample_rate: info.sample_rate_hz,
                channels: info.channels as u16,
                _lease: lease,
            }))
        });
        match result {
            Ok(Some(clip)) => {
                self.loading = None;
                self.work.loads += 1;
                self.clips.insert(key.clone(), clip.clone());
                Ok((key == requested).then_some(clip))
            }
            Err(error) => {
                self.loading = None;
                self.work.failures += 1;
                self.errors.insert(key.clone(), error.clone());
                if key == requested {
                    Err(error)
                } else {
                    Ok(None)
                }
            }
            Ok(None) => {
                self.loading = Some(binding);
                Ok(None)
            }
        }
    }
}

#[cfg(test)]
#[path = "residency_tests.rs"]
mod tests;
