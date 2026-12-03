//! Atomic admission and gain planning at the existing Player audio boundary.
use crate::source::{
    self as source, Bus, Emitter, Listener, NamedRow, Source, SpatialRow, exact, id, invalid,
    required,
};
use crate::state::{Clip, Clock, Row, State, Voice};
use ai_game_core::ComponentKey;
use serde::Deserialize;
use serde_json::Value;
use std::{
    collections::{BTreeMap, BTreeSet},
    sync::{
        Arc,
        atomic::{AtomicBool, AtomicU64, Ordering},
    },
};
const SAFE: u64 = 9_007_199_254_740_991;

#[derive(Clone)]
pub struct Detail {
    pub(super) source: Option<Arc<Source>>,
    pub(super) clips: BTreeMap<String, source::Clip>,
    buses: BTreeMap<String, NamedRow<Bus>>,
    listener: Option<SpatialRow<Listener>>,
    emitters: BTreeMap<ComponentKey, SpatialRow<Emitter>>,
    pub gains: BTreeMap<String, f32>,
    pub diagnostics: BTreeMap<String, &'static str>,
    pub routing: Option<crate::buses::RoutingPlan>,
    pub mixes: BTreeMap<String, crate::buses::VoiceMix>,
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
    #[serde(default)]
    base_revision: Option<u64>,
    #[serde(default)]
    source: Option<Value>,
    voices: Vec<NamedRow<Voice>>,
    buses: Vec<NamedRow<Bus>>,
    #[serde(deserialize_with = "required")]
    listener: Option<SpatialRow<Listener>>,
    emitters: Vec<SpatialRow<Emitter>>,
}
fn gain(value: f64) -> bool {
    value.is_finite() && (0.0..=1.0).contains(&value)
}

pub fn admit(
    previous: Option<&State>,
    raw: Value,
    resources: Option<Vec<Value>>,
) -> Result<State, String> {
    let (state, tick) = stage(previous, raw, resources)?;
    state
        .clock
        .revision
        .store(state.revision, Ordering::Release);
    state.clock.tick.store(tick, Ordering::Release);
    Ok(state)
}

