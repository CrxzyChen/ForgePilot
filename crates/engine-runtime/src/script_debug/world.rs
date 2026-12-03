//! Explicit committed World operations. No cached World, source revision override or suspended stack.
use super::*;
use crate::{native_components::ComponentValidator,native_execution::{NativeExecution,NativeModule},native_session::NativeSession,persistence::{SaveCapture,EncodedSave}};
pub const VERSION:&str="native-save-evolution-world-debug/1";
pub const CAPTURE:&str="native-debug-world-capture/1";
#[derive(Serialize,Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub struct Capture {pub version:String,pub session:String,pub revision:String,pub stop:u64,pub tick:u64,pub progress:crate::native_execution::game_flow::State,pub encoded:EncodedSave}
impl ScriptDebugger {
 pub fn world_boundary(&self,stop:u64)->Result<(),ExecutionError>{
  let s=self.inner.0.lock().unwrap();
  if !s.world_mode{return Err(failure("SCRIPT_DEBUG_WORLD_SELECTION","Select World debugging at open."));}
  if self.cancel.is_cancelled()||s.snapshot["state"]=="failed"{return Err(failure("SCRIPT_DEBUG_TERMINAL","Restart failed session."));}
  if s.stop!=stop{return Err(failure("SCRIPT_DEBUG_STALE_STOP","Stop changed."));}
  if s.busy||s.paused||s.snapshot["state"]!="ready"{return Err(failure("SCRIPT_DEBUG_WORLD_BOUNDARY","Explicitly complete the paused Tick before saving World."));}Ok(())
 }
 pub fn commit_tick(&self,stop:u64)->Result<Value,ExecutionError>{
  let mut s=self.inner.0.lock().unwrap();
  if !s.world_mode{return Err(failure("SCRIPT_DEBUG_WORLD_SELECTION","Select World debugging at open."));}
  if self.cancel.is_cancelled()||s.snapshot["state"]=="failed"{return Err(failure("SCRIPT_DEBUG_TERMINAL","Restart failed session."));}
  if s.stop!=stop{return Err(failure("SCRIPT_DEBUG_STALE_STOP","Stop changed."));}
  if !s.paused||!s.busy{return Err(failure("SCRIPT_DEBUG_WORLD_BOUNDARY","A suspended Tick is required."));}
  s.finish_tick=true;s.step=false;s.paused=false;s.snapshot["state"]="running".into();self.inner.1.notify_all();Ok(s.snapshot.clone())
 }
}
impl<V:ComponentValidator+'static> NativeExecution<V> {
 /// Install trusted Compiler instrumentation only after ordinary source/restore admission.
 /// Keep the ordinary revision, permission bindings and restored lifecycle intact.
 pub fn install_world_debug_modules(&mut self,modules:Vec<NativeModule>)->Result<(),ExecutionError>{
  if self.failed||self.cancellation.is_cancelled()||self.control.script_debug.is_some(){return Err(failure("SCRIPT_DEBUG_LIFECYCLE","Fresh execution required."));}
  self.control.install_debug_modules(self.world.borrow().schema_revision(),modules,self.timeout)
 }
}
impl<V:ComponentValidator+'static> NativeSession<V> {
 pub fn install_world_debug(&mut self,emit:impl Fn(Value)+Send+Sync+'static)->Result<ScriptDebugger,ExecutionError>{self.install_script_debug_at_open(emit,true)}
 pub fn capture_debug_world(&self,stop:u64)->Result<Capture,ExecutionError>{
  let execution=self.execution.as_ref().ok_or_else(||failure("SDK_SESSION_CLOSED","Session closed."))?;
  let debug=execution.control.script_debug.as_ref().ok_or_else(||failure("SCRIPT_DEBUG_UNSELECTED","Select source debugging."))?;
  debug.world_boundary(stop)?;
  let saved=if execution.systems.physics.is_some(){SaveCapture::Physics(execution.capture_physics_checkpoint()?)}else{SaveCapture::Components(execution.try_checkpoint()?)};
  let progress=saved.game_progress().cloned().ok_or_else(||failure("SCRIPT_DEBUG_PROGRESS_UNAVAILABLE","Structured progress required."))?;
  let encoded=saved.encode().map_err(|e|failure("SCRIPT_DEBUG_WORLD_CAPTURE",format!("{e:?}")))?;
  Ok(Capture{version:CAPTURE.into(),session:self.id.clone(),revision:execution.revision().into(),stop,tick:execution.tick(),progress,encoded})
 }
}
