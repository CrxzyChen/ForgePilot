//! Independent controls2 admission and precommit validation. Audio samples,
//! device clocks and external I/O remain host-owned and never enter this Tick.
use super::*;
use std::cell::Cell;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct AudioSourceV2 {
    version: String,
    clips: Vec<ClipV2>,
    buses: Vec<Binding>,
    listener: ComponentKey,
    voices: Vec<VoiceBinding>,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct ClipV2 {
    id: String,
    sha256: String,
    sample_rate: u32,
    channels: u32,
    frames: u64,
    #[serde(rename = "decodedBytes")]
    decoded_bytes: u64,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct VoiceBinding {
    id: String,
    key: ComponentKey,
    // Missing differs from explicit null in the frozen source2 contract.
    #[serde(deserialize_with = "required_emitter")]
    emitter: Option<ComponentKey>,
}
fn required_emitter<'de, D: serde::Deserializer<'de>>(
    d: D,
) -> Result<Option<ComponentKey>, D::Error> {
    Option::<ComponentKey>::deserialize(d)
}
fn invalid(message: impl std::fmt::Display) -> ExecutionError {
    failure("SDK_AUDIO_SOURCE_INVALID", message)
}
fn state_invalid(message: impl std::fmt::Display) -> ExecutionError {
    failure("SDK_AUDIO_STATE_INVALID", message)
}
fn valid_key(key: &ComponentKey) -> bool {
    semantic_id(&key.object) && semantic_id(&key.component)
}
impl AudioSourceV2 {
    pub(super) fn output_bindings(&self)->Vec<(String,ComponentKey)>{self.voices.iter().map(|v|(v.id.clone(),v.key.clone())).collect()}
    pub(crate) fn common(&self) -> AudioSourceV1 {
        AudioSourceV1 {
            version: "native-audio-controls/1".into(),
            clips: self
                .clips
                .iter()
                .map(|c| Clip {
                    id: c.id.clone(),
                    sample_rate: c.sample_rate,
                    frames: c.frames,
                })
                .collect(),
            buses: self.buses.iter().map(|b| b.id.clone()).collect(),
            voices: self
                .voices
                .iter()
                .map(|v| Binding {
                    id: v.id.clone(),
                    key: v.key.clone(),
                })
                .collect(),
        }
    }
    pub(crate) fn validate(&self) -> Result<(), ExecutionError> {
        if !matches!(self.version.as_str(), "native-audio-controls/2" | "native-audio-controls/3" | "native-audio-controls/4")
            || !(1..=1024).contains(&self.clips.len())
            || !(1..=32).contains(&self.buses.len())
            || !(1..=128).contains(&self.voices.len())
            || !valid_key(&self.listener)
        {
            return Err(invalid("Invalid controls2 version, counts or listener"));
        }
        let mut clips = BTreeSet::new();
        let mut content = BTreeMap::new();
        let mut total = 0u64;
        for c in &self.clips {
            if !semantic_id(&c.id)
                || !clips.insert(&c.id)
                || c.sha256.len() != 64
                || !c
                    .sha256
                    .bytes()
                    .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
                || !(8000..=192000).contains(&c.sample_rate)
                || !(1..=2).contains(&c.channels)
                || c.frames == 0
                || c.frames > u64::from(c.sample_rate) * 601
                || c.frames.checked_mul(u64::from(c.channels) * 4) != Some(c.decoded_bytes)
                || c.decoded_bytes > 64 * 1024 * 1024
            {
                return Err(invalid("Invalid controls2 clip identity or PCM metadata"));
            }
            let metadata = (c.sample_rate, c.channels, c.frames, c.decoded_bytes);
            match content.insert(&c.sha256, metadata) {
                Some(old) if old != metadata => {
                    return Err(invalid("Conflicting PCM metadata for content hash"));
                }
                Some(_) => {}
                None => total += c.decoded_bytes,
            }
            if total > 256 * 1024 * 1024 {
                return Err(invalid("Decoded content budget"));
            }
        }
        let mut bus_ids = BTreeSet::new();
        let mut bus_keys = BTreeSet::new();
        for b in &self.buses {
            if !semantic_id(&b.id)
                || !bus_ids.insert(b.id.as_str())
                || !valid_key(&b.key)
                || !bus_keys.insert(&b.key)
            {
                return Err(invalid("Invalid/duplicate bus binding"));
            }
        }
        if !bus_ids.contains("bus:master") {
            return Err(invalid("Exactly one bus:master required"));
        }
        let mut voice_ids = BTreeSet::new();
        let mut voice_keys = BTreeSet::new();
        for v in &self.voices {
            if !semantic_id(&v.id)
                || !voice_ids.insert(&v.id)
                || !valid_key(&v.key)
                || !voice_keys.insert(&v.key)
                || v.emitter.as_ref().is_some_and(|key| !valid_key(key))
            {
                return Err(invalid("Invalid/duplicate voice or emitter binding"));
            }
        }
        // One physical component cannot satisfy two incompatible audio kinds.
        // Sharing is permitted only among references to the same emitter.
        let mut kinds = BTreeMap::new();
        let mut insert = |key: &ComponentKey, kind: &'static str| -> Result<(), ExecutionError> {
            if kinds
                .insert(key.clone(), kind)
                .is_some_and(|old| old != kind)
            {
                return Err(invalid("Cross-kind component binding collision"));
            }
            Ok(())
        };
        for bus in &self.buses {
            insert(&bus.key, "bus")?;
        }
        insert(&self.listener, "listener")?;
        for voice in &self.voices {
            insert(&voice.key, "voice")?;
            if let Some(key) = &voice.emitter {
                insert(key, "emitter")?;
            }
        }
        Ok(())
    }
}
impl AudioSource {
    pub(crate) fn prepare_policy(
        &self,
        policy: &mut crate::admission::EnginePolicy,
        base: &str,
    ) -> Result<String, ExecutionError> {
        match self {
            Self::V1(source) => source.prepare_policy(policy, base),
            Self::V2(source) => {
                source.validate()?;
                // Only clocks are engine-owned. Bus/listener/emitter state keeps
                // ordinary declared writer/namespace authority.
                source.common().prepare_policy(policy, base)?;
                Ok(format!(
                    "{:x}",
                    Sha256::digest(
                        serde_json::to_vec(&(&source.version, base, source))
                            .map_err(|e| failure("SDK_REVISION_ERROR", e))?
                    )
                ))
            }
        }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Bus {
    schema_version: String,
    bus_id: String,
    volume: f64,
    muted: bool,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Position {
    x: f64,
    y: f64,
    z: f64,
}
impl Position {
    fn valid(&self) -> bool {
        [self.x, self.y, self.z]
            .iter()
            .all(|v| v.is_finite() && v.abs() <= 1e9)
    }
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Listener {
    schema_version: String,
    position: Position,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Emitter {
    schema_version: String,
    position: Position,
    reference_distance: f64,
    maximum_distance: f64,
}
enum Kind {
    Bus(String),
    Listener,
    Emitter,
    Voice(String),
}
impl Kind {
    fn name(&self) -> &'static str {
        match self {
            Self::Bus(_) => "audio:bus",
            Self::Listener => "audio:listener",
            Self::Emitter => "audio:emitter",
            Self::Voice(_) => "audio:voice",
        }
    }
    fn validate(
        &self,
        value: &Value,
        driver: &AudioSystem,
        tick: u64,
        initial: bool,
        graph: bool,
    ) -> Result<(), ExecutionError> {
        let valid = match self {
            Self::Bus(id) => {
                if graph { super::graph::bus(value,id)?; return Ok(()); }
                let bus = Bus::deserialize(value).map_err(state_invalid)?;
                // Deserialize muted even though it does not change admissibility.
                let _ = bus.muted;
                bus.schema_version == "native-audio-bus/1"
                    && bus.bus_id == *id
                    && bus.volume.is_finite()
                    && (0.0..=1.0).contains(&bus.volume)
            }
            Self::Listener => {
                if graph { return super::graph::listener(value); }
                let listener = Listener::deserialize(value).map_err(state_invalid)?;
                listener.schema_version == "native-audio-listener/1" && listener.position.valid()
            }
            Self::Emitter => {
                let emitter = Emitter::deserialize(value).map_err(state_invalid)?;
                emitter.schema_version == "native-audio-emitter/1"
                    && emitter.position.valid()
                    && emitter.reference_distance.is_finite()
                    && emitter.maximum_distance.is_finite()
                    && emitter.reference_distance > 0.
                    && emitter.maximum_distance > emitter.reference_distance
                    && emitter.maximum_distance <= 1e9
            }
            Self::Voice(id) => {
                let (voice, _, _) = driver
                    .evaluate(id, value.clone(), tick)
                    .map_err(execution)?;
                !initial
                    || (voice.anchor_tick == 0
                        && voice.position_units == 0
                        && voice.play_sequence == 0)
            }
        };
        if valid {
            Ok(())
        } else {
            Err(state_invalid("Invalid bound audio2 state"))
        }
    }
}
pub(crate) struct AudioBindings {
    graph: bool,
    rows: BTreeMap<ComponentKey, Kind>,
    membership: Cell<Option<usize>>,
    versions: RefCell<BTreeMap<ComponentKey, u64>>,
    #[cfg(test)]
    validations: Cell<usize>,
}
impl AudioBindings {
    pub(crate) fn new(source: AudioSourceV2) -> Self {
        let graph=(source.version=="native-audio-controls/3" || source.version == "native-audio-controls/4");
        let mut rows = BTreeMap::new();
        for b in source.buses {
            rows.insert(b.key, Kind::Bus(b.id));
        }
        rows.insert(source.listener, Kind::Listener);
        for v in source.voices {
            if let Some(key) = v.emitter {
                rows.entry(key).or_insert(Kind::Emitter);
            }
            rows.insert(v.key, Kind::Voice(v.id));
        }
        Self {
            graph,
            rows,
            membership: Cell::new(None),
            versions: RefCell::new(BTreeMap::new()),
            #[cfg(test)]
            validations: Cell::new(0),
        }
    }
    pub(crate) fn validate_world<V: ComponentValidator>(
        &self,
        driver: &AudioSystem,
        world: &ResidentComponents<V>,
        initial: bool,
    ) -> Result<(), ExecutionError> {
        self.validate_world_observed(driver, world, initial, &mut |_| {})
    }
    pub(crate) fn validate_world_observed<V: ComponentValidator>(
        &self,
        driver: &AudioSystem,
        world: &ResidentComponents<V>,
        initial: bool,
        observed: &mut dyn FnMut(&'static str),
    ) -> Result<(), ExecutionError> {self.validate_world_at(driver,world,world.tick(),initial,observed)}
    pub(super) fn validate_world_at<V:ComponentValidator>(&self,driver:&AudioSystem,world:&ResidentComponents<V>,gameplay_tick:u64,initial:bool,observed:&mut dyn FnMut(&'static str))->Result<(),ExecutionError>{
        let values: ValidationComponents<'_> = world.committed_components().map_err(execution)?.collect();
        observed("restore-audio-component-index");
        self.validate_components_at(driver, &values, world.tick(),gameplay_tick, initial)?;
        observed("restore-audio-state-validation");
        Ok(())
    }
    pub(crate) fn validate_components(
        &self,
        driver: &AudioSystem,
        values: &ValidationComponents<'_>,
        tick: u64,
        initial: bool,
    ) -> Result<(), ExecutionError> {self.validate_components_at(driver,values,tick,tick,initial)}
    fn validate_components_at(&self,driver:&AudioSystem,values:&ValidationComponents<'_>,tick:u64,gameplay_tick:u64,initial:bool)->Result<(),ExecutionError>{
        if values.iter().any(|(key, c)| {
            c.component_type.as_deref() == Some("audio:voice")
                && !matches!(self.rows.get(*key), Some(Kind::Voice(_)))
        }) {
            return Err(state_invalid("Unbound voice component"));
        }
        for (key, kind) in &self.rows {
            match values.get(key) {
                Some(c) => {
                    if c.component_type.as_deref() != Some(kind.name()) || (initial && !c.enabled) {
                        return Err(state_invalid(
                            "Wrong/disabled initial bound audio component",
                        ));
                    }
                    kind.validate(&c.value, driver, match kind {Kind::Voice(id) if !driver.control_voices.contains(id)=>gameplay_tick,_=>tick}, initial, self.graph)?;
                }
                None if initial => return Err(state_invalid("Missing initial audio binding")),
                None => {} // Restored absent state stays absent/silent; never fabricate it.
            }
        }
        self.membership.set(None);
        if self.graph { super::graph::routes(self.rows.iter().filter_map(|(key,kind)|if let Kind::Bus(id)=kind {Some((id.as_str(),values.get(key).map(|c|c.value)))}else{None}))?; }
        self.versions.borrow_mut().clear();
        Ok(())
    }
    fn validate_tick<V: ComponentValidator>(
        &self,
        driver: &AudioSystem,
        world: &ResidentComponents<V>,
    ) -> Result<(), ExecutionError> {
        self.validate_tick_at(driver,world,world.tick())
    }
    fn validate_tick_at<V:ComponentValidator>(&self,driver:&AudioSystem,world:&ResidentComponents<V>,gameplay_tick:u64)->Result<(),ExecutionError>{
        let membership = world.query_work().index_updates;
        let mut versions = self.versions.borrow_mut();
        let mut graph_changed=self.membership.get()!=Some(membership);
        if self.membership.get() != Some(membership) {
            versions.clear();
            self.membership.set(Some(membership));
        }
        for (key, kind) in &self.rows {
            let Some(c) = world.inspect_component(key).map_err(execution)? else {
                versions.remove(key);
                continue;
            };
            if c.component_type != Some(kind.name()) {
                return Err(state_invalid("Bound audio component type changed"));
            }
            if versions.get(key) != Some(&c.version) {
                kind.validate(c.value, driver, match kind {Kind::Voice(id) if !driver.control_voices.contains(id)=>gameplay_tick,_=>world.tick()}, false, self.graph)?;
                graph_changed |= matches!(kind,Kind::Bus(_));
                versions.insert(key.clone(), c.version);
                #[cfg(test)]
                self.validations.set(self.validations.get() + 1);
            }
        }
        if self.graph && graph_changed {
            let rows=self.rows.iter().filter_map(|(key,kind)|if let Kind::Bus(id)=kind {Some((id,key))}else{None})
                .map(|(id,key)|world.inspect_component(key).map(|c|(id.as_str(),c.map(|c|c.value))).map_err(execution)).collect::<Result<Vec<_>,_>>()?;
            super::graph::routes(rows.into_iter())?;
        }
        Ok(())
    }
}
impl<V: ComponentValidator + 'static> NativeExecution<V> {

}

#[cfg(test)]
mod tests;

impl super::super::SimulationSystems {
    pub(crate) fn validate_audio_commit<V: ComponentValidator + 'static>(
        &mut self, frame: &super::super::WorldStage<'_, V>,
    ) -> Result<(), ExecutionError> {
        let Some(audio) = &self.audio else {
            return Ok(());
        };
        let driver = audio.borrow();
        let Some(bindings) = &driver.v2 else {
            return Ok(());
        };
        let mut world = frame.world.borrow_mut();
        // Read-only engine scope; never grants new component write authority.
        world
            .begin_engine_system(Rc::new(BTreeSet::new()))
            .map_err(execution)?;
        let result = bindings.validate_tick_at(&driver, &world,frame.state.borrow().gameplay_tick(world.tick()));
        let end = world.end_system().map_err(execution);
        result.and(end)
    }
}
