//! Detached committed progress for a selected debugger; never the paused Tick's journal.
use super::*;
use crate::native_execution::game_flow::{State as Progress,Version};
pub const CAPTURE_VERSION:&str="native-debug-committed-progress/1";
#[derive(Clone,Debug,Serialize,Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub struct Capture {
 pub version:String,pub session:String,pub revision:String,pub stop:u64,
 pub committed_tick:u64,pub progress:Progress,
}
impl Capture {
 pub fn validate(&self)->Result<(),ExecutionError>{
  if self.version!=CAPTURE_VERSION||!self.session.starts_with("session:")||self.revision.len()!=64
   ||!self.revision.bytes().all(|b|b.is_ascii_digit()||(b'a'..=b'f').contains(&b))
   ||self.stop>9_007_199_254_740_991||self.committed_tick>9_007_199_254_740_991
   ||self.progress.definition.version!=Version::V2 {
   return Err(failure("SCRIPT_DEBUG_PROGRESS_CAPTURE","Invalid committed progress identity."));
  }
  self.progress.definition.validate().map_err(|e|failure(e.code,e.detail))?;
  self.progress.definition.validate_values(&self.progress.values).map_err(|e|failure(e.code,e.detail))?;
  if serde_json::to_vec(self).map_or(true,|v|v.len()>250*1024){return Err(failure("SCRIPT_DEBUG_PROGRESS_CAPACITY","Capture exceeds bounded progress transport."));}
  Ok(())
 }
}
impl ScriptDebugger {
 pub(crate) fn publish_progress(&self,tick:u64,progress:Option<&Progress>){
  let mut s=self.inner.0.lock().unwrap();
  match progress.filter(|p|p.definition.version==Version::V2){
   Some(p)=>match &mut s.committed_progress {
    Some((committed,previous))=>{*committed=tick;if previous!=p{*previous=p.clone();}},
    None=>s.committed_progress=Some((tick,p.clone())),
   },
   None=>s.committed_progress=None,
  }
 }
 pub fn capture_progress(&self,stop:u64)->Result<Value,ExecutionError>{
  let s=self.inner.0.lock().unwrap();
  if self.cancel.is_cancelled()||s.snapshot["state"]=="failed"{return Err(failure("SCRIPT_DEBUG_TERMINAL","Restart the source session."));}
  if stop!=s.stop||(!s.paused&&s.busy)||(!s.paused&&s.snapshot["state"]!="ready"){
   return Err(failure("SCRIPT_DEBUG_STALE_STOP","Capture requires the current paused or ready stop."));
  }
  let (tick,progress)=s.committed_progress.as_ref().ok_or_else(||failure("SCRIPT_DEBUG_PROGRESS_UNAVAILABLE","Structured committed progress is unavailable."))?;
  let capture=Capture{version:CAPTURE_VERSION.into(),session:s.session.clone(),revision:s.revision.clone(),stop:s.stop,committed_tick:*tick,progress:progress.clone()};
  capture.validate()?;
  serde_json::to_value(capture).map_err(|e|failure("SCRIPT_DEBUG_PROGRESS_CAPTURE",e))
 }
}
