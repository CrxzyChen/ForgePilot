//! Thin two-phase Host process. No write occurs before the explicit commit frame.
use serde::Deserialize;
use serde_json::{Value,json};
use std::io::{BufRead,Write};
#[derive(Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct Request {version:String,native:Value,scene:Value,scene_key:Option<String>,program_revision:String,capture:ai_game_runtime::script_debug::progress::Capture,root:std::path::PathBuf,game:String,slot:String,write:String}
pub(super) fn read(reader:&mut impl BufRead,max:usize)->Result<Vec<u8>,String>{
 let mut bytes=Vec::new();std::io::Read::take(reader,(max+1)as u64).read_until(b'\n',&mut bytes).map_err(|e|e.to_string())?;
 if bytes.is_empty()||bytes.len()>max||bytes.last()!=Some(&b'\n'){return Err("SCRIPT_DEBUG_SAVE_FRAME".into());}Ok(bytes)
}
pub(super) fn reply(value:Value)->Result<(),String>{let mut output=std::io::stdout().lock();serde_json::to_writer(&mut output,&value).map_err(|e|e.to_string())?;output.write_all(b"\n").and_then(|()|output.flush()).map_err(|e|e.to_string())}
pub(super) fn run()->Result<(),String>{
 let mut input=std::io::stdin().lock();
 let result=(||{
  let r:Request=serde_json::from_slice(&read(&mut input,256*1024*1024)?).map_err(|_|"SCRIPT_DEBUG_SAVE_REQUEST")?;
  if r.version!=ai_game_application::persistence::evolution::progress_save::VERSION||r.write!="replace"{return Err("SCRIPT_DEBUG_SAVE_SELECTION".into());}
  let prepared=ai_game_application::persistence::evolution::progress_save::prepare(&r.native,&r.scene,r.scene_key,&r.program_revision,r.capture)?;
  reply(json!({"ok":true,"phase":"prepared","receipt":prepared.receipt()}))?;
  let commit:Value=serde_json::from_slice(&read(&mut input,64)?).map_err(|_|"SCRIPT_DEBUG_SAVE_COMMIT")?;
  if commit!=json!({"commit":true}){return Err("SCRIPT_DEBUG_SAVE_COMMIT".into());}
  prepared.write::<crate::persistence::Context>(&r.root,&r.game,&r.slot)
 })();
 reply(match result{Ok(receipt)=>json!({"ok":true,"phase":"complete","receipt":receipt}),Err(error)=>json!({"ok":false,"error":error})})
}