/// Validate without publishing into the shared authoritative clock. Callers may
/// reserve bounded delivery ownership before committing this candidate.
pub fn stage(
    previous: Option<&State>,
    raw: Value,
    resources: Option<Vec<Value>>,
) -> Result<(State, u64), String> {
    let reset = raw["reset"].as_bool().ok_or_else(invalid)?;
    let fields = if reset {
        vec![
            "version",
            "session",
            "execution",
            "revision",
            "tick",
            "reset",
            "source",
            "voices",
            "buses",
            "listener",
            "emitters",
        ]
    } else {
        vec![
            "version",
            "session",
            "execution",
            "revision",
            "tick",
            "reset",
            "baseRevision",
            "voices",
            "buses",
            "listener",
            "emitters",
        ]
    };
    exact(&raw, &fields)?;
    for (name, limit) in [("voices", 128), ("buses", 32), ("emitters", 128)] {
        if raw[name].as_array().is_none_or(|rows| rows.len() > limit) {
            return Err(invalid());
        }
    }
    let packet: Packet = serde_json::from_value(raw).map_err(|_| invalid())?;
    if packet.version != "native-audio-presentation/2"
        || !id(&packet.session)
        || packet.execution.is_empty()
        || packet.execution.len() > 256
        || packet.revision > SAFE
        || packet.tick > SAFE
    {
        return Err(invalid());
    }
    let (mut state, mut detail) = if packet.reset {
        if let Some(old) = previous {
            if old.session == packet.session
                && (old.execution != packet.execution
                    || packet.revision < old.revision
                    || packet.tick < old.clock.tick.load(Ordering::Acquire))
            {
                return Err("NATIVE_AUDIO_STALE_RESET".into());
            }
        }
        let source = packet.source.map(Source::admit).transpose()?.map(Arc::new);
        let resources = resources.ok_or("NATIVE_AUDIO_RESOURCES_MISSING")?;
        let catalog = crate::catalog::catalog_versioned(&resources, true)?;
        if catalog.values().any(|r| r["kind"] != "audio") {
            return Err(invalid());
        }
        let mut clips = BTreeMap::new();
        let mut voices = BTreeMap::new();
        let mut buses = BTreeSet::new();
        let mut clip_metadata = BTreeMap::new();
        if let Some(source) = &source {
            if catalog.len() != source.clips.len() {
                return Err(invalid());
            }
            let mut paths = BTreeMap::new();
            for clip in &source.clips {
                let resource = catalog.get(&clip.id).ok_or_else(invalid)?;
                if ai_game_resources::identity::artifact_hash(Some(resource))?.as_deref()
                    != Some(&clip.sha256)
                {
                    return Err("NATIVE_AUDIO2_RESOURCE_HASH".into());
                }
                let path = resource["projectPath"].as_str().ok_or_else(invalid)?;
                if paths
                    .insert(path, &clip.sha256)
                    .is_some_and(|old| old != &clip.sha256)
                {
                    return Err(invalid());
                }
                clips.insert(
                    clip.id.clone(),
                    Clip {
                        id: clip.id.clone(),
                        sample_rate: clip.sample_rate,
                        frames: clip.frames,
                    },
                );
                clip_metadata.insert(clip.id.clone(), clip.clone());
            }
            for voice in &source.voices {
                voices.insert(
                    voice.id.clone(),
                    Row {
                        id: voice.id.clone(),
                        active: false,
                        state: None,
                    },
                );
            }
            buses.extend(source.buses.iter().map(|b| b.id.clone()));
            if packet.voices.len() != voices.len()
                || packet.buses.len() != buses.len()
                || packet.emitters.len() != source.emitter_keys().len()
                || packet.listener.is_none()
            {
                return Err(invalid());
            }
        } else if !packet.voices.is_empty()
            || !packet.buses.is_empty()
            || !packet.emitters.is_empty()
            || packet.listener.is_some()
        {
            return Err(invalid());
        }
        let state = State {
            session: packet.session.clone(),
            execution: packet.execution.clone(),
            revision: packet.revision,
            clock: Arc::new(Clock {
                revision: AtomicU64::new(packet.revision),
                tick: AtomicU64::new(packet.tick),
                paused: AtomicBool::new(true),
            }),
            clips: Arc::new(clips),
            buses: Arc::new(buses),
            voices,
            resources: Arc::new(resources),
            audio2: None,
        };
        (
            state,
            Detail {
                source,
                clips: clip_metadata,
                buses: BTreeMap::new(),
                listener: None,
                emitters: BTreeMap::new(),
                gains: BTreeMap::new(),
                diagnostics: BTreeMap::new(),
                routing: None,
                mixes: BTreeMap::new(),
            },
        )
    } else {
        let old = previous.ok_or("NATIVE_AUDIO_RESET_REQUIRED")?;
        let detail = old.audio2.as_ref().ok_or("NATIVE_AUDIO2_RESET_REQUIRED")?;
        if resources.is_some()
            || old.session != packet.session
            || old.execution != packet.execution
            || packet.base_revision != Some(old.revision)
            || old.revision.checked_add(1) != Some(packet.revision)
            || packet.tick < old.clock.tick.load(Ordering::Acquire)
        {
            return Err("NATIVE_AUDIO_BASE_MISMATCH".into());
        }
        (old.clone(), detail.as_ref().clone())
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
                || !gain(voice.volume)
            {
                return Err(invalid());
            }
        }
        state.voices.insert(
            row.id.clone(),
            Row {
                id: row.id,
                active: row.active,
                state: row.state,
            },
        );
    }
    ids.clear();
    let graph = detail.source.as_ref().is_some_and(|s| (s.version == "native-audio-controls/3" || s.version == "native-audio-controls/4"));
    for row in packet.buses {
        if !state.buses.contains(&row.id)
            || !ids.insert(row.id.clone())
            || (row.active && row.state.is_none())
        {
            return Err(invalid());
        }
        if let Some(bus) = &row.state {
            if bus.bus_id != row.id || !gain(bus.volume) { return Err(invalid()); }
            if graph {
                serde_json::from_value::<crate::buses::Bus>(serde_json::to_value(bus).map_err(|_| invalid())?).map_err(|_| invalid())?.validate()?;
            } else if bus.schema_version != "native-audio-bus/1" || !bus.extension.is_empty() { return Err(invalid()); }
        }
        detail.buses.insert(row.id.clone(), row);
    }
    if let Some(row) = packet.listener {
        if detail.source.as_ref().is_none_or(|s| s.listener != row.key)
            || (row.active && row.state.is_none())
            || row.state.as_ref().is_some_and(|s| if graph { s.right().is_err() } else {
                s.schema_version != "native-audio-listener/1" || !s.position.valid() || !s.extension.is_empty()
            })
        {
            return Err(invalid());
        }
        detail.listener = Some(row);
    }
    let membership = detail
        .source
        .as_ref()
        .map(|s| s.emitter_keys())
        .unwrap_or_default();
    let mut keys = BTreeSet::new();
    for row in packet.emitters {
        if !membership.contains(&row.key)
            || !keys.insert(row.key.clone())
            || (row.active && row.state.is_none())
        {
            return Err(invalid());
        }
        if row.state.as_ref().is_some_and(|s| {
            s.schema_version != "native-audio-emitter/1"
                || !s.position.valid()
                || !s.reference_distance.is_finite()
                || !s.maximum_distance.is_finite()
                || s.reference_distance <= 0.
                || s.maximum_distance <= s.reference_distance
                || s.maximum_distance > 1e9
        }) {
            return Err(invalid());
        }
        detail.emitters.insert(row.key.clone(), row);
    }
    detail.plan(&state)?;
    state.audio2 = Some(Arc::new(detail));
    state.revision = packet.revision;
    Ok((state, packet.tick))
}
impl Detail {
    fn plan(&mut self, state: &State) -> Result<(), String> {
        self.gains.clear();
        self.diagnostics.clear();
        if self.source.as_ref().is_some_and(|s| (s.version == "native-audio-controls/3" || s.version == "native-audio-controls/4")) { return self.plan_routing(state); }
        let bus_gain = |id: &str| {
            self.buses
                .get(id)
                .filter(|r| r.active)
                .and_then(|r| r.state.as_ref())
                .filter(|b| !b.muted)
                .map_or(0., |b| b.volume)
        };
        let master = bus_gain("bus:master");
        for binding in self.source.iter().flat_map(|s| &s.voices) {
            let row = &state.voices[&binding.id];
            let Some(voice) = row.state.as_ref().filter(|_| row.active) else {
                continue;
            };
            let mut volume = voice.volume * master;
            if voice.bus_id != "bus:master" {
                volume *= bus_gain(&voice.bus_id);
            }
            if let Some(key) = &binding.emitter {
                let listener = self
                    .listener
                    .as_ref()
                    .filter(|r| r.active)
                    .and_then(|r| r.state.as_ref());
                let emitter = self
                    .emitters
                    .get(key)
                    .filter(|r| r.active)
                    .and_then(|r| r.state.as_ref());
                if let (Some(listener), Some(emitter)) = (listener, emitter) {
                    let distance = listener.position.distance(&emitter.position);
                    volume *= ((emitter.maximum_distance - distance)
                        / (emitter.maximum_distance - emitter.reference_distance))
                        .clamp(0., 1.);
                } else {
                    volume = 0.;
                    self.diagnostics
                        .insert(binding.id.clone(), "NATIVE_AUDIO_SPATIAL_UNAVAILABLE");
                }
            }
            self.gains.insert(binding.id.clone(), volume as f32);
        }
        Ok(())
    }
}

