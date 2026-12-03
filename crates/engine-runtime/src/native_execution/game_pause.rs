//! Explicit gameplay time and domain admission. State lives in the existing
//! Tick transaction; device state and host scheduling never become authority.
use super::{ExecutionError, NativeExecution, failure, state::NativeEvent};
use crate::native_components::{ComponentValidator, StorageError, semantic_id};
use serde::{Deserialize, Serialize};
use std::{collections::{BTreeMap, BTreeSet}, rc::Rc};
use serde_json::Value;
pub(super) mod binding;
#[cfg(test)] mod tests;

pub(crate) fn error(code: &'static str) -> StorageError {
    StorageError { code, operation:None, key:None, detail:code.into() }
}
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum Version { #[serde(rename="native-game-pause/1")] V1, #[serde(rename="native-game-pause/2")] V2 }
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all="lowercase")]
pub enum Domain { Control, Gameplay }
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Outputs {
    pub animations:BTreeMap<String,Domain>,
    pub audio:BTreeMap<String,Domain>,
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Source {
    pub version:Version,
    pub owner:String,
    pub systems:BTreeMap<String,Domain>,
    pub actions:BTreeMap<String,Domain>,
    pub events:BTreeMap<String,Domain>,
    #[serde(default,skip_serializing_if="Option::is_none",deserialize_with="present_outputs")]
    pub outputs:Option<Outputs>,
}
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Clock {
    pub version:Version,
    pub paused:bool,
    pub gameplay_tick:u64,
    pub route_revision:u64,
}
impl Default for Clock {
    fn default()->Self {Self{version:Version::V1,paused:false,gameplay_tick:0,route_revision:1}}
}
impl Clock {
    pub fn validate(&self,global_tick:u64)->Result<(),StorageError>{
        if self.gameplay_tick>global_tick || global_tick>9_007_199_254_740_991 || self.route_revision==0 || self.route_revision>9_007_199_254_740_991 {return Err(error("SDK_GAME_PAUSE_CHECKPOINT"));}Ok(())
    }
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Snapshot {pub source:Source,pub clock:Clock}
#[derive(Debug,Clone,PartialEq,Eq,Serialize,Deserialize)]
#[serde(deny_unknown_fields)]
pub struct InputReceipt {pub index:usize,pub action:String,pub accepted:bool,pub code:Option<String>,pub route_revision:u64}
#[derive(Debug,Clone)]
pub(crate) struct Runtime {
    pub source:Rc<Source>,
    pub clock:Clock,
    pub request:Option<bool>,
    // Transient neutralization fence, never included in checkpoints. Cheap
    // journal sharing; only an actual device transition changes the set.
    pub blocked:Rc<BTreeSet<String>>,
}
pub(crate) fn neutral(v:&Value)->bool {v==&Value::Bool(false)||v.as_f64()==Some(0.)}
fn present_outputs<'de,D:serde::Deserializer<'de>>(d:D)->Result<Option<Outputs>,D::Error>{Outputs::deserialize(d).map(Some)}
impl Source {
    pub fn control_animation(&self,id:&str)->bool {self.outputs.as_ref().and_then(|o|o.animations.get(id))==Some(&Domain::Control)}
    pub fn control_audio(&self,id:&str)->bool {self.outputs.as_ref().and_then(|o|o.audio.get(id))==Some(&Domain::Control)}
    pub fn validate(&self)->Result<(),StorageError>{
        if (self.version==Version::V2)!=self.outputs.is_some(){return Err(error("SDK_GAME_PAUSE_SOURCE"));}
        for map in [&self.systems,&self.actions,&self.events].into_iter().chain(self.outputs.iter().flat_map(|o|[&o.animations,&o.audio])) {
            if map.len()>256 || map.keys().any(|id|!semantic_id(id)||id.len()>256){return Err(error("SDK_GAME_PAUSE_SOURCE"));}
        }
        if self.systems.get(&self.owner)!=Some(&Domain::Control) || !self.systems.values().any(|d|*d==Domain::Gameplay) || self.events.keys().any(|id|id.starts_with("core:")||id.starts_with("engine:")){return Err(error("SDK_GAME_PAUSE_SOURCE"));}
        if serde_json::to_vec(self).map_err(|_|error("SDK_GAME_PAUSE_SOURCE"))?.len()>65_536{return Err(error("SDK_GAME_PAUSE_LIMIT"));}Ok(())
    }
    pub(crate) fn event_domain(&self,event:&NativeEvent)->Option<Domain>{
        if matches!(event.source_system.as_str(),"engine:physics"|"engine:animation"){Some(Domain::Gameplay)}else{self.events.get(&event.kind).copied()}
    }
    pub(crate) fn validate_program(&self,p:&crate::admission::NativeProgram)->Result<(),ExecutionError>{
        self.validate_program_components(p,&p.components)
    }
    pub(crate) fn validate_program_components(&self,p:&crate::admission::NativeProgram,components:&[(crate::native_components::ComponentKey,crate::native_components::ComponentData)])->Result<(),ExecutionError>{
        self.validate().map_err(|e|failure(e.code,e.detail))?;
        if self.systems.keys().map(String::as_str).collect::<BTreeSet<_>>()!=p.systems.iter().map(|s|s.id.as_str()).collect()
            || self.actions.keys().collect::<BTreeSet<_>>()!=p.input_actions.keys().collect()
            || p.input_actions.values().any(|v|!matches!(v,crate::native_input_schema::InputType::Boolean|crate::native_input_schema::InputType::Number)) {
            return Err(failure("SDK_GAME_PAUSE_SOURCE","Every system and scalar action requires an explicit domain"));
        }
        if p.activity.is_some()||p.persistence_regions.is_some()||p.physics_residency.is_some()
            || p.animation.as_ref().is_some_and(|a|!a.supports_game_pause() && (self.version==Version::V1 || a.output_bindings().iter().all(|(id,_)|self.control_animation(id))))
            || p.behaviors.as_ref().is_some_and(|b|b.systems().any(|id|self.systems.get(id)!=Some(&Domain::Gameplay)))
            || p.game_flow.as_ref().is_some_and(|f|self.systems.get(&f.system)!=Some(&Domain::Gameplay)) {
            return Err(failure("SDK_GAME_PAUSE_COMBINATION_UNSUPPORTED",if self.version==Version::V1{"Pause requires whole-World gameplay domains and basic animation clocks"}else{"Pause/2 requires whole-World gameplay ownership and gameplay actors for advanced animation"}));
        }
        let mut owned=BTreeMap::new();
        if let Some(outputs)=&self.outputs {
            let animations=p.animation.as_ref().map(|a|a.output_bindings()).unwrap_or_default();
            let audio=p.audio.as_ref().map(|a|a.output_bindings()).unwrap_or_default();
            for (domains,bindings) in [(&outputs.animations,animations),(&outputs.audio,audio)] {
                if domains.keys().cloned().collect::<BTreeSet<_>>()!=bindings.iter().map(|(id,_)|id.clone()).collect(){return Err(failure("SDK_GAME_PAUSE_SOURCE","Output domains differ from instances"));}
                for (id,key) in bindings {if owned.insert(key,domains[&id]).is_some(){return Err(failure("SDK_GAME_PAUSE_SOURCE","Duplicate output owner"));}}
            }
            let control_objects:BTreeSet<_>=p.systems.iter().filter(|s|self.systems[&s.id]==Domain::Control).flat_map(|s|s.writable.iter().map(|k|&k.object)).chain(owned.iter().filter(|(_,d)|**d==Domain::Control).map(|(k,_)|&k.object)).collect();
            if p.systems.iter().filter(|s|self.systems[&s.id]==Domain::Gameplay).any(|s|s.object_namespace.as_ref().is_some_and(|namespace|control_objects.iter().any(|id|id.starts_with(&format!("{namespace}:"))))){
                return Err(failure("SDK_GAME_PAUSE_PERMISSION","Gameplay structural namespaces cannot own control objects"));
            }
            for system in &p.systems {for key in &system.writable {if owned.get(key).is_some_and(|d|*d!=self.systems[&system.id]){return Err(failure("SDK_GAME_PAUSE_PERMISSION","Output writes cross domains"));}}}
        }
        let gameplay:BTreeSet<_>=p.systems.iter().filter(|s|self.systems[&s.id]==Domain::Gameplay).flat_map(|s|s.writable.iter()).collect();
        for s in p.systems.iter().filter(|s|self.systems[&s.id]==Domain::Control) {
            if s.object_namespace.is_some() || s.writable.iter().any(|k|gameplay.contains(k)) {return Err(failure("SDK_GAME_PAUSE_PERMISSION","Control may not own gameplay writes or structural namespaces"));}
            for key in &s.writable {
                let component=components.iter().find(|(k,_)|k==key).map(|(_,c)|c).ok_or_else(||failure("SDK_GAME_PAUSE_PERMISSION","Missing control component"))?;
                let kind=component.component_type.as_deref().unwrap_or("");
                if owned.get(key)==Some(&Domain::Control) && matches!(kind,"animation:clock"|"audio:voice"){continue;}
                if ["core:","physics:","navigation:","animation:","audio:","render:","terrain:"].iter().any(|prefix|kind.starts_with(prefix)) {
                    return Err(failure("SDK_GAME_PAUSE_PERMISSION","Control writes are limited to independent schema/UI state"));
                }
            }
        }
        Ok(())
    }
}
impl Snapshot {
    pub(crate) fn validate(&self,systems:&BTreeSet<&str>)->Result<(),StorageError>{
        self.source.validate()?;
        if self.source.version!=self.clock.version{return Err(error("SDK_GAME_PAUSE_CHECKPOINT"));}
        if self.source.systems.keys().map(String::as_str).collect::<BTreeSet<_>>()!=*systems{return Err(error("SDK_GAME_PAUSE_SOURCE"));}Ok(())
    }
}
impl Runtime {
    pub fn snapshot(&self)->Snapshot {Snapshot{source:self.source.as_ref().clone(),clock:self.clock}}
    pub(crate) fn from_snapshot(s:Snapshot)->Self {Self{source:Rc::new(s.source),clock:s.clock,request:None,blocked:Rc::default()}}
    pub(crate) fn allows(&self,system:&str)->bool {!self.clock.paused||self.source.systems.get(system)==Some(&Domain::Control)}
    pub(crate) fn control(&self,system:&str)->bool {self.source.systems.get(system)==Some(&Domain::Control)}
}
pub(crate) fn revision(source:Option<&Source>,prior:&str)->Result<String,ExecutionError>{
    let Some(source)=source else{return Ok(prior.into());};
    use sha2::{Digest,Sha256};
    serde_json::to_vec(&(prior,source)).map(|v|format!("{:x}",Sha256::digest(v))).map_err(|e|failure("SDK_REVISION_ERROR",e))
}
pub(crate) fn present<'de,D:serde::Deserializer<'de>>(d:D)->Result<Option<Source>,D::Error>{Source::deserialize(d).map(Some)}
impl<V:ComponentValidator+'static> NativeExecution<V> {
    pub fn game_clock(&self)->Option<Clock>{self.state.borrow().game_pause.as_ref().map(|p|p.clock)}
    pub(crate) fn install_game_pause(&mut self,source:Source)->Result<(),ExecutionError>{
        let tick=self.tick();let mut state=self.state.borrow_mut();
        if let Some(saved)=&state.game_pause {
            if saved.source.as_ref()!=&source{return Err(failure("SDK_GAME_PAUSE_SOURCE_CONFLICT","Saved pause source differs"));}
            saved.clock.validate(tick).map_err(|e|failure(e.code,e.detail))?;
            // Source-selected restore never reloads physical held input.
            state.inputs.clear();
        }else{
            if tick!=0{return Err(failure("SDK_GAME_PAUSE_SOURCE_CONFLICT","Missing pause checkpoint"));}
            let version=source.version;
            state.game_pause=Some(Runtime{source:Rc::new(source),clock:Clock{version,..Clock::default()},request:None,blocked:Rc::default()});
        }
        let pause=state.game_pause.as_ref().unwrap();
        if pause.clock.version!=pause.source.version{return Err(failure("SDK_GAME_PAUSE_CHECKPOINT","Pause version differs"));}
        let gameplay_tick=pause.clock.gameplay_tick;
        for (_,c) in self.world.borrow().committed_components().map_err(|e|failure(e.code,e.detail))? {
            if matches!(c.component_type,Some("animation:clock"|"audio:voice"))
                && c.value.get("anchorTick").and_then(Value::as_u64).is_none_or(|v|v>if (c.component_type==Some("animation:clock") && pause.source.control_animation(c.value["instanceId"].as_str().unwrap_or(""))) || (c.component_type==Some("audio:voice") && pause.source.control_audio(c.value["voiceId"].as_str().unwrap_or(""))){tick}else{gameplay_tick}) {
                return Err(failure("SDK_GAME_PAUSE_CHECKPOINT","Domain clock exceeds gameplay time"));
            }
        }
        Ok(())
    }
}
