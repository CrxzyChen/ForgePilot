//! Explicit World persistence. The ordinary source, migration and Runtime checkpoint remain authorities.
use super::{Envelope as Evolved,Identity};
use crate::{source,persistence::candidate::{Source,PreparedReplacement,Measurements}};
use ai_game_runtime::{script_debug::world::Capture,persistence::RestorePoint};
use serde::{Serialize,Deserialize};
use serde_json::{Value,json};
pub const SAVE:&str="native-save-evolution-debug-world-save/1";
pub const LOAD:&str="native-save-evolution-debug-world-load/1";
const FILE:&str="native-player-world-save/1";
#[derive(Serialize,Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct WorldEnvelope {version:String,mode:String,world:Evolved}
pub(in crate::persistence) fn unwrap(mut receipt:Value)->Result<Value,String>{
 let saved:WorldEnvelope=serde_json::from_value(receipt["data"].take()).map_err(|_|"NATIVE_SAVE_FORMAT")?;
 if receipt["dataVersion"]!=9||saved.version!=FILE||saved.mode!="committed-world"||(1..=5).contains(&saved.world.runtime_version)==false{return Err("NATIVE_SAVE_FORMAT".into());}
 receipt["dataVersion"]=7.into();receipt["data"]=serde_json::to_value(saved.world).map_err(|_|"NATIVE_SAVE_FORMAT")?;Ok(receipt)
}
fn admitted(native:&Value,scene:&Value)->Result<Source,String>{
 let a=source::admit_source(native,scene,None,None)?;a.save_evolution().ok_or("NATIVE_SAVE_EVOLUTION_REQUIRED")?;
 Ok(Source{source_revision:a.revision().into(),admitted:a,source_scene_key:None,tick:0})
}
fn target(a:&source::AdmittedSource,key:Option<&str>)->Result<source::AdmittedSource,String>{
 if let Some(c)=a.catalog(){let e=c.saved_source(key)?;source::admit_source_with_capabilities(&e.native,&e.scene,a.catalog().cloned(),a.index().cloned(),a.capability_profile().cloned())}else if key.is_none(){Ok(a.clone())}else{Err("NATIVE_SAVE_SCENE_UNAVAILABLE".into())}
}
fn validate_world(replacement:PreparedReplacement)->Result<(Identity,u64),String>{
 let PreparedReplacement::Candidate{prepared,checkpoint:Some(point),key,progress_upgrade:None,..}=replacement else{return Err("SCRIPT_DEBUG_WORLD_CANDIDATE".into());};
 let tick=point.tick();
 let identity=prepared.admitted.save_evolution().ok_or("NATIVE_SAVE_EVOLUTION_REQUIRED")?.identity(prepared.admitted.revision(),&prepared.scene_id,key);
 let program=prepared.program.ok_or("SCRIPT_DEBUG_WORLD_CANDIDATE")?;
 // Runtime owns the temporary validation execution; it never replaces a live session.
 let checked=match point {RestorePoint::Components(p)=>program.restore(p,std::time::Duration::from_secs(1)),RestorePoint::Physics(p)=>program.restore_untrusted_physics(p,std::time::Duration::from_secs(1))}.map_err(crate::execution_error::diagnostic)?;
 if checked.tick()!=tick{return Err("SCRIPT_DEBUG_WORLD_TICK".into());}drop(checked);Ok((identity,tick))
}
pub struct Prepared {data:Value,identity:Identity,tick:u64}
impl Prepared {
 pub fn receipt(&self)->Value{json!({"version":SAVE,"identity":self.identity,"capturedTick":self.tick,"mode":"committed-world","stack":"not-saved","presentation":"rebuilt"})}
 pub fn write<C:ai_game_storage::Context>(self,root:&ai_game_storage::Root<C>,game:&str,slot:&str)->Result<Value,String>{
  let mut result=self.receipt();
  let receipt=ai_game_storage::container::execute::<C>(Some(root),game,&[json!({"requestId":"debug-world-save","operation":"write","slot":slot,"tick":self.tick,"dataVersion":9,"data":self.data})])?.remove(0);
  if receipt["status"]!="saved"{return Err(receipt["code"].as_str().unwrap_or("SCRIPT_DEBUG_SAVE_FAILED").into());}
  result["slot"]=slot.into();result["status"]="saved".into();result["sha256"]=receipt["sha256"].clone();Ok(result)
 }
}
pub fn prepare_save(native:&Value,scene:&Value,key:Option<String>,program_revision:&str,capture:Capture)->Result<Prepared,String>{
 if capture.version!=ai_game_runtime::script_debug::world::CAPTURE||!capture.session.starts_with("session:")||capture.stop>9_007_199_254_740_991||capture.tick>9_007_199_254_740_991{return Err("SCRIPT_DEBUG_WORLD_CAPTURE".into());}
 let source=admitted(native,scene)?;let selected=target(&source.admitted,key.as_deref())?;
 if selected.value()["program"]["project_revision"]!=program_revision{return Err("SCRIPT_DEBUG_SAVE_SOURCE_CONFLICT".into());}
 let selection=selected.save_evolution().ok_or("NATIVE_SAVE_EVOLUTION_REQUIRED")?;
 let identity=selection.identity(selected.revision(),selected.scene_id().as_str().ok_or("NATIVE_SAVE_FORMAT")?,key.clone());
 let compatibility=selection.capture(identity.clone(),&capture.progress)?;
 let (version,runtime)=crate::persistence::capture::runtime_data(capture.encoded,selected.revision().into(),identity.scene_id.clone(),key,source.admitted.catalog().is_some())?;
 let evolved=Evolved{version:"native-player-save/7".into(),runtime_version:version,runtime_save:runtime,compatibility};
 let raw=serde_json::to_value(&evolved).map_err(|_|"NATIVE_SAVE_FORMAT")?;
 // Decode once for the independent capture identity, then retain the ordinary complete validation.
 let inner=raw["runtimeSave"].clone();let mut inner=inner;
 let point=RestorePoint::decode_save_observed(version,&mut inner,|_|{},|_|{}).map_err(crate::persistence::diagnostic)?;
 if point.tick()!=capture.tick||capture.revision!=point.execution_revision(){return Err("SCRIPT_DEBUG_WORLD_CAPTURE".into());}drop(point);
 let (validated,tick)=validate_world(source.load_evolved(json!({"status":"loaded","dataVersion":7,"data":raw}),None,&mut Measurements::default())?)?;
 if validated!=identity||tick!=capture.tick{return Err("SCRIPT_DEBUG_WORLD_CAPTURE".into());}
 Ok(Prepared{data:serde_json::to_value(WorldEnvelope{version:FILE.into(),mode:"committed-world".into(),world:evolved}).map_err(|_|"NATIVE_SAVE_FORMAT")?,identity,tick})
}
#[derive(Serialize)]
#[serde(rename_all="camelCase")]
pub struct Candidate {version:&'static str,slot:String,identity:Identity,program_revision:String,tick:u64,runtime_version:u64,runtime_save:Value,stack:&'static str,presentation:&'static str}
pub fn prepare_load<C:ai_game_storage::Context>(native:&Value,scene:&Value,root:&ai_game_storage::Root<C>,game:&str,slot:&str)->Result<Candidate,String>{
 let source=admitted(native,scene)?;
 let mut receipt=ai_game_storage::container::execute::<C>(Some(root),game,&[json!({"requestId":"debug-world-load","operation":"read","slot":slot,"tick":0})])?.remove(0);
 if receipt["status"]!="loaded"{return Err(receipt["code"].as_str().unwrap_or("SCRIPT_DEBUG_SAVE_UNAVAILABLE").into());}
 if receipt["dataVersion"]==9{receipt=unwrap(receipt)?;}
 if receipt["dataVersion"]!=7{return Err("SCRIPT_DEBUG_WORLD_FORMAT".into());}
 let mut envelope:Evolved=serde_json::from_value(receipt["data"].clone()).map_err(|_|"NATIVE_SAVE_FORMAT")?;
 if envelope.compatibility.identity.release!=source.admitted.save_evolution().unwrap().policy.release{return Err("SCRIPT_DEBUG_WORLD_RELEASE_CONFLICT".into());}
 let (identity,tick)=validate_world(source.load_evolved(receipt,None,&mut Measurements::default())?)?;
 let selected=target(&source.admitted,identity.scene_key.as_deref())?;
 let program_revision=selected.value()["program"]["project_revision"].as_str().ok_or("NATIVE_SAVE_FORMAT")?.to_owned();
 if envelope.runtime_version==6 {envelope.runtime_save=envelope.runtime_save["runtimeSave"].take();envelope.runtime_version=envelope.runtime_save["version"].as_str().and_then(|v|v.strip_prefix("native-player-save/")).and_then(|v|v.parse().ok()).ok_or("NATIVE_SAVE_FORMAT")?;}
 Ok(Candidate{version:LOAD,slot:slot.into(),identity,program_revision,tick,runtime_version:envelope.runtime_version,runtime_save:envelope.runtime_save,stack:"new-session",presentation:"rebuilt"})
}
