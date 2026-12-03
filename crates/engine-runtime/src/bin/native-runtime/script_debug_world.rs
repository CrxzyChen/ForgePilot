//! Fresh ordinary execution/restore followed by trusted source instrumentation.
use super::*;
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct WorldOpen {
 pub version:String,pub expected_project_revision:String,pub program:NativeProgram,
 pub modules:Vec<ai_game_runtime::native_execution::NativeModule>,
 pub saved:Option<WorldSaved>,
 pub transfer:Option<ai_game_runtime::native_execution::game_flow::Transfer>,
 #[serde(default)]pub component_observation:ai_game_world::native_components::ComponentDeltaSelection,
 #[serde(default)]pub observe_timing:bool,#[serde(default)]pub observe_system_cost:bool,
 #[serde(default)]pub observe_sdk_access:bool,#[serde(default)]pub observe_sdk_spatial:bool,
}
#[derive(Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub(super) struct WorldSaved {pub runtime_version:u64,pub runtime_save:Value}
pub(super) fn open(c:&mut Connection,r:WorldOpen)->Result<Value,ExecutionError>{
 if r.version!=ai_game_runtime::script_debug::world::VERSION||r.expected_project_revision!=r.program.project_revision||r.saved.is_some()&&r.transfer.is_some(){return Err(error("SCRIPT_DEBUG_WORLD_IDENTITY","Explicit unchanged World source required."));}
 if c.session.is_some(){return Err(error("SDK_SESSION_EXISTS","Fresh candidate required."));}
 let inputs=r.program.input_actions.clone();
 let mut execution=if let Some(mut saved)=r.saved {
  if !(1..=5).contains(&saved.runtime_version)||saved.runtime_save["version"]!=format!("native-player-save/{}",saved.runtime_version){return Err(error("SCRIPT_DEBUG_WORLD_FORMAT","Original Runtime save required."));}
  let point=ai_game_runtime::persistence::RestorePoint::decode_save_observed(saved.runtime_version,&mut saved.runtime_save,|_|{},|_|{}).map_err(|e|error("SCRIPT_DEBUG_WORLD_CHECKPOINT",format!("{e:?}")))?;
  match point {ai_game_runtime::persistence::RestorePoint::Components(p)=>r.program.restore(p,Duration::from_secs(1))?,ai_game_runtime::persistence::RestorePoint::Physics(p)=>r.program.restore_untrusted_physics(p,Duration::from_secs(1))?}
 }else{r.program.open(Duration::from_secs(1))?};
 if let Some(transfer)=r.transfer {execution.install_game_flow_transfer(&transfer)?;}
 execution.install_world_debug_modules(r.modules)?;
 let checkpoint=serde_json::to_value(execution.checkpoint()).map_err(|e|error("SDK_RESPONSE_INVALID",e))?;
 let mut result=c.install(execution.with_component_delta_selection(r.component_observation),inputs,r.observe_timing,r.observe_system_cost,r.observe_sdk_access,r.observe_sdk_spatial)?;
 result["checkpoint"]=checkpoint;Ok(result)
}
