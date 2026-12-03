//! Validated presentation state. The simulation remains authoritative; device
//! cursors may be rebuilt from these clocks without changing a game Tick.
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    collections::{BTreeMap, BTreeSet},
    sync::{
        Arc,
        atomic::{AtomicBool, AtomicU64, Ordering},
    },
};
const SAFE: u64 = 9_007_199_254_740_991;
#[derive(Default)]
pub struct Clock {
    pub revision: AtomicU64,
    pub tick: AtomicU64,
    pub paused: AtomicBool,
}
#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Voice {
    pub schema_version: String,
    pub voice_id: String,
    pub clip_id: String,
    pub bus_id: String,
    pub anchor_tick: u64,
    pub position_units: u64,
    pub play_sequence: u64,
    pub playing: bool,
    #[serde(rename = "loop")]
    pub looping: bool,
    pub volume: f64,
}
#[derive(Clone, Debug, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Row {
    pub id: String,
    pub active: bool,
    pub state: Option<Voice>,
}
#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Clip {
    pub id: String,
    pub sample_rate: u32,
    pub frames: u64,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Binding {
    id: String,
    key: ai_game_core::ComponentKey,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Source {
    version: String,
    clips: Vec<Clip>,
    buses: Vec<String>,
    voices: Vec<Binding>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Packet {
    version: String,
    session: String,
    execution: String,
    revision: u64,
    tick: u64,
    reset: bool,
    base_revision: Option<u64>,
    source: Option<Source>,
    voices: Vec<Row>,
}
#[derive(Clone)]
pub struct State {
    pub audio2: Option<Arc<crate::state_v2::Detail>>,
    pub session: String,
    pub execution: String,
    pub revision: u64,
    pub clock: Arc<Clock>,
    pub clips: Arc<BTreeMap<String, Clip>>,
    pub buses: Arc<BTreeSet<String>>,
    pub voices: BTreeMap<String, Row>,
    pub resources: Arc<Vec<Value>>,
}
fn valid_id(id: &str) -> bool {
    id.len() <= 256
        && id.split_once(':').is_some_and(|(a, b)| {
            !a.is_empty()
                && !b.is_empty()
                && id
                    .bytes()
                    .all(|v| v.is_ascii_alphanumeric() || b":_-./".contains(&v))
        })
}
fn invalid() -> String {
    "NATIVE_AUDIO_PRESENTATION_INVALID".into()
}
impl Voice {
    /// Equivalent output clock; the World voice remains the logical authority.
    pub fn reanchor(mut self, clip: &Clip, logical_tick: u64, display_tick: u64,
        paused: bool) -> Result<Self, String> {
        if clip.frames == 0 || clip.sample_rate == 0 || display_tick < logical_tick
            || display_tick > SAFE || self.anchor_tick > logical_tick {
            return Err(invalid());
        }
        let (position, playing) = self.position(clip, logical_tick);
        self.position_units = position;
        self.anchor_tick = display_tick;
        self.playing = playing && !paused;
        Ok(self)
    }
    pub fn position(&self, clip: &Clip, tick: u64) -> (u64, bool) {
        let length = u128::from(clip.frames) * 60;
        let elapsed = if self.playing {
            u128::from(tick.saturating_sub(self.anchor_tick)) * u128::from(clip.sample_rate)
        } else {
            0
        };
        let value = u128::from(self.position_units) + elapsed;
        if self.looping {
            ((value % length) as u64, self.playing)
        } else {
            (value.min(length) as u64, self.playing && value < length)
        }
    }
    /// Materializing an equivalent anchor for a gain/bus edit must not restart
    /// a source. Seek, new play sequence and actual timeline changes do.
    pub fn same_timeline(&self, next: &Self, clip: &Clip) -> bool {
        self.clip_id == next.clip_id
            && self.play_sequence == next.play_sequence
            && self.looping == next.looping
            && self.playing == next.playing
            && self.position(clip, next.anchor_tick).0 == next.position_units
    }
}
impl State {
    pub fn admit(
        previous: Option<&Self>,
        raw: Value,
        resources: Option<Vec<Value>>,
    ) -> Result<Self, String> {
        if raw["version"] == "native-audio-presentation/2" {
            return crate::state_v2::admit(previous, raw, resources);
        }
        let packet: Packet = serde_json::from_value(raw)
            .map_err(|e| format!("NATIVE_AUDIO_PRESENTATION_INVALID: {e}"))?;
        if packet.version != "native-audio-presentation/1"
            || !valid_id(&packet.session)
            || packet.execution.is_empty()
            || packet.execution.len() > 256
            || packet.tick > SAFE
            || packet.revision > SAFE
            || packet.voices.len() > 128
        {
            return Err(invalid());
        }
        let mut state = if packet.reset {
            if packet.base_revision.is_some() {
                return Err(invalid());
            }
            if let Some(old) = previous {
                if old.session == packet.session
                    && (old.execution != packet.execution
                        || packet.revision < old.revision
                        || packet.tick < old.clock.tick.load(Ordering::Acquire))
                {
                    return Err("NATIVE_AUDIO_STALE_RESET".into());
                }
            }
            let mut clips = BTreeMap::new();
            let mut buses = BTreeSet::new();
            let mut voices = BTreeMap::new();
            if let Some(source) = packet.source {
                if source.version != "native-audio-controls/1"
                    || !(1..=1024).contains(&source.clips.len())
                    || !(1..=32).contains(&source.buses.len())
                    || !(1..=128).contains(&source.voices.len())
                {
                    return Err(invalid());
                }
                for clip in source.clips {
                    if !valid_id(&clip.id)
                        || !(8000..=192000).contains(&clip.sample_rate)
                        || clip.frames == 0
                        || clip.frames > u64::from(clip.sample_rate) * 601
                        || clips.insert(clip.id.clone(), clip).is_some()
                    {
                        return Err(invalid());
                    }
                }
                for bus in source.buses {
                    if !valid_id(&bus) || !buses.insert(bus) {
                        return Err(invalid());
                    }
                }
                let mut keys = BTreeSet::new();
                for binding in source.voices {
                    if !valid_id(&binding.id)
                        || !valid_id(&binding.key.object)
                        || !valid_id(&binding.key.component)
                        || !keys.insert(binding.key)
                        || voices
                            .insert(
                                binding.id.clone(),
                                Row {
                                    id: binding.id,
                                    active: false,
                                    state: None,
                                },
                            )
                            .is_some()
                    {
                        return Err(invalid());
                    }
                }
            }
            if voices.len() != packet.voices.len() {
                return Err(invalid());
            }
            let resources = resources.ok_or("NATIVE_AUDIO_RESOURCES_MISSING")?;
            let catalog = crate::catalog::catalog_versioned(&resources, true)?;
            if clips
                .keys()
                .any(|id| catalog.get(id).is_none_or(|r| r["kind"] != "audio"))
            {
                return Err("NATIVE_AUDIO_RESOURCE_MISSING".into());
            }
            Self {
                audio2: None,
                session: packet.session.clone(),
                execution: packet.execution.clone(),
                revision: packet.revision,
                clock: Arc::new(Clock {
                    tick: AtomicU64::new(packet.tick),
                    revision: AtomicU64::new(packet.revision),
                    paused: AtomicBool::new(true),
                }),
                clips: Arc::new(clips),
                buses: Arc::new(buses),
                voices,
                resources: Arc::new(resources),
            }
        } else {
            let old = previous.ok_or("NATIVE_AUDIO_RESET_REQUIRED")?;
            if packet.source.is_some()
                || old.audio2.is_some()
                || resources.is_some()
                || old.session != packet.session
                || old.execution != packet.execution
                || packet.base_revision != Some(old.revision)
                || packet.revision != old.revision + 1
                || packet.tick < old.clock.tick.load(Ordering::Acquire)
            {
                return Err("NATIVE_AUDIO_BASE_MISMATCH".into());
            }
            old.clone()
        };
        let mut ids = BTreeSet::new();
        for row in packet.voices {
            if !state.voices.contains_key(&row.id)
                || !ids.insert(row.id.clone())
                || (row.active && row.state.is_none())
            {
                return Err(invalid());
            }
            if let Some(voice) = &row.state {
                let clip = state.clips.get(&voice.clip_id).ok_or_else(invalid)?;
                if voice.schema_version != "native-audio-voice/1"
                    || voice.voice_id != row.id
                    || !state.buses.contains(&voice.bus_id)
                    || voice.anchor_tick > packet.tick
                    || voice.play_sequence > SAFE
                    || voice.position_units > clip.frames * 60
                    || (voice.looping && voice.position_units == clip.frames * 60)
                    || !voice.volume.is_finite()
                    || !(0.0..=1.0).contains(&voice.volume)
                {
                    return Err(invalid());
                }
            }
            state.voices.insert(row.id.clone(), row);
        }
        state.revision = packet.revision;
        // Mutate shared time only after the entire packet has passed admission.
        state.clock.tick.store(packet.tick, Ordering::Release);
        state
            .clock
            .revision
            .store(packet.revision, Ordering::Release);
        Ok(state)
    }
}
