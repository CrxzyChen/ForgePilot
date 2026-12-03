//! Bounded browser application assembly. The sole WorldRuntime and original
//! schedule/lifecycle retain authority. Browser I/O completes asynchronously.
use ai_game_runtime::{admission::NativeProgram, execution::WorldRuntime, persistence::{RestorePoint, EncodedSave}, native_execution::{PersistenceInput, PersistenceOutcome, PersistenceOperation}};
use ai_game_presentation::{read_model::ReadModel, browser::View};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::time::{Duration, Instant};
use crate::{execution_error::diagnostic, lifecycle::{Lifecycle, Event}, schedule::{Control, Schedule}};
pub const MAX_MESSAGE: usize = 8 * 1024 * 1024;
#[derive(Clone)]
enum Direct {}
impl Control for Direct {
    fn paused(&self)->bool { match *self {} } fn overloaded(&self)->bool { match *self {} }
    fn pause(&self) { match *self {} } fn resume(&self)->Result<(), &'static str> { match *self {} }
    fn step(&self)->Result<(), &'static str> { match *self {} }
}

#[cfg(test)]
#[path="browser_tests.rs"]
mod tests;
#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all="camelCase")]
pub struct Package {
    pub version: String, pub game: String, pub rendering: String,
    pub width: u32, pub height: u32, pub program: Value,
    pub input_bindings: std::collections::BTreeMap<String,String>,
}
#[derive(Serialize)]
#[serde(rename_all="camelCase")]
pub struct StorageRequest {
    pub token: u64, pub generation: u64, pub operation: String, pub game: String, pub slot: String,
    pub bytes: Option<Vec<u8>>,
    #[serde(skip)] sdk: Option<String>, #[serde(skip)] tick: u64,
}
pub struct Session {
    package: Package, runtime: Option<WorldRuntime>, model: ReadModel, view: View,
    schedule: Schedule<Direct>, lifecycle: Lifecycle, frontier: Instant,
    inputs: Vec<Value>, pending: Option<StorageRequest>, next_token: u64, generation: u64,
    failed: Option<String>, closed: bool, last_storage: Option<Value>,
}
impl Session {
    pub fn open(value: Value) -> Result<Self, String> {
        let package: Package = serde_json::from_value(value).map_err(|_| "WEB_PACKAGE_INVALID")?;
        if package.version != "web-player/1" || package.rendering != "canvas-rectangles/1"
            || !(1..=2048).contains(&package.width) || !(1..=2048).contains(&package.height)
            || !ai_game_core::semantic_id(&package.game) || package.game.len() > 200 {
            return Err("WEB_PACKAGE_UNSUPPORTED".into());
        }
        let program = Self::admit(&package.program)?;
        if package.input_bindings.len()>32 || package.input_bindings.iter().any(|(code,action)|
            code.is_empty() || code.len()>32 || !code.bytes().all(|c|c.is_ascii_alphanumeric()) ||
            !matches!(program.input_actions.get(action),Some(ai_game_runtime::native_input_schema::InputType::Boolean))) {
            return Err("WEB_INPUT_BINDING_INVALID".into());
        }
        let runtime = WorldRuntime::open(program, None, Duration::from_millis(100)).map_err(diagnostic)?;
        let (model,view) = Self::outputs(&runtime,package.width,package.height)?;
        let mut lifecycle = Lifecycle::default(); lifecycle.pause_in_background = true;
        Ok(Self { package, runtime:Some(runtime), model, view, schedule:Schedule::default(), lifecycle,
            frontier:Instant::now(), inputs:vec![], pending:None, next_token:1, generation:1, failed:None, closed:false, last_storage:None })
    }
    fn admit(raw: &Value) -> Result<NativeProgram, String> {
        let p: NativeProgram = serde_json::from_value(raw.clone()).map_err(|e| format!("WEB_PROGRAM_INVALID: {e}"))?;
        if p.objects.len()>128 || p.components.len()>1024 || p.modules.len()>16 || p.systems.len()>32 {
            return Err("WEB_PROGRAM_BUDGET".into());
        }
        // Capability absence is rejected before constructing a VM. This first
        // profile does not silently accept native 3D/audio/UI/resource contracts.
        if p.tick_watchdog.is_some() || p.game_pause.is_some() || p.game_flow.is_some() || p.audio.is_some() || p.animation.is_some() || p.scene_composition.is_some() || p.behaviors.is_some()
            || p.systems.iter().any(|s|s.object_namespace.is_some())
            || p.persistence_regions.is_some() || p.physics_residency.is_some()
            || p.navigation.is_some() || p.physics.is_some() || p.physics_prefabs.is_some()
            || raw["spatial"] != "shape2d-snapshot/2" {
            return Err("WEB_CAPABILITY_UNSUPPORTED".into());
        }
        for (_,c) in &p.components {
            let t=c.component_type.as_deref().ok_or("WEB_COMPONENT_INVALID")?;
            if ["render:","audio:","ui:","physics:","navigation:","animation:"].iter().any(|prefix|t.starts_with(prefix)) && !matches!(t,"render:shape2d"|"render:camera2d") {
                return Err(format!("WEB_COMPONENT_UNSUPPORTED: {t}"));
            }
            if t == "core:transform3d" {return Err("WEB_COMPONENT_UNSUPPORTED".into());}
        }
        for d in p.registry["components"].as_array().ok_or("WEB_REGISTRY_INVALID")? {
            if d["type"]=="render:shape2d" {ai_game_rendering::native_shapes_selected::validate_descriptor(d)?;}
        }
        Ok(p)
    }
    fn outputs(runtime: &WorldRuntime,width:u32,height:u32)->Result<(ReadModel,View),String> {
        let model=ReadModel::from_observation_profiled(runtime.observe_output_world(),Default::default(),false,|_|{})?;
        let mut view=View::default();view.refresh(&model,width,height)?;Ok((model,view))
    }
    fn ready(&self)->Result<(),String> {
        if self.closed {return Err("WEB_SESSION_CLOSED".into());}
        if let Some(e)=&self.failed {return Err(e.clone());} Ok(())
    }
    pub fn advance(&mut self)->Result<bool,String> {
        self.ready()?;
        if self.pending.is_some() || self.lifecycle.blocked() {return Ok(false);}
        let now=Instant::now();let interval=Duration::from_nanos(ai_game_core::TICK_PERIOD_NS as u64);
        if !self.schedule.due(now,self.frontier,interval) {return Ok(false);}
        self.schedule.submitted(now,&mut self.frontier,interval);
        let result=(|| {
            let receipt=self.runtime.as_mut().unwrap().advance(&self.inputs).map_err(diagnostic)?;
            let dirty=!receipt.world.components.is_empty()||!receipt.world.objects.is_empty()||receipt.world.object_metadata.as_ref().is_some_and(|v|!v.is_empty())||receipt.world.transforms2d.as_ref().is_some_and(|v|!v.is_empty());
            self.inputs.clear();self.model.apply(receipt)?;if dirty{self.view.refresh(&self.model,self.package.width,self.package.height)?;}
            Ok::<_,String>(dirty)
        })();
        self.schedule.completed(Instant::now());
        let changed=match result {Ok(v)=>v,Err(e)=>{self.failed=Some(e.clone());return Err(e)}};
        if let Some(request)=self.runtime.as_ref().unwrap().pending_persistence_requests().into_iter().find(|r|r.outcome.is_none()) {
            if request.operation==PersistenceOperation::Scene {
                let runtime=self.runtime.as_mut().unwrap();let origin=runtime.id().to_owned();
                runtime.accept_persistence_input(&origin,PersistenceInput{id:request.id,outcome:PersistenceOutcome::Failed{code:"WEB_CAPABILITY_UNSUPPORTED".into()}}).map_err(diagnostic)?;
            } else if let Err(code)=self.begin_storage(request.operation==PersistenceOperation::Save,&request.slot,Some(request.id.clone())) {
                let runtime=self.runtime.as_mut().unwrap();let origin=runtime.id().to_owned();
                runtime.accept_persistence_input(&origin,PersistenceInput{id:request.id,outcome:PersistenceOutcome::Failed{code}}).map_err(diagnostic)?;
            }
        }
        Ok(changed)
    }
    pub fn command(&mut self, v:Value)->Result<Value,String> {
        let op=v["op"].as_str().ok_or("WEB_REQUEST_INVALID")?;
        if op=="observe" {return Ok(self.observe());}
        if op=="close" {self.close();return Ok(self.observe());}
        self.ready()?;let now=Instant::now();
        match op {
            "input"=>{
                let actions=v["actions"].as_array().ok_or("WEB_INPUT_INVALID")?;
                if self.inputs.len()+actions.len()>256 {return Err("WEB_INPUT_CAPACITY".into());}
                for action in actions {
                    let name=action["action"].as_str().ok_or("NATIVE_PLAYER_INPUT_INVALID")?;
                    if self.package.program["input_actions"][name]!="boolean"{return Err("NATIVE_PLAYER_INPUT_UNDECLARED".into());}
                    if !action["value"].is_boolean()||action.as_object().is_none_or(|v|v.len()!=2){return Err("NATIVE_PLAYER_INPUT_INVALID".into());}
                }
                self.inputs.extend(actions.iter().cloned());
            },
            "pause"=>self.lifecycle.user_pause(&mut self.schedule,now),
            "resume"=>self.lifecycle.user_resume(&mut self.schedule,now,&mut self.frontier)?,
            "step"=>self.schedule.step(false)?,
            "visibility"=>{
                let visible=v["visible"].as_bool().ok_or("WEB_VISIBILITY_INVALID")?;
                self.lifecycle.apply(if visible {Event::Foreground}else{Event::Background},&mut self.schedule,now,&mut self.frontier)?;
            },
            "save"|"load"=>self.begin_storage(op=="save",v["slot"].as_str().ok_or("SAVE_SLOT_INVALID")?,None)?,
            "storage-complete"=>return self.complete_storage(&v),
            _=>return Err("WEB_OPERATION_UNSUPPORTED".into()),
        }
        Ok(self.observe())
    }
    fn begin_storage(&mut self,save:bool,slot:&str,sdk:Option<String>)->Result<(),String> {
        if self.pending.is_some(){return Err("NATIVE_SAVE_IO_BUSY".into());}
        if !ai_game_storage::container::valid_request_identity("web:request",slot){return Err("SAVE_SLOT_INVALID".into());}
        let runtime=self.runtime.as_ref().unwrap();let tick=runtime.tick();
        let bytes=if save {
            let completion=sdk.as_ref().map(|id|PersistenceInput{id:id.clone(),outcome:PersistenceOutcome::Saved{tick}});
            let saved=runtime.capture_save(completion).map_err(diagnostic)?.encode().map_err(|e|format!("WEB_SAVE_ENCODE: {e:?}"))?;
            let EncodedSave::Components{checkpoint_json,persistence}=saved else{return Err("WEB_SAVE_FORMAT_UNSUPPORTED".into());};
            let version=if persistence{2}else{1};
            let data=json!({"version":format!("native-player-save/{version}"),"sourceRevision":self.package.program["project_revision"],"sceneId":"web:scene","checkpointJson":checkpoint_json});
            let bytes=ai_game_storage::container::bytes::encode(&self.package.game,version,&data)?;
            if bytes.len()>1024*1024{return Err("WEB_SAVE_SIZE_LIMIT".into());}Some(bytes)
        }else{None};
        let token=self.next_token;self.next_token=self.next_token.checked_add(1).ok_or("WEB_SEQUENCE_LIMIT")?;
        self.pending=Some(StorageRequest{token,generation:self.generation,operation:if save{"write"}else{"read"}.into(),game:self.package.game.clone(),slot:slot.into(),bytes,sdk,tick});
        self.lifecycle.apply(Event::Suspend,&mut self.schedule,Instant::now(),&mut self.frontier)?;
        Ok(())
    }
    fn complete_storage(&mut self,v:&Value)->Result<Value,String> {
        let pending=self.pending.as_ref().ok_or("WEB_STORAGE_NOT_PENDING")?;
        if v["token"].as_u64()!=Some(pending.token)||v["generation"].as_u64()!=Some(self.generation){return Err("WEB_STORAGE_STALE".into());}
        let pending=self.pending.take().unwrap();
        let result=(|| {
            if let Some(e)=v["error"].as_str(){return Err(e.to_owned());}
            if pending.operation=="write" {
                if v["committed"]!=true{return Err("WEB_STORAGE_NOT_COMMITTED".into());}
                return Ok(PersistenceOutcome::Saved{tick:pending.tick});
            }
            if v["missing"]==true{return Ok(PersistenceOutcome::Missing);}
            let bytes:Vec<u8>=serde_json::from_value(v["bytes"].clone()).map_err(|_|"SAVE_CORRUPT")?;
            let (version,mut data)=ai_game_storage::container::bytes::decode(&self.package.game,&bytes)?;
            if !matches!(version,1|2)||data["sourceRevision"]!=self.package.program["project_revision"]||data["sceneId"]!="web:scene"{return Err("NATIVE_SAVE_SOURCE_CONFLICT".into());}
            let point=RestorePoint::decode_save_observed(version,&mut data,|_|{},|_|{}).map_err(|_|"NATIVE_SAVE_FORMAT")?;
            let candidate=WorldRuntime::open(Self::admit(&self.package.program)?,Some(point),Duration::from_millis(100)).map_err(diagnostic)?;
            let (model,view)=Self::outputs(&candidate,self.package.width,self.package.height)?;let tick=candidate.tick();
            self.runtime=Some(candidate);self.model=model;self.view.close();self.view=view;self.inputs.clear();self.generation+=1;
            Ok(PersistenceOutcome::Loaded{tick})
        })();
        if matches!(result,Ok(PersistenceOutcome::Loaded{..})){self.schedule.restored(Instant::now(),&mut self.frontier);}
        self.lifecycle.apply(Event::Resume,&mut self.schedule,Instant::now(),&mut self.frontier)?;
        let outcome=result.clone().unwrap_or_else(|code|PersistenceOutcome::Failed{code});
        if let Some(id)=pending.sdk {
            if !matches!(outcome,PersistenceOutcome::Loaded{..}) {
                let runtime=self.runtime.as_mut().unwrap();let origin=runtime.id().to_owned();
                runtime.accept_persistence_input(&origin,PersistenceInput{id,outcome:outcome.clone()}).map_err(diagnostic)?;
            }
        }
        self.last_storage=Some(json!({"token":pending.token,"generation":pending.generation,"operation":pending.operation,"slot":pending.slot,"outcome":outcome}));
        Ok(json!({"token":pending.token,"generation":pending.generation,"outcome":outcome,"state":self.observe()}))
    }
    pub fn pending(&self)->Option<&StorageRequest>{self.pending.as_ref()}
    pub fn frame(&self)->&[f64]{self.view.packet()}
    pub fn frame_generation(&self)->u64{self.view.generation()}
    pub fn observe(&self)->Value {
        json!({"version":"web-session/1","tick":self.runtime.as_ref().map(|s|s.tick()),"session":self.runtime.as_ref().map(|s|s.id()),"generation":self.generation,"paused":self.schedule.paused(),"overloaded":self.schedule.overloaded(),"blocked":self.lifecycle.blocked(),"closed":self.closed,"failed":self.failed,"pendingInputs":self.inputs.len(),"pendingStorage":self.pending.as_ref().map(|p|p.token),"storageReceipt":self.last_storage,"rectangles":self.view.packet().len().saturating_sub(4)/12,"width":self.package.width,"height":self.package.height})
    }
    pub fn close(&mut self){if self.closed{return;}self.runtime=None;self.view.close();self.model.components.clear();self.model.metadata.clear();self.model.transforms=None;self.model.transforms3d=None;self.pending=None;self.inputs=Vec::new();self.package.program=Value::Null;self.package.input_bindings.clear();self.closed=true;}
}
