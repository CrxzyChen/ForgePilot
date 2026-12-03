use ai_game_core::{ComponentData, ComponentKey};
use serde::Deserialize;
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet};
type Components = BTreeMap<String, BTreeMap<String, ComponentData>>;

/// Cold projection only: Rendering receives the advanced gameplay actor set,
/// while control clocks and their basic skins remain in the ordinary projection.
/// The original admitted source and live World are never modified.
pub fn controller_source<'a>(source:Option<&'a Value>, pause:Option<&Value>)->Result<Option<std::borrow::Cow<'a,Value>>,String>{
    let Some(source)=source else{return Ok(None)};
    let Some(pause)=pause.filter(|p|p["version"]=="native-game-pause/2") else{return Ok(Some(std::borrow::Cow::Borrowed(source)))};
    if source["version"]!="native-animation-clocks/7" {return Ok(Some(std::borrow::Cow::Borrowed(source)))}
    let pause:ai_game_runtime::native_execution::game_pause::Source=serde_json::from_value(pause.clone()).map_err(|e|e.to_string())?;
    pause.validate().map_err(|e|e.code.to_owned())?;
    let domains=&pause.outputs.as_ref().ok_or("SDK_GAME_PAUSE_SOURCE")?.animations;
    let bindings=source["bindings"].as_array().ok_or("NATIVE_CONTROLLER_PLAYER_INVALID")?;
    let ids=bindings.iter().map(|b|b["id"].as_str().ok_or("NATIVE_CONTROLLER_PLAYER_INVALID")).collect::<Result<BTreeSet<_>,_>>()?;
    if ids.len()!=bindings.len()||ids!=domains.keys().map(String::as_str).collect(){return Err("SDK_GAME_PAUSE_SOURCE".into())}
    if !bindings.iter().any(|b|pause.control_animation(b["id"].as_str().unwrap())){return Ok(Some(std::borrow::Cow::Borrowed(source)))}
    let gameplay:Vec<_>=bindings.iter().filter(|b|!pause.control_animation(b["id"].as_str().unwrap())).cloned().collect();
    if gameplay.is_empty(){return Err("SDK_GAME_PAUSE_COMBINATION_UNSUPPORTED".into())}
    let mut projected=source.clone();
    let skins=projected["skins"].as_array_mut().ok_or("NATIVE_CONTROLLER_PLAYER_INVALID")?;
    skins.retain(|skin|gameplay.iter().any(|b|skin["value"]["clockObject"]==b["key"]["object"]&&skin["value"]["clockComponent"]==b["key"]["component"]));
    projected["bindings"]=Value::Array(gameplay);
    Ok(Some(std::borrow::Cow::Owned(projected)))
}

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Binding {
    clock_object: String,
    clock_component: String,
    source_path: String,
    source_hash: String,
    skin_id: String,
}

