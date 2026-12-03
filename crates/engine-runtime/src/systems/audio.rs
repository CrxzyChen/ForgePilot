//! Deterministic audio intent. No device clock, codec, resource bytes or I/O.
use super::{ExecutionError, NativeExecution, failure};
use crate::native_components::{
    ComponentKey, ComponentValidator, FieldWrite, ResidentComponents, StorageError, semantic_id,
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    cell::RefCell,
    collections::{BTreeMap, BTreeSet},
    rc::Rc,
};

mod v2;
mod graph;

// A cold admission borrow ends before an audio driver becomes live.
type ValidationComponents<'a> = BTreeMap<&'a ComponentKey, crate::native_components::observation::CommittedComponent<'a>>;

#[cfg(test)]
mod restore_validation_tests;

const SAFE_INTEGER: u64 = 9_007_199_254_740_991;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(untagged)]
pub enum AudioSource {
    V1(AudioSourceV1),
    V2(v2::AudioSourceV2),
}
impl AudioSource {
    pub(crate) fn output_bindings(&self)->Vec<(String,ComponentKey)>{match self {Self::V1(v)=>v.voices.iter().map(|b|(b.id.clone(),b.key.clone())).collect(),Self::V2(v)=>v.output_bindings()}}
    /// Reuse initial driver admission without creating a VM or running modules.
    pub(crate) fn validate_initial<V: ComponentValidator>(
        &self,
        world: &ResidentComponents<V>,
    ) -> Result<(), ExecutionError> {
        let driver = AudioSystem::new(self.clone())?;
        if let Some(bindings) = &driver.v2 {
            bindings.validate_world(&driver, world, true)
        } else {
            driver.validate_world(world)
        }
    }
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct AudioSourceV1 {
    version: String,
    clips: Vec<Clip>,
    buses: Vec<String>,
    voices: Vec<Binding>,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Clip {
    id: String,
    sample_rate: u32,
    frames: u64,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Binding {
    id: String,
    key: ComponentKey,
}
#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Voice {
    schema_version: String,
    voice_id: String,
    clip_id: String,
    bus_id: String,
    anchor_tick: u64,
    position_units: u64,
    play_sequence: u64,
    playing: bool,
    #[serde(rename = "loop")]
    looping: bool,
    volume: f64,
}
#[derive(Debug, Deserialize)]
#[serde(tag = "op", rename_all = "snake_case", deny_unknown_fields)]
enum Control {
    Play { clip: String, looping: bool },
    Pause {},
    Resume {},
    Stop {},
    Seek { frame: u64 },
    Volume { value: f64 },
    Bus { id: String },
}
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct Request {
    voice: String,
    control: Control,
}
pub(crate) struct AudioSystem {
    control_voices:BTreeSet<String>,
    v2: Option<v2::AudioBindings>,
    clips: BTreeMap<String, Clip>,
    buses: BTreeSet<String>,
    voices: BTreeMap<String, Binding>,
    keys: Rc<BTreeSet<ComponentKey>>,
    pub(crate) pending: BTreeMap<String, Value>,
    pub(crate) queued: usize,
}
fn err(code: &'static str) -> StorageError {
    StorageError {
        code,
        operation: None,
        key: None,
        detail: code.into(),
    }
}
fn execution(e: StorageError) -> ExecutionError {
    failure(e.code, e.detail)
}

impl AudioSourceV1 {
    pub(crate) fn prepare_policy(
        &self,
        policy: &mut crate::admission::EnginePolicy,
        base: &str,
    ) -> Result<String, ExecutionError> {
        if base.len() != 64
            || !base
                .bytes()
                .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
        {
            return Err(failure(
                "SDK_PROJECT_REVISION_INVALID",
                "Invalid source project revision",
            ));
        }
        if self.version != "native-audio-controls/1"
            || !(1..=128).contains(&self.voices.len())
            || !(1..=1024).contains(&self.clips.len())
            || !(1..=32).contains(&self.buses.len())
        {
            return Err(failure(
                "SDK_AUDIO_SOURCE_INVALID",
                "Invalid audio selection or budget",
            ));
        }
        let keys: BTreeSet<_> = self.voices.iter().map(|v| v.key.clone()).collect();
        if keys.len() != self.voices.len()
            || keys
                .iter()
                .any(|key| !semantic_id(&key.object) || !semantic_id(&key.component))
        {
            return Err(failure(
                "SDK_AUDIO_SOURCE_INVALID",
                "Invalid or duplicate voice key",
            ));
        }
        policy.components.extend(keys);
        policy.component_types.insert("audio:voice".into());
        Ok(format!(
            "{:x}",
            Sha256::digest(
                serde_json::to_vec(&("native-audio-controls/1", base, self))
                    .map_err(|e| failure("SDK_REVISION_ERROR", e))?
            )
        ))
    }
}
impl AudioSystem {
    fn new(source: AudioSource) -> Result<Self, ExecutionError> {
        let (source, v2) = match source {
            AudioSource::V1(source) => (source, None),
            AudioSource::V2(source) => {
                source.validate()?;
                let common = source.common();
                (common, Some(v2::AudioBindings::new(source)))
            }
        };
        let mut clips = BTreeMap::new();
        for clip in source.clips {
            if !semantic_id(&clip.id)
                || !(8000..=192000).contains(&clip.sample_rate)
                || clip.frames == 0
                || clip.frames > u64::from(clip.sample_rate) * 601
                || clips.contains_key(&clip.id)
            {
                return Err(failure(
                    "SDK_AUDIO_SOURCE_INVALID",
                    "Invalid or duplicate clip metadata",
                ));
            }
            clips.insert(clip.id.clone(), clip);
        }
        let mut buses = BTreeSet::new();
        for bus in source.buses {
            if !semantic_id(&bus) || !buses.insert(bus) {
                return Err(failure(
                    "SDK_AUDIO_SOURCE_INVALID",
                    "Invalid or duplicate bus",
                ));
            }
        }
        let mut voices = BTreeMap::new();
        for binding in source.voices {
            if !semantic_id(&binding.id) || voices.contains_key(&binding.id) {
                return Err(failure(
                    "SDK_AUDIO_SOURCE_INVALID",
                    "Invalid or duplicate voice",
                ));
            }
            voices.insert(binding.id.clone(), binding);
        }
        let keys = Rc::new(voices.values().map(|v| v.key.clone()).collect());
        Ok(Self {
            control_voices:BTreeSet::new(),
            v2,
            clips,
            buses,
            voices,
            keys,
            pending: BTreeMap::new(),
            queued: 0,
        })
    }
    fn evaluate(
        &self,
        id: &str,
        value: Value,
        tick: u64,
    ) -> Result<(Voice, u64, bool), StorageError> {
        if !self.voices.contains_key(id) {
            return Err(err("SDK_AUDIO_VOICE_UNKNOWN"));
        }
        let voice: Voice =
            serde_json::from_value(value).map_err(|_| err("SDK_AUDIO_STATE_INVALID"))?;
        let clip = self
            .clips
            .get(&voice.clip_id)
            .ok_or_else(|| err("SDK_AUDIO_CLIP_UNKNOWN"))?;
        if voice.schema_version != "native-audio-voice/1"
            || voice.voice_id != id
            || !self.buses.contains(&voice.bus_id)
            || voice.anchor_tick > tick
            || tick > SAFE_INTEGER
            || voice.play_sequence > SAFE_INTEGER
            || !voice.volume.is_finite()
            || !(0.0..=1.0).contains(&voice.volume)
            || voice.position_units > clip.frames * 60
        {
            return Err(err("SDK_AUDIO_STATE_INVALID"));
        }
        let elapsed = if voice.playing {
            u128::from(tick - voice.anchor_tick) * u128::from(clip.sample_rate)
        } else {
            0
        };
        let absolute = u128::from(voice.position_units) + elapsed;
        let duration = u128::from(clip.frames) * 60;
        let position = if voice.looping {
            absolute % duration
        } else {
            absolute.min(duration)
        } as u64;
        let playing = voice.playing && (voice.looping || absolute < duration);
        Ok((voice, position, playing))
    }
    pub(crate) fn validate_world<V: ComponentValidator>(
        &self,
        world: &ResidentComponents<V>,
    ) -> Result<(), ExecutionError> {
        self.validate_world_observed(world, &mut |_| {})
    }
    fn validate_world_observed<V: ComponentValidator>(
        &self,
        world: &ResidentComponents<V>,
        observed: &mut dyn FnMut(&'static str),
    ) -> Result<(), ExecutionError> {
        self.validate_world_at(world,world.tick(),false,observed)
    }
    fn validate_world_at<V:ComponentValidator>(&self,world:&ResidentComponents<V>,gameplay_tick:u64,initial:bool,observed:&mut dyn FnMut(&'static str))->Result<(),ExecutionError>{
        if let Some(bindings) = &self.v2 {
            return bindings.validate_world_at(self, world,gameplay_tick, initial, observed);
        }
        let values: ValidationComponents<'_> = world.committed_components().map_err(execution)?.collect();
        observed("restore-audio-component-index");
        self.validate_components_at(&values, world.tick(),gameplay_tick)?;
        observed("restore-audio-state-validation");
        Ok(())
    }
    fn validate_components(
        &self,
        values: &ValidationComponents<'_>,
        tick: u64,
    ) -> Result<(), ExecutionError> {self.validate_components_at(values,tick,tick)}
    fn validate_components_at(&self,values:&ValidationComponents<'_>,tick:u64,gameplay_tick:u64)->Result<(),ExecutionError>{
        if values
            .values()
            .filter(|c| c.component_type.as_deref() == Some("audio:voice"))
            .count()
            != self.voices.len()
        {
            return Err(failure(
                "SDK_AUDIO_STATE_INVALID",
                "Voice set differs from source",
            ));
        }
        for (id, binding) in &self.voices {
            let component = values
                .get(&binding.key)
                .ok_or_else(|| failure("SDK_AUDIO_STATE_INVALID", "Missing voice"))?;
            if !component.enabled || component.component_type.as_deref() != Some("audio:voice") {
                return Err(failure(
                    "SDK_AUDIO_STATE_INVALID",
                    "Invalid voice component",
                ));
            }
            self.evaluate(id, component.value.clone(), if self.control_voices.contains(id){tick}else{gameplay_tick})
                .map_err(execution)?;
        }
        Ok(())
    }
    fn read<V: ComponentValidator>(
        &self,
        world: &ResidentComponents<V>,
        id: &str,
    ) -> Result<Value, StorageError> {
        let binding = self
            .voices
            .get(id)
            .ok_or_else(|| err("SDK_AUDIO_VOICE_UNKNOWN"))?;
        world.read(&world.view(&binding.key)?, "")
    }
    fn queue<V: ComponentValidator>(
        &mut self,
        world: &ResidentComponents<V>,
        writable: &BTreeSet<ComponentKey>,
        request: Request,
        tick: u64,
    ) -> Result<(), StorageError> {
        let binding = self
            .voices
            .get(&request.voice)
            .ok_or_else(|| err("SDK_AUDIO_VOICE_UNKNOWN"))?;
        if !writable.contains(&binding.key) {
            return Err(err("SDK_AUDIO_WRITE_DENIED"));
        }
        if self.queued >= 256 {
            return Err(err("SDK_AUDIO_COMMAND_LIMIT"));
        }
        let prior = match self.pending.get(&request.voice) {
            Some(value) => value.clone(),
            None => self.read(world, &request.voice)?,
        };
        let (mut voice, position, playing) = self.evaluate(&request.voice, prior, tick)?;
        voice.anchor_tick = tick;
        voice.position_units = position;
        voice.playing = playing;
        match request.control {
            Control::Play { clip, looping } => {
                voice.clip_id = clip;
                voice.looping = looping;
                voice.playing = true;
                voice.position_units = 0;
                voice.play_sequence = voice
                    .play_sequence
                    .checked_add(1)
                    .ok_or_else(|| err("SDK_AUDIO_SEQUENCE_EXHAUSTED"))?;
                if voice.play_sequence > SAFE_INTEGER {
                    return Err(err("SDK_AUDIO_SEQUENCE_EXHAUSTED"));
                }
            }
            Control::Pause {} => voice.playing = false,
            Control::Resume {} => voice.playing = true,
            Control::Stop {} => {
                voice.playing = false;
                voice.position_units = 0;
            }
            Control::Seek { frame } => {
                voice.position_units = frame
                    .checked_mul(60)
                    .ok_or_else(|| err("SDK_AUDIO_STATE_INVALID"))?;
            }
            Control::Volume { value } => voice.volume = value,
            Control::Bus { id } => voice.bus_id = id,
        }
        let value = serde_json::to_value(voice).map_err(|_| err("SDK_AUDIO_STATE_INVALID"))?;
        self.evaluate(&request.voice, value.clone(), tick)?;
        self.pending.insert(request.voice, value);
        self.queued += 1;
        Ok(())
    }
}
impl<V: ComponentValidator + 'static> NativeExecution<V> {
    pub(crate) fn install_audio_controls(
        &mut self,
        source: Rc<AudioSource>,
        initial: bool,
    ) -> Result<(), ExecutionError> {
        self.install_audio_controls_observed(source, initial, &mut |_| {})
    }
    pub(crate) fn install_audio_controls_observed(
        &mut self,
        source: Rc<AudioSource>,
        initial: bool,
        observed: &mut dyn FnMut(&'static str),
    ) -> Result<(), ExecutionError> {
        if self.systems.audio.is_some() {
            return Err(failure(
                "SDK_AUDIO_SOURCE_INVALID",
                "Duplicate audio driver",
            ));
        }
        let definition=source.clone();
        let mut driver = AudioSystem::new((*source).clone())?;
        let state=self.state.borrow();
        if let Some(pause)=&state.game_pause {driver.control_voices=driver.voices.keys().filter(|id|pause.source.control_audio(id)).cloned().collect();}
        observed("restore-audio-driver-admission");
        driver.validate_world_at(&self.world.borrow(),state.gameplay_tick(self.tick()),initial,observed)?;
        self.systems.audio = Some(Rc::new(RefCell::new(driver)));
        self.restore_policies.audio=Some(definition);
        Ok(())
    }

}
pub(crate) fn bind<'js, V: ComponentValidator + 'static>(
    ctx: &ai_game_script_quickjs::rquickjs::Ctx<'js>,
    sdk: &ai_game_script_quickjs::rquickjs::Object<'js>,
    world: &Rc<RefCell<ResidentComponents<V>>>,
    driver: &Rc<RefCell<AudioSystem>>,
    writable: &Rc<BTreeSet<ComponentKey>>,
    tick: u64,
    gameplay_tick:u64,
) -> ai_game_script_quickjs::rquickjs::Result<()> {
    use ai_game_script_quickjs::rquickjs::{Ctx, Value as JsValue, function::Func};
    use ai_game_script_quickjs::world_bindings::binding::{from_js, throw, to_js};
    let scope = world.borrow().scope_token().map_err(|e| throw(ctx, e))?;
    let target = Rc::clone(world);
    let audio = Rc::clone(driver);
    let permissions = Rc::clone(writable);
    sdk.prop(
        "controlAudio",
        Func::from(move |ctx: Ctx<'js>, value: JsValue<'js>| {
            target
                .borrow()
                .check_scope(scope)
                .map_err(|e| throw(&ctx, e))?;
            let request: Request = serde_json::from_value(from_js(&value, 0, &mut 0, &mut 0)?)
                .map_err(|_| throw(&ctx, err("SDK_AUDIO_COMMAND_INVALID")))?;
            let world = target.borrow();
            world.check_scope(scope).map_err(|e| throw(&ctx, e))?;
            let time=if audio.borrow().control_voices.contains(&request.voice){tick}else{gameplay_tick};
            audio
                .borrow_mut()
                .queue(&world, &permissions, request, time)
                .map_err(|e| throw(&ctx, e))
        }),
    )?;
    let target = Rc::clone(world);
    let audio = Rc::clone(driver);
    sdk.prop("readAudio", Func::from(move |ctx: Ctx<'js>, value: JsValue<'js>| {
        target.borrow().check_scope(scope).map_err(|e| throw(&ctx, e))?;
        let id: String = serde_json::from_value(from_js(&value, 0, &mut 0, &mut 0)?).map_err(|_| throw(&ctx, err("SDK_AUDIO_COMMAND_INVALID")))?;
        let world = target.borrow(); world.check_scope(scope).map_err(|e| throw(&ctx, e))?;
        let driver = audio.borrow(); let value = driver.read(&world, &id).map_err(|e| throw(&ctx, e))?;
        let (voice, units, playing) = driver.evaluate(&id, value, if driver.control_voices.contains(&id){tick}else{gameplay_tick}).map_err(|e| throw(&ctx, e))?;
        to_js(&ctx, json!({"voice":id,"clip":voice.clip_id,"bus":voice.bus_id,"frame":units/60,"subFrame":units%60,"playing":playing,"loop":voice.looping,"volume":voice.volume,"playSequence":voice.play_sequence}))
    }))?;
    Ok(())
}

impl super::SimulationSystems {
    pub(crate) fn step_audio_controls<V: ComponentValidator + 'static>(&mut self, frame: &super::WorldStage<'_, V>) -> Result<(), ExecutionError> {
        let Some(driver) = &self.audio else {
            return Ok(());
        };
        let driver = driver.borrow();
        if driver.pending.is_empty() {
            return Ok(());
        }
        let mut world = frame.world.borrow_mut();
        world
            .begin_engine_system(Rc::clone(&driver.keys))
            .map_err(execution)?;
        let writes = driver
            .pending
            .iter()
            .map(|(id, value)| FieldWrite {
                key: driver.voices[id].key.clone(),
                pointer: "".into(),
                value: value.clone(),
            })
            .collect();
        world.write_batch(writes).map_err(execution)?;
        world.end_system().map_err(execution)
    }
}
