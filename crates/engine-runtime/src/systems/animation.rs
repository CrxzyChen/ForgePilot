use super::{ExecutionError, NativeExecution, failure};
use crate::native_components::{
    ComponentKey, ComponentValidator, FieldWrite, ResidentComponents, StorageError,
};
use ai_game_animation::animation_instance::{Clip, InstanceTime, instance_position_from_time};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    cell::RefCell,
    collections::{BTreeMap, BTreeSet},
    rc::Rc,
};
mod actions;
mod controllers;
mod deformations;
mod events;
#[allow(dead_code)] // Codec prerequisite; selected controller installation remains unavailable.
mod locomotion_component;
mod presentation;
pub use presentation::{CapturedAnimationPoses,PosePreparationPhase};
mod resources;
mod roots;

// Short-lived cold admission index. Values remain owned by the committed world.
type ValidationComponents<'a> = BTreeMap<&'a ComponentKey, crate::native_components::observation::CommittedComponent<'a>>;

#[cfg(test)]
mod restore_validation_tests;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct AnimationClockSource {
    version: String,
    catalog: Vec<Catalog>,
    bindings: Vec<Binding>,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "present_skins"
    )]
    skins: Option<Vec<SkinBinding>>,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "events::present"
    )]
    events: Option<events::EventSource>,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "controllers::present"
    )]
    controllers: Option<controllers::ControllerSource>,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "roots::present"
    )]
    roots: Option<roots::RootSource>,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "actions::present"
    )]
    actions: Option<actions::ActionSource>,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "deformations::present"
    )]
    deformations: Option<deformations::DeformationSource>,
}
impl AnimationClockSource {
    pub(crate) fn output_bindings(&self)->Vec<(String,ComponentKey)> {self.bindings.iter().map(|b|(b.id.clone(),b.key.clone())).collect()}
    pub(crate) fn supports_game_pause(&self)->bool {self.events.is_none()&&self.controllers.is_none()&&self.roots.is_none()&&self.actions.is_none()&&self.deformations.is_none()}
}
fn present_skins<'de, D: serde::Deserializer<'de>>(
    d: D,
) -> Result<Option<Vec<SkinBinding>>, D::Error> {
    Vec::<SkinBinding>::deserialize(d).map(Some)
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct SkinBinding {
    key: ComponentKey,
    value: SkinValue,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SkinValue {
    clock_object: String,
    clock_component: String,
    source_path: String,
    source_hash: String,
    skin_id: String,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Catalog {
    id: String,
    ticks_per_second: u64,
    clips: Vec<ClipSpec>,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct ClipSpec {
    id: String,
    duration_ticks: f64,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Binding {
    id: String,
    key: ComponentKey,
    animation: String,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Clock {
    schema_version: String,
    instance_id: String,
    animation_id: String,
    clip_id: String,
    simulation_ticks_per_second: u64,
    anchor_tick: u64,
    position_tick: f64,
    speed_numerator: u64,
    speed_denominator: u64,
    playing: bool,
    #[serde(rename = "loop")]
    looping: bool,
}
#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "op", rename_all = "snake_case", deny_unknown_fields)]
pub(crate) enum Control {
    Pause,
    Resume,
    Seek { position_tick: f64 },
    Speed { numerator: u64, denominator: u64 },
    Play { clip: String, looping: bool },
}
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct Request {
    instance: String,
    control: Control,
}
pub(crate) struct AnimationSystem {
    control_instances:BTreeSet<String>,
    skins: Vec<SkinBinding>,
    bindings: BTreeMap<String, Binding>,
    catalog: BTreeMap<String, (u64, BTreeMap<String, Clip>)>,
    pub(crate) pending: BTreeMap<String, Value>,
    pub(crate) queued: usize,
    pub(crate) discontinuities: BTreeMap<String, u64>,
    pub(crate) controller_controls:
        BTreeMap<String, Vec<ai_game_animation::controller_time::TimeControl>>,
    controllers: Option<controllers::ControllerSystem>,
    roots: Option<roots::RootSystem>,
    actions: Option<actions::ActionSystem>,
    deformations: Option<deformations::DeformationSystem>,
    pub(crate) action_controls: BTreeMap<String, Vec<Control>>,
    events: Option<events::EventSystem>,
    keys: Rc<BTreeSet<ComponentKey>>,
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
impl AnimationClockSource {
    pub(crate) fn prepare_policy(
        &self,
        policy: &mut crate::admission::EnginePolicy,
        base: &str,
    ) -> Result<String, ExecutionError> {
        self.prepare_policy_for_pause(policy,base,None)
    }
    pub(crate) fn prepare_policy_for_pause(&self,policy:&mut crate::admission::EnginePolicy,base:&str,pause:Option<&crate::native_execution::game_pause::Source>)->Result<String,ExecutionError>{
        let actors=self.bindings.iter().filter(|b|!pause.is_some_and(|p|p.control_animation(&b.id))).count();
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
        if !matches!(
            self.version.as_str(),
            "native-animation-clocks/1"
                | "native-animation-clocks/2"
                | "native-animation-clocks/3"
                | "native-animation-clocks/4"
                | "native-animation-clocks/5"
                | "native-animation-clocks/6"
                | "native-animation-clocks/7"
        ) || (self.version == "native-animation-clocks/1" && self.skins.is_some())
            || (self.version == "native-animation-clocks/2"
                && self
                    .skins
                    .as_ref()
                    .is_none_or(|s| s.is_empty() || s.len() > 4096))
            || (matches!(
                self.version.as_str(),
                "native-animation-clocks/3"
                    | "native-animation-clocks/4"
                    | "native-animation-clocks/5"
                    | "native-animation-clocks/6"
                    | "native-animation-clocks/7"
            ) && self.events.is_none())
            || (!matches!(
                self.version.as_str(),
                "native-animation-clocks/3"
                    | "native-animation-clocks/4"
                    | "native-animation-clocks/5"
                    | "native-animation-clocks/6"
                    | "native-animation-clocks/7"
            ) && self.events.is_some())
            || (matches!(
                self.version.as_str(),
                "native-animation-clocks/4"
                    | "native-animation-clocks/5"
                    | "native-animation-clocks/6"
                    | "native-animation-clocks/7"
            ) && self.controllers.is_none())
            || (!matches!(
                self.version.as_str(),
                "native-animation-clocks/4"
                    | "native-animation-clocks/5"
                    | "native-animation-clocks/6"
                    | "native-animation-clocks/7"
            ) && self.controllers.is_some())
            || (matches!(
                self.version.as_str(),
                "native-animation-clocks/5"
                    | "native-animation-clocks/6"
                    | "native-animation-clocks/7"
            ) && self.roots.is_none())
            || (!matches!(
                self.version.as_str(),
                "native-animation-clocks/5"
                    | "native-animation-clocks/6"
                    | "native-animation-clocks/7"
            ) && self.roots.is_some())
            || (matches!(
                self.version.as_str(),
                "native-animation-clocks/6" | "native-animation-clocks/7"
            ) && self.actions.is_none())
            || (!matches!(
                self.version.as_str(),
                "native-animation-clocks/6" | "native-animation-clocks/7"
            ) && self.actions.is_some())
            || (self.version == "native-animation-clocks/7" && self.deformations.is_none())
            || (self.version != "native-animation-clocks/7" && self.deformations.is_some())
            || self
                .skins
                .as_ref()
                .is_some_and(|s| s.is_empty() || s.len() > 4096)
            || self.bindings.is_empty()
            || self.bindings.len() > 4096
            || self.catalog.is_empty()
            || self.catalog.len() > 256
        {
            return Err(failure(
                "SDK_ANIMATION_SOURCE_INVALID",
                "Invalid clock capability or budget",
            ));
        }
        let skins = self.skins.as_deref().unwrap_or(&[]);
        if let Some(events) = &self.events {
            if actors > 32 || events.bindings.len() != actors {
                return Err(failure(
                    "SDK_ANIMATION_EVENT_INVALID",
                    "Event binding/actor budget differs from clock set",
                ));
            }
            crate::native_components::value_charge(&events.definition).map_err(execution)?;
        }
        if let Some(controllers) = &self.controllers {
            if actors > 32 || controllers.bindings.len() != actors {
                return Err(failure(
                    "SDK_ANIMATION_CONTROLLER_INVALID",
                    "Controller actor/binding budget",
                ));
            }
            crate::native_components::value_charge(&controllers.definition).map_err(execution)?;
        }
        if let Some(roots) = &self.roots {
            if roots.bindings.len() != actors || roots.bindings.len() > 32 {
                return Err(failure(
                    "SDK_ANIMATION_ROOT_INVALID",
                    "Root actor/binding budget",
                ));
            }
            resources::profile_bytes(&roots.definition, "SDK_ANIMATION_ROOT_INVALID")?;
        }
        if let Some(actions) = &self.actions {
            if actions.bindings.len() != actors || actions.bindings.len() > 32 {
                return Err(failure(
                    "SDK_ANIMATION_ACTION_INVALID",
                    "Action actor/binding budget",
                ));
            }
            crate::native_components::value_charge(&actions.definition).map_err(execution)?;
        }
        if let Some(d) = &self.deformations {
            if d.bindings.len() != actors || d.bindings.len() > 32 {
                return Err(failure(
                    "SDK_ANIMATION_DEFORMATION_INVALID",
                    "Deformation actor/binding budget",
                ));
            }
            deformations::profile_bytes(&d.constraints)?;
            deformations::profile_bytes(&d.morph)?;
        }
        let keys: BTreeSet<_> = self
            // Every source-owned output/input has one distinct semantic key.
            .bindings
            .iter()
            .map(|b| b.key.clone())
            .chain(skins.iter().map(|b| b.key.clone()))
            .chain(
                self.events
                    .iter()
                    .flat_map(|e| e.bindings.iter().map(|b| b.key.clone())),
            )
            .chain(self.controllers.iter().flat_map(|c| {
                c.bindings
                    .iter()
                    .flat_map(|b| [b.key.clone(), b.parameters.clone()])
            }))
            .chain(
                self.roots
                    .iter()
                    .flat_map(|r| r.bindings.iter().map(|b| b.key.clone())),
            )
            .chain(self.actions.iter().flat_map(|a|a.bindings.iter().map(|b|b.key.clone())))
            .chain(self.deformations.iter().flat_map(|d|d.bindings.iter().map(|b|b.key.clone())))
            .collect();
        if keys.len()
            != self.bindings.len()
                + skins.len()
                + self.events.as_ref().map_or(0, |e| e.bindings.len())
                + self
                    .controllers
                    .as_ref()
                    .map_or(0, |c| c.bindings.len() * 2)
                + self.roots.as_ref().map_or(0, |r| r.bindings.len())
                + self.actions.as_ref().map_or(0, |a| a.bindings.len())
                + self.deformations.as_ref().map_or(0, |d| d.bindings.len())
        {
            return Err(failure(
                "SDK_ANIMATION_SOURCE_INVALID",
                "Duplicate clock binding",
            ));
        }
        // Parameter inputs remain guest-writable through their ordinary declared
        // permissions. Controller state, clocks, skins and cursors stay owned.
        let parameter_keys: BTreeSet<_> = self
            .controllers
            .iter()
            .flat_map(|c| c.bindings.iter().map(|b| b.parameters.clone()))
            .chain(
                self.deformations
                    .iter()
                    .flat_map(|d| d.bindings.iter().map(|b| b.key.clone())),
            )
            .collect();
        policy
            .components
            .extend(keys.into_iter().filter(|k| !parameter_keys.contains(k)));
        policy.component_types.insert("animation:clock".into());
        if !skins.is_empty() {
            policy.component_types.insert("render:animation".into());
        }
        if self.events.is_some() {
            policy
                .component_types
                .insert("animation:event-cursor".into());
        }
        if self.controllers.is_some() {
            policy.component_types.insert("animation:controller".into());
        }
        if self.roots.is_some() {
            policy.component_types.insert("animation:root-state".into());
        }
        if self.actions.is_some() {
            policy
                .component_types
                .insert("animation:action-state".into());
        }
        Ok(format!(
            "{:x}",
            Sha256::digest(
                serde_json::to_vec(&(base, self)).map_err(|e| failure("SDK_REVISION_ERROR", e))?
            )
        ))
    }
}
impl AnimationSystem {
    fn new(source: AnimationClockSource) -> Result<Self, ExecutionError> {Self::new_for_pause(source,None)}
    fn new_for_pause(source:AnimationClockSource,pause:Option<&crate::native_execution::game_pause::Source>)->Result<Self,ExecutionError>{
        let control_instances:BTreeSet<_>=source.bindings.iter().filter(|b|pause.is_some_and(|p|p.control_animation(&b.id))).map(|b|b.id.clone()).collect();
        let mut catalog = BTreeMap::new();
        let mut bindings = BTreeMap::new();
        for entry in source.catalog {
            if !crate::native_components::semantic_id(&entry.id)
                || !(1..=48000).contains(&entry.ticks_per_second)
                || entry.clips.is_empty()
                || entry.clips.len() > 256
            {
                return Err(failure(
                    "SDK_ANIMATION_SOURCE_INVALID",
                    "Invalid clock catalog",
                ));
            }
            let mut clips = BTreeMap::new();
            for clip in entry.clips {
                if !crate::native_components::semantic_id(&clip.id)
                    || !clip.duration_ticks.is_finite()
                    || clip.duration_ticks <= 0.0
                    || clip.duration_ticks > 9_007_199_254_740_991.0
                {
                    return Err(failure(
                        "SDK_ANIMATION_SOURCE_INVALID",
                        "Invalid clock clip",
                    ));
                }
                let value: Clip = serde_json::from_value(
                    json!({"id":clip.id,"durationTicks":clip.duration_ticks,"tracks":[]}),
                )
                .map_err(|e| failure("SDK_ANIMATION_SOURCE_INVALID", e))?;
                if clips.insert(clip.id, value).is_some() {
                    return Err(failure("SDK_ANIMATION_SOURCE_INVALID", "Duplicate clip"));
                }
            }
            if catalog
                .insert(entry.id, (entry.ticks_per_second, clips))
                .is_some()
            {
                return Err(failure(
                    "SDK_ANIMATION_SOURCE_INVALID",
                    "Duplicate animation",
                ));
            }
        }
        for binding in source.bindings {
            if !binding.id.starts_with("animation-instance:")
                || !crate::native_components::semantic_id(&binding.id)
                || !catalog.contains_key(&binding.animation)
                || bindings.contains_key(&binding.id)
            {
                return Err(failure(
                    "SDK_ANIMATION_SOURCE_INVALID",
                    "Invalid instance binding",
                ));
            }
            bindings.insert(binding.id.clone(), binding);
        }
        let gameplay_bindings=bindings.iter().filter(|(id,_)|!control_instances.contains(*id)).map(|(id,b)|(id.clone(),b.clone())).collect();
        let events = source
            .events
            .as_ref()
            .map(|e| events::EventSystem::new(e, &gameplay_bindings, &catalog))
            .transpose()?;
        let controllers = source
            .controllers
            .map(|c| controllers::ControllerSystem::new(c, &gameplay_bindings, &catalog))
            .transpose()?;
        let actions = source
            .actions
            .map(|a| {
                actions::ActionSystem::new(
                    a,
                    &gameplay_bindings,
                    &source
                        .roots
                        .as_ref()
                        .ok_or_else(|| {
                            failure("SDK_ANIMATION_ACTION_INVALID", "Action pose source missing")
                        })?
                        .definition,
                )
            })
            .transpose()?;
        let roots = source
            .roots
            .map(|r| roots::RootSystem::new(r, &gameplay_bindings, &catalog))
            .transpose()?;
        let deformations = source
            .deformations
            .map(|d| {
                deformations::DeformationSystem::new(
                    d,
                    &gameplay_bindings,
                    &roots
                        .as_ref()
                        .ok_or_else(|| {
                            failure("SDK_ANIMATION_DEFORMATION_INVALID", "Missing pose source")
                        })?
                        .program,
                )
            })
            .transpose()?;
        let keys: Rc<BTreeSet<ComponentKey>> = Rc::new(
            bindings
                .values()
                .map(|b| b.key.clone())
                .chain(events.iter().flat_map(|e| e.bindings.values().cloned()))
                .chain(
                    controllers
                        .iter()
                        .flat_map(|c| c.bindings.values().map(|b| b.key.clone())),
                )
                .chain(roots.iter().flat_map(|r| r.keys().cloned()))
                .chain(actions.iter().flat_map(|a| a.keys().cloned()))
                .collect(),
        );
        let skins = source.skins.unwrap_or_default();
        let mut objects = BTreeSet::new();
        for skin in &skins {
            let value = &skin.value;
            let path = &value.source_path;
            if !objects.insert(&skin.key.object)
                || !crate::native_components::semantic_id(&skin.key.object)
                || !crate::native_components::semantic_id(&skin.key.component)
                || !crate::native_components::semantic_id(&value.skin_id)
                || !bindings.values().any(|b| {
                    b.key
                        == ComponentKey {
                            object: value.clock_object.clone(),
                            component: value.clock_component.clone(),
                        }
                })
                || path.len() > 240
                || !path.starts_with("animations/")
                || !path.ends_with(".animation.json")
                || !path
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b"_./-".contains(&b))
                || path
                    .split('/')
                    .any(|p| p.is_empty() || p == "." || p == "..")
                || value.source_hash.len() != 64
                || !value
                    .source_hash
                    .bytes()
                    .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
            {
                return Err(failure(
                    "SDK_ANIMATION_SOURCE_INVALID",
                    "Invalid static skin binding",
                ));
            }
        }
        Ok(Self {
            control_instances,
            skins,
            bindings,
            catalog,
            pending: BTreeMap::new(),
            queued: 0,
            discontinuities: BTreeMap::new(),
            controller_controls: BTreeMap::new(),
            controllers,
            roots,
            actions,
            deformations,
            action_controls: BTreeMap::new(),
            events,
            keys,
        })
    }
    fn evaluate(
        &self,
        id: &str,
        value: Value,
        tick: u64,
    ) -> Result<(Clock, f64, f64), StorageError> {
        let binding = self
            .bindings
            .get(id)
            .ok_or_else(|| err("SDK_ANIMATION_INSTANCE_UNKNOWN"))?;
        let clock: Clock =
            serde_json::from_value(value).map_err(|_| err("SDK_ANIMATION_STATE_INVALID"))?;
        if clock.instance_id != id || clock.animation_id != binding.animation {
            return Err(err("SDK_ANIMATION_STATE_INVALID"));
        }
        let (rate, clips) = &self.catalog[&binding.animation];
        let clip = clips
            .get(&clock.clip_id)
            .ok_or_else(|| err("SDK_ANIMATION_CLIP_UNKNOWN"))?;
        let instance = InstanceTime {schema_version:&clock.schema_version,instance_id:&clock.instance_id,
            animation_id:&clock.animation_id,clip_id:&clock.clip_id,simulation_ticks_per_second:clock.simulation_ticks_per_second,
            anchor_tick:clock.anchor_tick,position_tick:clock.position_tick,speed_numerator:clock.speed_numerator,
            speed_denominator:clock.speed_denominator,playing:clock.playing};
        let absolute = instance_position_from_time(&binding.animation, *rate, instance, clip, tick)
            .map_err(|_| err("SDK_ANIMATION_STATE_INVALID"))?;
        let phase = if clock.looping {
            absolute % clip.duration_ticks
        } else {
            absolute.min(clip.duration_ticks)
        };
        Ok((clock, absolute, phase))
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
        self.validate_world_at(world,world.tick(),observed)
    }
    fn validate_world_at<V:ComponentValidator>(&self,world:&ResidentComponents<V>,gameplay_tick:u64,observed:&mut dyn FnMut(&'static str))->Result<(),ExecutionError>{
        let values: ValidationComponents<'_> = world.committed_components().map_err(execution)?.collect();
        observed("restore-animation-component-index");
        self.validate_components_at(&values, world.tick(),gameplay_tick)?;
        observed("restore-animation-state-validation");
        Ok(())
    }
    fn validate_components(
        &self,
        values: &ValidationComponents<'_>,
        tick: u64,
    ) -> Result<(), ExecutionError> {
        self.validate_components_at(values,tick,tick)
    }
    fn validate_components_at(&self,values:&ValidationComponents<'_>,global_tick:u64,tick:u64)->Result<(),ExecutionError>{
        if values
            .values()
            .filter(|v| v.component_type.as_deref() == Some("render:animation"))
            .count()
            != self.skins.len()
        {
            return Err(failure(
                "SDK_ANIMATION_STATE_INVALID",
                "Skin binding set differs from source",
            ));
        }
        for skin in &self.skins {
            let expected = serde_json::to_value(&skin.value)
                .map_err(|e| failure("SDK_ANIMATION_SOURCE_INVALID", e))?;
            if !values.get(&skin.key).is_some_and(|v| {
                v.enabled
                    && v.component_type.as_deref() == Some("render:animation")
                    && v.value == &expected
            }) {
                return Err(failure(
                    "SDK_ANIMATION_STATE_INVALID",
                    "Static skin binding differs from source",
                ));
            }
        }
        if values
            .values()
            .filter(|v| v.component_type.as_deref() == Some("animation:clock"))
            .count()
            != self.bindings.len()
        {
            return Err(failure(
                "SDK_ANIMATION_STATE_INVALID",
                "Clock binding set differs from source",
            ));
        }
        for (id, binding) in &self.bindings {
            let component = values
                .get(&binding.key)
                .ok_or_else(|| failure("SDK_ANIMATION_STATE_INVALID", "Clock component missing"))?;
            if component.component_type.as_deref() != Some("animation:clock") {
                return Err(failure(
                    "SDK_ANIMATION_STATE_INVALID",
                    "Clock type mismatch",
                ));
            }
            let (clock, _, _) = self
                .evaluate(id, component.value.clone(), if self.control_instances.contains(id){global_tick}else{tick})
                .map_err(execution)?;
            if !self.control_instances.contains(id) && self.roots.is_some() && self.actions.is_none() && !clock.looping {
                return Err(failure(
                    "SDK_ANIMATION_ROOT_INVALID",
                    "Locomotion root source requires looping base clocks",
                ));
            }
        }
        if let Some(events) = &self.events {
            events.validate_components(self, &values, tick)?;
        }
        if let Some(controllers) = &self.controllers {
            controllers.validate_components(self, &values, tick)?;
        }
        if let Some(roots) = &self.roots {
            roots.validate_components(
                self.controllers.as_ref().ok_or_else(|| {
                    failure("SDK_ANIMATION_ROOT_INVALID", "Root controller missing")
                })?,
                &values,
                tick,
            )?;
        }
        if let Some(actions) = &self.actions {
            actions.validate_components(self, &values, tick)?;
        }
        if let Some(deformations) = &self.deformations {
            deformations.validate_components(&values)?;
        }
        Ok(())
    }
    fn read<V: ComponentValidator>(
        &self,
        world: &ResidentComponents<V>,
        id: &str,
    ) -> Result<Value, StorageError> {
        let key = &self
            .bindings
            .get(id)
            .ok_or_else(|| err("SDK_ANIMATION_INSTANCE_UNKNOWN"))?
            .key;
        world.read(&world.view(key)?, "")
    }
    fn queue<V: ComponentValidator>(
        &mut self,
        world: &ResidentComponents<V>,
        writable: &BTreeSet<ComponentKey>,
        request: Request,
        tick: u64,
    ) -> Result<(), StorageError> {
        let binding = self
            .bindings
            .get(&request.instance)
            .ok_or_else(|| err("SDK_ANIMATION_INSTANCE_UNKNOWN"))?;
        if !writable.contains(&binding.key) {
            return Err(err("SDK_ANIMATION_WRITE_DENIED"));
        }
        if self.queued >= 256 {
            return Err(err("SDK_ANIMATION_COMMAND_LIMIT"));
        }
        if let Some(actions) = self.actions.as_ref().filter(|_|!self.control_instances.contains(&request.instance)) {
            actions.admit(self, world, &request.instance, &request.control)?;
        }
        let previous = match self.pending.get(&request.instance) {
            Some(v) => v.clone(),
            None => self.read(world, &request.instance)?,
        };
        let (mut clock, absolute, _) = self.evaluate(&request.instance, previous, tick)?;
        let controller_control = if self
            .controllers
            .as_ref()
            .is_some_and(|c| c.bindings.contains_key(&request.instance))
        {
            use ai_game_animation::controller_time::TimeControl;
            match &request.control {
                Control::Pause => Some(TimeControl::Pause),
                Control::Resume => Some(TimeControl::Resume),
                Control::Speed {
                    numerator,
                    denominator,
                } => Some(TimeControl::Speed {
                    numerator: *numerator,
                    denominator: *denominator,
                }),
                Control::Play { .. } if self.actions.is_some() => Some(TimeControl::Resume),
                // Same-rate control reanchors global time without changing its
                // value/playing flag, keeping the shown seek clock nonnegative.
                Control::Seek { .. } if self.actions.is_some() => Some(TimeControl::Speed {
                    numerator: clock.speed_numerator,
                    denominator: clock.speed_denominator,
                }),
                Control::Seek { .. } | Control::Play { .. } => {
                    return Err(err("SDK_ANIMATION_CONTROLLER_CONTROL_UNAVAILABLE"));
                }
            }
        } else {
            None
        };
        clock.anchor_tick = tick;
        clock.position_tick = absolute;
        let discontinuity = matches!(request.control, Control::Seek { .. } | Control::Play { .. });
        let action_control = if self.actions.is_some() && !self.control_instances.contains(&request.instance) && discontinuity {
            Some(request.control.clone())
        } else {
            None
        };
        match request.control {
            Control::Pause => clock.playing = false,
            Control::Resume => clock.playing = true,
            Control::Seek { position_tick } => clock.position_tick = position_tick,
            Control::Speed {
                numerator,
                denominator,
            } => {
                clock.speed_numerator = numerator;
                clock.speed_denominator = denominator;
            }
            Control::Play { clip, looping } => {
                clock.clip_id = clip;
                clock.position_tick = 0.0;
                clock.playing = true;
                clock.looping = looping;
            }
        }
        let value = serde_json::to_value(clock).map_err(|_| err("SDK_ANIMATION_STATE_INVALID"))?;
        self.evaluate(&request.instance, value.clone(), tick)?;
        self.pending.insert(request.instance, value);
        if let Some(control) = action_control {
            self.action_controls
                .entry(binding.id.clone())
                .or_default()
                .push(control);
        }
        if let Some(control) = controller_control {
            self.controller_controls
                .entry(binding.id.clone())
                .or_default()
                .push(control);
        }
        if discontinuity && self.events.as_ref().is_some_and(|e|e.bindings.contains_key(&binding.id)) {
            *self.discontinuities.entry(binding.id.clone()).or_default() += 1;
        }
        self.queued += 1;
        Ok(())
    }
}
impl<V: ComponentValidator + 'static> NativeExecution<V> {
    pub(crate) fn install_animation_clocks(
        &mut self,
        source: Rc<AnimationClockSource>,
    ) -> Result<(), ExecutionError> {
        self.install_animation_clocks_observed(source, &mut |_| {})
    }
    pub(crate) fn install_animation_clocks_observed(
        &mut self,
        source: Rc<AnimationClockSource>,
        observed: &mut dyn FnMut(&'static str),
    ) -> Result<(), ExecutionError> {
        if self.systems.animation.is_some() {
            return Err(failure(
                "SDK_ANIMATION_SOURCE_INVALID",
                "Duplicate clock driver",
            ));
        }
        let definition=source.clone();
        let state=self.state.borrow();
        let driver = AnimationSystem::new_for_pause((*source).clone(),state.game_pause.as_ref().map(|p|p.source.as_ref()))?;
        observed("restore-animation-driver-admission");
        driver.validate_world_at(&self.world.borrow(),state.gameplay_tick(self.tick()), observed)?;
        if let Some(roots) = &driver.roots {
            let physics = self.systems
                .physics
                .as_ref()
                .ok_or_else(|| failure("SDK_ANIMATION_ROOT_INVALID", "Root solver missing"))?;
            roots.validate_backend(&physics.borrow(), &driver.bindings)?;
        }
        observed("restore-animation-root-backend-validation");
        self.systems.animation = Some(Rc::new(RefCell::new(driver)));
        self.restore_policies.animation=Some(definition);
        Ok(())
    }

}
pub(crate) fn bind<'js, V: ComponentValidator + 'static>(
    ctx: &ai_game_script_quickjs::rquickjs::Ctx<'js>,
    sdk: &ai_game_script_quickjs::rquickjs::Object<'js>,
    world: &Rc<RefCell<ResidentComponents<V>>>,
    driver: &Rc<RefCell<AnimationSystem>>,
    writable: &Rc<BTreeSet<ComponentKey>>,
    tick: u64,
    gameplay_tick:u64,
) -> ai_game_script_quickjs::rquickjs::Result<()> {
    use ai_game_script_quickjs::rquickjs::{Ctx, Value as JsValue, function::Func};
    use ai_game_script_quickjs::world_bindings::binding::{from_js, throw, to_js};
    let scope = world.borrow().scope_token().map_err(|e| throw(ctx, e))?;
    let target = Rc::clone(world);
    let clocks = Rc::clone(driver);
    let permissions = Rc::clone(writable);
    sdk.prop(
        "controlAnimation",
        Func::from(move |ctx: Ctx<'js>, value: JsValue<'js>| {
            target
                .borrow()
                .check_scope(scope)
                .map_err(|e| throw(&ctx, e))?;
            let request: Request = serde_json::from_value(from_js(&value, 0, &mut 0, &mut 0)?)
                .map_err(|_| throw(&ctx, err("SDK_ANIMATION_COMMAND_INVALID")))?;
            target
                .borrow()
                .check_scope(scope)
                .map_err(|e| throw(&ctx, e))?;
            let time=if clocks.borrow().control_instances.contains(&request.instance){tick}else{gameplay_tick};
            clocks
                .borrow_mut()
                .queue(&target.borrow(), &permissions, request, time)
                .map_err(|e| throw(&ctx, e))
        }),
    )?;
    let target = Rc::clone(world);
    let clocks = Rc::clone(driver);
    sdk.prop("readAnimation",Func::from(move |ctx:Ctx<'js>,value:JsValue<'js>|{
        target.borrow().check_scope(scope).map_err(|e|throw(&ctx,e))?;
        let id:String=serde_json::from_value(from_js(&value,0,&mut 0,&mut 0)?).map_err(|_|throw(&ctx,err("SDK_ANIMATION_COMMAND_INVALID")))?;
        let world=target.borrow();world.check_scope(scope).map_err(|e|throw(&ctx,e))?;
        let driver=clocks.borrow();let value=driver.read(&world,&id).map_err(|e|throw(&ctx,e))?;
        let (clock,absolute,phase)=driver.evaluate(&id,value,if driver.control_instances.contains(&id){tick}else{gameplay_tick}).map_err(|e|throw(&ctx,e))?;
        to_js(&ctx,json!({"instance":id,"clipId":clock.clip_id,"sourceTick":phase,"absoluteTick":absolute,"playing":clock.playing,"loop":clock.looping}))
    }))?;
    Ok(())
}

impl super::SimulationSystems {
    pub(crate) fn step_animation_clocks<V: ComponentValidator + 'static>(&mut self, frame: &super::WorldStage<'_, V>, observed: &mut dyn FnMut(&'static str)) -> Result<(), ExecutionError> {
        let Some(driver) = &self.animation else {
            return Ok(());
        };
        let paused=frame.state.borrow().gameplay_paused();
        let tick=frame.state.borrow().gameplay_tick(frame.world.borrow().tick());
        let mut driver = driver.borrow_mut();
        if driver.pending.is_empty() && (paused || driver.events.is_none()) {
            return Ok(());
        }
        let mut world = frame.world.borrow_mut();
        world
            .begin_engine_system(Rc::clone(&driver.keys))
            .map_err(execution)?;
        if let Some(deformations) = driver.deformations.as_ref().filter(|_|!paused) {
            deformations.validate_tick(&world)?;
        }
        observed("animationAdmission");
        let (controller_writes, root_frames) = if let Some(controllers) = driver.controllers.as_ref().filter(|_|!paused) {
            let (writes, clocks, changed, roots) = controllers.prepare(&driver, &world,tick)?;
            driver.pending.extend(clocks);
            if driver.actions.is_none() {
                for id in changed {
                    *driver.discontinuities.entry(id).or_default() += 1;
                }
            }
            (writes, roots)
        } else {
            (vec![], BTreeMap::new())
        };
        observed("animationControllers");
        let action_writes = if let Some(actions) = driver.actions.as_ref().filter(|_|!paused) {
            let (writes, clocks, changed) = actions.prepare(&driver, &world,tick, &root_frames)?;
            driver.pending.extend(clocks);
            for id in changed {
                *driver.discontinuities.entry(id).or_default() += 1;
            }
            writes
        } else {
            vec![]
        };
        observed("animationActions");
        let mut writes: Vec<_> = driver
            .pending
            .iter()
            .map(|(id, value)| FieldWrite {
                key: driver.bindings[id].key.clone(),
                pointer: "".into(),
                value: value.clone(),
            })
            .collect();
        writes.extend(controller_writes);
        writes.extend(action_writes);
        observed("animationWritesPrepare");
        let events = if let Some(events) = driver.events.as_ref().filter(|_|!paused) {
            let prepared = events.prepare(&driver, &world,tick)?;
            for cursor in prepared.cursors {
                writes.push(FieldWrite {
                    key: events.bindings[&cursor.instance_id].clone(),
                    pointer: "".into(),
                    value: serde_json::to_value(cursor)
                        .map_err(|e| failure("SDK_ANIMATION_EVENT_INVALID", e))?,
                });
            }
            prepared.events
        } else {
            vec![]
        };
        observed("animationEventsPrepare");
        if let Some(roots) = driver.roots.as_ref().filter(|_|!paused) {
            let physics = self
                .physics
                .as_ref()
                .ok_or_else(|| failure("SDK_ANIMATION_ROOT_INVALID", "Root solver missing"))?;
            let mut physics = physics.borrow_mut();
            let (root_writes, intents) = roots.prepare(&physics, &root_frames, tick + 1)?;
            let super::physics::PhysicsSystem::Three(physics) = &mut *physics else {
                return Err(failure(
                    "SDK_ANIMATION_ROOT_INVALID",
                    "Root solver requires3D",
                ));
            };
            physics
                .queue_animation_root_batch(&intents, tick + 1)
                .map_err(execution)?;
            writes.extend(root_writes);
        }
        observed("animationRoots");
        world.write_batch(writes).map_err(execution)?;
        observed("animationWriteback");
        world.end_system().map_err(execution)?;
        observed("animationEndSystem");
        for event in events {
            frame.state
                .borrow_mut()
                .emit(
                    "engine:animation",
                    "core:animation-marker".into(),
                    serde_json::to_value(event)
                        .map_err(|e| failure("SDK_ANIMATION_EVENT_INVALID", e))?,
                )
                .map_err(execution)?;
        }
        Ok(())
    }
}