#[cfg(test)]
mod game_pause_tests {
    use super::*;
    use ai_game_runtime::native_execution::game_pause::Clock;
    #[test]
    fn game_pause_animation_projection_maps_basic_full_clip_clock_without_world_writes() {
        let raw:Value=serde_json::from_str(include_str!("../../../../fixtures/engine/runtime/animation-clock-source.json")).unwrap();
        let mut components=Components::new();
        for row in raw["components"].as_array().unwrap() {components.entry(row[0]["object"].as_str().unwrap().into()).or_default().insert(row[0]["component"].as_str().unwrap().into(),serde_json::from_value(row[1].clone()).unwrap());}
        let clock=components.get_mut("actor:a").unwrap().get_mut("instance:clock").unwrap();clock.value["playing"]=json!(true);clock.value["positionTick"]=json!(0);clock.value["anchorTick"]=json!(0);clock.value["speedNumerator"]=json!(1);clock.value["speedDenominator"]=json!(1);
        components.entry("render:actor".into()).or_default().insert("instance:skin".into(),ai_game_core::ComponentData {enabled:true,component_type:Some("render:animation".into()),value:json!({"clockObject":"actor:a","clockComponent":"instance:clock","sourcePath":"character.json","sourceHash":"a".repeat(64),"skinId":"skin:test"})});
        let mut p=AnimationProjection::new(&components).unwrap();p.install_time_catalog(Some(&raw["animation"])).unwrap();let before=components.clone();
        for (tick,paused) in [(2,true),(12,true),(13,false)] {
            let c=Clock{paused,gameplay_tick:2,route_revision:if paused{2}else{3},..Default::default()};
            let captured=p.capture_at("render:actor",&components,Some((tick,c))).unwrap().unwrap();assert!(captured.retained_bytes().unwrap()>0);
            let value=captured.prepare();assert_eq!(value["state"]["anchorTick"],tick);assert_eq!(value["state"]["positionTick"],2.);assert_eq!(value["state"]["playing"],!paused);
            let state=serde_json::from_value(value["state"].clone()).unwrap();let (rate,clips)=p.catalog.get("animation:test").unwrap();let clip=clips.get("clip:move").unwrap();
            assert_eq!(ai_game_animation::animation_instance::instance_position("animation:test",*rate,&state,clip,tick+10).unwrap(),if paused{2.}else{12.});
        }
        assert_eq!(components,before);
    }
}
pub struct CapturedBinding {
    binding: Binding,
    clock: Value,
    selected: bool,
    mapped: Option<Value>,
}
impl CapturedBinding {
    pub fn retained_bytes(&self) -> Result<usize, String> {
        let b = &self.binding;
        Ok(std::mem::size_of::<Self>()
            + self.mapped.as_ref().map(|v|crate::budget::value_bytes(v, crate::budget::OUTPUT_BYTES)).transpose()?.unwrap_or(0)
            + b.clock_object.capacity()
            + b.clock_component.capacity()
            + b.source_path.capacity()
            + b.source_hash.capacity()
            + b.skin_id.capacity()
            + crate::budget::value_bytes(
                &self.clock,
                crate::budget::OUTPUT_BYTES,
            )?)
    }
    pub fn prepare(self) -> Value {
        self.mapped.unwrap_or_else(|| binding_value(&self.binding, &self.clock, self.selected))
    }
}
fn binding_value(b: &Binding, c: &Value, selected: bool) -> Value {
    json!({"schemaVersion":if selected {"1.9.0"} else {"1.8.0"},"descriptorPath":null,"sourcePath":b.source_path,"sourceHash":b.source_hash,"skinId":b.skin_id,"state":{
        "schemaVersion":c["schemaVersion"],"instanceId":c["instanceId"],"animationId":c["animationId"],"clipId":c["clipId"],
        "simulationTicksPerSecond":c["simulationTicksPerSecond"],"anchorTick":c["anchorTick"],"positionTick":c["positionTick"],
        "speed":{"numerator":c["speedNumerator"],"denominator":c["speedDenominator"]},"playing":c["playing"],"loop":c["loop"]
    }})
}
#[derive(Default)]
pub struct AnimationProjection {
    control:BTreeSet<String>,
    catalog: BTreeMap<String, (u64, BTreeMap<String, ai_game_animation::animation_instance::Clip>)>,
    selected_residency: bool,
    bindings: BTreeMap<String, Binding>,
    clocks: BTreeMap<ComponentKey, BTreeSet<String>>,
    clock_objects: BTreeMap<String, BTreeSet<String>>,
}
impl AnimationProjection {
    pub fn install_time_catalog(&mut self, source: Option<&Value>) -> Result<(), String> {
        let Some(source) = source else { return Ok(()) };
        for item in source["catalog"].as_array().ok_or("NATIVE_GAME_PAUSE_ANIMATION_SOURCE")? {
            let id = item["id"].as_str().ok_or("NATIVE_GAME_PAUSE_ANIMATION_SOURCE")?;
            let rate = item["ticks_per_second"].as_u64().ok_or("NATIVE_GAME_PAUSE_ANIMATION_SOURCE")?;
            let mut clips = BTreeMap::new();
            for c in item["clips"].as_array().ok_or("NATIVE_GAME_PAUSE_ANIMATION_SOURCE")? {
                let clip = ai_game_animation::animation_instance::Clip {
                    id: c["id"].as_str().ok_or("NATIVE_GAME_PAUSE_ANIMATION_SOURCE")?.into(),
                    duration_ticks: c["duration_ticks"].as_f64().ok_or("NATIVE_GAME_PAUSE_ANIMATION_SOURCE")?,
                    tracks: vec![],
                };
                clips.insert(clip.id.clone(), clip);
            }
            self.catalog.insert(id.into(), (rate, clips));
        }
        Ok(())
    }
    pub fn select_domains(&mut self, source:Option<&Value>)->Result<(),String>{
        if let Some(value)=source {
            let source:ai_game_runtime::native_execution::game_pause::Source=serde_json::from_value(value.clone()).map_err(|e|e.to_string())?;
            self.control=source.outputs.into_iter().flat_map(|o|o.animations).filter_map(|(id,d)|(d==ai_game_runtime::native_execution::game_pause::Domain::Control).then_some(id)).collect();
        }Ok(())
    }
    pub fn objects(&self) -> impl Iterator<Item=&String> { self.bindings.keys() }
    pub fn capture_at(&self, id: &str, components: &Components,
        time: Option<(u64, ai_game_runtime::native_execution::game_pause::Clock)>) -> Result<Option<CapturedBinding>, String> {
        let mut captured = self.capture(id, components)?;
        if let (Some(c), Some((tick, clock))) = (&mut captured, time) {
            if self.control.contains(c.clock["instanceId"].as_str().unwrap_or("")){return Ok(captured);}
            let mut value = binding_value(&c.binding, &c.clock, c.selected);
            let instance: ai_game_animation::animation_instance::Instance = serde_json::from_value(value["state"].clone()).map_err(|e| e.to_string())?;
            let (rate, clips) = self.catalog.get(c.clock["animationId"].as_str().unwrap_or("")).ok_or("NATIVE_GAME_PAUSE_ANIMATION_SOURCE")?;
            let clip = clips.get(&instance.clip_id).ok_or("NATIVE_GAME_PAUSE_ANIMATION_SOURCE")?;
            value["state"] = serde_json::to_value(instance.reanchor(c.clock["animationId"].as_str().unwrap_or(""), *rate, clip, clock.gameplay_tick, tick, clock.paused)?).map_err(|e|e.to_string())?;
            c.mapped = Some(value);
        }
        Ok(captured)
    }
    pub fn new(components: &Components) -> Result<Self, String> {
        Self::new_with_selected(components, false)
    }
    pub fn new_with_selected(
        components: &Components,
        selected_residency: bool,
    ) -> Result<Self, String> {
        let mut result = Self {
            selected_residency,
            ..Self::default()
        };
        for (object, values) in components {
            for c in values
                .values()
                .filter(|c| c.component_type.as_deref() == Some("render:animation"))
            {
                if !c.enabled
                    || result.bindings.contains_key(object)
                    || result.bindings.len() >= 4096
                {
                    return Err("NATIVE_ANIMATION_PROJECTION_INVALID".into());
                }
                let binding: Binding = serde_json::from_value(c.value.clone())
                    .map_err(|e| format!("NATIVE_ANIMATION_PROJECTION_INVALID: {e}"))?;
                let key = ComponentKey {
                    object: binding.clock_object.clone(),
                    component: binding.clock_component.clone(),
                };
                result.clocks.entry(key).or_default().insert(object.clone());
                result
                    .clock_objects
                    .entry(binding.clock_object.clone())
                    .or_default()
                    .insert(object.clone());
                result.bindings.insert(object.clone(), binding);
                result.binding(object, components)?;
            }
        }
        Ok(result)
    }
    pub fn affected(&self, key: &ComponentKey) -> impl Iterator<Item = &String> {
        self.clocks.get(key).into_iter().flatten()
    }
    pub fn affected_object(&self, id: &str) -> impl Iterator<Item = &String> {
        self.clock_objects.get(id).into_iter().flatten()
    }
    pub fn binding(&self, id: &str, components: &Components) -> Result<Option<Value>, String> {
        self.binding_input(id, components)
            .map(|v| v.map(|(b, c)| binding_value(b, c, self.selected_residency)))
    }
    pub fn capture(
        &self,
        id: &str,
        components: &Components,
    ) -> Result<Option<CapturedBinding>, String> {
        self.binding_input(id, components).map(|v| {
            v.map(|(b, c)| CapturedBinding {
                binding: b.clone(),
                clock: c.clone(),
                selected: self.selected_residency,
                mapped: None,
            })
        })
    }
    fn binding_input<'a>(
        &'a self,
        id: &str,
        components: &'a Components,
    ) -> Result<Option<(&'a Binding, &'a Value)>, String> {
        let Some(b) = self.bindings.get(id) else {
            return Ok(None);
        };
        let clock = components
            .get(&b.clock_object)
            .and_then(|c| c.get(&b.clock_component))
            .filter(|c| c.enabled && c.component_type.as_deref() == Some("animation:clock"))
            .ok_or("NATIVE_ANIMATION_PROJECTION_INVALID: clock unavailable")?;
        Ok(Some((b, &clock.value)))
    }
}

#[cfg(test)]
mod composition_tests;