impl Detail {
    fn plan_routing(&mut self, state: &State) -> Result<(),String> {
        use crate::buses::{Bus, LowPass, RoutingPlan, Send, VoiceMix};
        let source = self.source.as_ref().unwrap();
        let mut rows = Vec::with_capacity(source.buses.len());
        for binding in &source.buses {
            let row = self.buses.get(&binding.id).ok_or_else(invalid)?;
            let bus = if let Some(bus) = &row.state { serde_json::from_value::<Bus>(serde_json::to_value(bus).map_err(|_|invalid())?).map_err(|_|invalid())? }
                else { Bus { schema_version:"native-audio-bus/2".into(),bus_id:binding.id.clone(),volume:0.,muted:true,solo:false,bypass:true,
                    send:(binding.id!="bus:master").then(||Send {target:"bus:master".into(),gain:0.}),low_pass:LowPass {enabled:false,cutoff_hz:20000.} } };
            rows.push((bus,row.active));
        }
        let mut plan = RoutingPlan::compile(&rows)?;
        if source.version == "native-audio-controls/4" { plan.select_advanced(rows.iter().find(|(b,_)|b.bus_id=="bus:master").unwrap().0.bypass); }
        self.routing = Some(plan); self.mixes.clear();
        for binding in &source.voices {
            let Some(voice) = state.voices[&binding.id].state.as_ref().filter(|_|state.voices[&binding.id].active) else {continue};
            let mut volume = voice.volume; let mut pan = None;
            if let Some(key) = &binding.emitter {
                let listener=self.listener.as_ref().filter(|r|r.active).and_then(|r|r.state.as_ref());
                let emitter=self.emitters.get(key).filter(|r|r.active).and_then(|r|r.state.as_ref());
                if let (Some(listener),Some(emitter))=(listener,emitter) {
                    volume *= ((emitter.maximum_distance-listener.position.distance(&emitter.position))/(emitter.maximum_distance-emitter.reference_distance)).clamp(0.,1.);
                    pan=Some(crate::buses::pan(&listener.position,listener.right()?,&emitter.position));
                } else { volume=0.; self.diagnostics.insert(binding.id.clone(),"NATIVE_AUDIO_SPATIAL_UNAVAILABLE"); }
            }
            self.gains.insert(binding.id.clone(),volume as f32);
            self.mixes.insert(binding.id.clone(),VoiceMix {bus:voice.bus_id.clone(),gain:volume as f32,pan});
        }
        Ok(())
    }
}
