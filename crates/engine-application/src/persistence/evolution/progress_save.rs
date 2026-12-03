//! Explicit progress-only saves. Original /7 checkpoints keep their exact restoration semantics.
use super::{Snapshot,Identity,Upgrade};
use crate::{source,persistence::candidate::{Source,PreparedReplacement}};
use ai_game_runtime::script_debug::progress::Capture;
use serde::{Serialize,Deserialize};
use serde_json::{Value,json};
pub const VERSION:&str="native-save-evolution-debug-save/1";
pub const FILE_VERSION:&str="native-player-progress-save/1";
#[derive(Serialize,Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub struct Envelope {version:String,mode:String,captured_tick:u64,compatibility:Snapshot}
pub struct Prepared {envelope:Envelope}
impl Prepared {
 pub fn receipt(&self)->Value{json!({"version":VERSION,"identity":self.envelope.compatibility.identity,"capturedTick":self.envelope.captured_tick,"mode":"committed-progress-only","world":"target-scene-defaults"})}
 pub fn write<C:ai_game_storage::Context>(self,root:&ai_game_storage::Root<C>,game:&str,slot:&str)->Result<Value,String>{
  let mut result=self.receipt();
  let data=serde_json::to_value(self.envelope).map_err(|_|"SCRIPT_DEBUG_SAVE_FORMAT")?;
  let receipt=ai_game_storage::container::execute::<C>(Some(root),game,&[json!({"requestId":"debug-progress-save","operation":"write","slot":slot,"tick":result["capturedTick"],"dataVersion":8,"data":data})])?.remove(0);
  if receipt["status"]!="saved"{return Err(receipt["code"].as_str().unwrap_or("SCRIPT_DEBUG_SAVE_FAILED").into());}
  result["slot"]=slot.into();result["sha256"]=receipt["sha256"].clone();result["status"]="saved".into();Ok(result)
 }
}
fn selected_target(admitted:&source::AdmittedSource,key:Option<&str>)->Result<source::AdmittedSource,String>{
 if let Some(catalog)=admitted.catalog(){
  let entry=catalog.saved_source(key)?;
  source::admit_source_with_capabilities(&entry.native,&entry.scene,admitted.catalog().cloned(),admitted.index().cloned(),admitted.capability_profile().cloned())
 }else if key.is_none(){Ok(admitted.clone())}else{Err("NATIVE_SAVE_SCENE_UNAVAILABLE".into())}
}
pub fn prepare(native:&Value,scene:&Value,key:Option<String>,expected_program_revision:&str,capture:Capture)->Result<Prepared,String>{
 capture.validate().map_err(crate::execution_error::diagnostic)?;
 let admitted=source::admit_source(native,scene,None,None)?;
 let entry=admitted.save_evolution().ok_or("NATIVE_SAVE_EVOLUTION_REQUIRED")?;
 let target=selected_target(&admitted,key.as_deref())?;
 if target.value()["program"]["project_revision"]!=expected_program_revision{return Err("SCRIPT_DEBUG_SAVE_SOURCE_CONFLICT".into());}
 let selection=target.save_evolution().ok_or("NATIVE_SAVE_EVOLUTION_REQUIRED")?;
 if selection.policy.release!=entry.policy.release{return Err("NATIVE_SAVE_EVOLUTION_PROJECT_CONFLICT".into());}
 if let Some(index)=admitted.index(){index.lookup(key.as_deref(),target.scene_id().as_str().ok_or("NATIVE_SAVE_FORMAT")?)?;}
 let identity=selection.identity(target.revision(),target.scene_id().as_str().ok_or("NATIVE_SAVE_FORMAT")?,key);
 let compatibility=selection.capture(identity,&capture.progress)?;
 Ok(Prepared{envelope:Envelope{version:FILE_VERSION.into(),mode:"committed-progress-only".into(),captured_tick:capture.committed_tick,compatibility}})
}
impl Source {
 pub(in crate::persistence) fn load_progress_saved(&self,mut receipt:Value,external:Option<(&Value,&Value)>)->Result<PreparedReplacement,String>{
  let envelope:Envelope=serde_json::from_value(receipt["data"].take()).map_err(|_|"NATIVE_SAVE_FORMAT")?;
  if receipt["dataVersion"]!=8||envelope.version!=FILE_VERSION||envelope.mode!="committed-progress-only"||envelope.captured_tick>9_007_199_254_740_991{return Err("NATIVE_SAVE_FORMAT".into());}
  envelope.compatibility.validate()?;
  let admitted=match external {Some((native,scene))=>source::admit_source_with_capabilities(native,scene,self.admitted.catalog().cloned(),self.admitted.index().cloned(),self.admitted.capability_profile().cloned())?,None=>self.admitted.clone()};
  if admitted.revision()!=self.source_revision{return Err("NATIVE_SAVE_REVISION_CONFLICT".into());}
  let selection=admitted.save_evolution().ok_or("NATIVE_SAVE_EVOLUTION_REQUIRED")?;
  let same=selection.policy.release==envelope.compatibility.identity.release;
  let rule=if same{None}else{Some(selection.rule(&envelope.compatibility.identity)?)};
  let key=rule.map_or_else(||envelope.compatibility.identity.scene_key.clone(),|r|r.target_scene.clone());
  let target=selected_target(&admitted,key.as_deref())?;
  let target_selection=target.save_evolution().ok_or("NATIVE_SAVE_EVOLUTION_REQUIRED")?;
  if target_selection.policy.release!=selection.policy.release{return Err("NATIVE_SAVE_EVOLUTION_PROJECT_CONFLICT".into());}
  let identity:Identity=target_selection.identity(target.revision(),target.scene_id().as_str().ok_or("NATIVE_SAVE_FORMAT")?,key.clone());
  let upgrade=if let Some(rule)=rule{target_selection.upgrade(&envelope.compatibility,rule,identity)?}else{
   if identity!=envelope.compatibility.identity{return Err("NATIVE_SAVE_EVOLUTION_IDENTITY".into());}
   target_selection.capture(identity.clone(),&envelope.compatibility.progress)?;
   let transfer=target_selection.definition.progress_transfer(envelope.compatibility.progress.values).map_err(|e|e.code.to_owned())?;
   Upgrade{transfer,target:identity,from:envelope.compatibility.identity}
  };
  if let Some(index)=admitted.index(){index.lookup(key.as_deref(),target.scene_id().as_str().ok_or("NATIVE_SAVE_FORMAT")?)?;}
  let prepared=source::prepare_admitted(target)?;
  receipt.as_object_mut().ok_or("NATIVE_SAVE_FORMAT")?.remove("data");receipt.as_object_mut().unwrap().remove("dataVersion");
  Ok(PreparedReplacement::Candidate{prepared,checkpoint:None,history:None,key,receipt,scene_switch:false,game_flow:None,progress_upgrade:Some(upgrade)})
 }
}
