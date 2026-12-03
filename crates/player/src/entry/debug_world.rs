//! Trusted Host process adapter; Application owns World admission and Storage publication.
use serde::Deserialize;
use serde_json::{Value,json};
use std::io::Read;
use ai_game_application::persistence::evolution::debug_world as app;
#[derive(Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct Save {version:String,native:Value,scene:Value,scene_key:Option<String>,program_revision:String,capture:ai_game_runtime::script_debug::world::Capture,root:std::path::PathBuf,game:String,slot:String,write:String}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Load {version:String,native:Value,scene:Value,root:std::path::PathBuf,game:String,slot:String}
pub(super) fn save()->Result<(),String>{
 let mut input=std::io::stdin().lock();
 let result=(||{
  let r:Save=serde_json::from_slice(&super::debug_progress_save::read(&mut input,256*1024*1024)?).map_err(|_|"SCRIPT_DEBUG_SAVE_REQUEST")?;
  if r.version!=app::SAVE||r.write!="replace"{return Err("SCRIPT_DEBUG_SAVE_SELECTION".into());}
  let prepared=app::prepare_save(&r.native,&r.scene,r.scene_key,&r.program_revision,r.capture)?;
  super::debug_progress_save::reply(json!({"ok":true,"phase":"prepared","receipt":prepared.receipt()}))?;
  let commit:Value=serde_json::from_slice(&super::debug_progress_save::read(&mut input,64)?).map_err(|_|"SCRIPT_DEBUG_SAVE_COMMIT")?;
  if commit!=json!({"commit":true}){return Err("SCRIPT_DEBUG_SAVE_COMMIT".into());}
  prepared.write::<crate::persistence::Context>(&r.root,&r.game,&r.slot)
 })();
 super::debug_progress_save::reply(match result {Ok(receipt)=>json!({"ok":true,"phase":"complete","receipt":receipt}),Err(error)=>json!({"ok":false,"error":error})})
}
pub(super) fn load()->Result<(),String>{
 let mut bytes=Vec::new();std::io::stdin().lock().take(256*1024*1024+1).read_to_end(&mut bytes).map_err(|e|e.to_string())?;
 let result=(||{
  if bytes.len()>256*1024*1024{return Err("SCRIPT_DEBUG_LOAD_CAPACITY".into());}
  let r:Load=serde_json::from_slice(&bytes).map_err(|_|"SCRIPT_DEBUG_LOAD_REQUEST")?;
  if r.version!=app::LOAD{return Err("SCRIPT_DEBUG_WORLD_SELECTION".into());}
  app::prepare_load::<crate::persistence::Context>(&r.native,&r.scene,&r.root,&r.game,&r.slot)
 })();
 super::debug_progress_save::reply(match result {Ok(candidate)=>json!({"ok":true,"candidate":candidate}),Err(error)=>json!({"ok":false,"error":error})})
}
