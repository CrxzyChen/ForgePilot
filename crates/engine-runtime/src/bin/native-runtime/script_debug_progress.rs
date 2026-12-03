//! Candidate-only install. Migration and file access remain in Application.
use super::*;
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct ProgressOpen {
    version:String,
    expected_project_revision:String,
    program:NativeProgram,
    transfer:ai_game_runtime::native_execution::game_flow::Transfer,
    #[serde(default)]
    component_observation:ai_game_world::native_components::ComponentDeltaSelection,
    #[serde(default)] observe_timing:bool,
    #[serde(default)] observe_system_cost:bool,
    #[serde(default)] observe_sdk_access:bool,
    #[serde(default)] observe_sdk_spatial:bool,
}
pub(super) fn open(connection:&mut Connection, request:ProgressOpen)->Result<Value,ExecutionError>{
    if !matches!(request.version.as_str(),"native-save-evolution-debug-load/1"|"native-save-evolution-debug-load/2"|"native-save-evolution-debug-load/3")||request.expected_project_revision!=request.program.project_revision
        ||request.transfer.version!=ai_game_runtime::native_execution::game_flow::TransferVersion::V2
        ||request.transfer.mode!=ai_game_runtime::native_execution::game_flow::Mode::Continue {
        return Err(error("SCRIPT_DEBUG_PROGRESS_IDENTITY","Explicit candidate and unchanged target program required."));
    }
    if connection.session.is_some(){return Err(error("SDK_SESSION_EXISTS","Fresh candidate process required."));}
    let inputs=request.program.input_actions.clone();
    let mut execution=request.program.open(Duration::from_secs(1))?;
    execution.install_game_flow_transfer(&request.transfer)?;
    connection.install(execution.with_component_delta_selection(request.component_observation),inputs,
        request.observe_timing,request.observe_system_cost,request.observe_sdk_access,request.observe_sdk_spatial)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn connection()->Connection {
        Connection{schedule:Default::default(),input_actions:Default::default(),session:None,identity:None,pose_trace_remaining:0,compound_trace_remaining:0,compound_trace_after_tick:0}
    }
    fn candidate()->Value {
        let mut source:Value=serde_json::from_str(include_str!("../../../../../fixtures/engine/runtime/engine-policy-source.json")).unwrap();
        source["persistence"]="native-persistence-mailbox/2".into();
        source["game_flow"]=json!({"version":"native-game-flow/2","schema":"fixture:progress","system":"fixture:run","fields":{"quests":{"shape":{"kind":"array","max_items":32,"items":{"kind":"string","max_bytes":64}},"default":[],"carry_on_restart":true}}});
        let definition:ai_game_runtime::native_execution::game_flow::Definition=serde_json::from_value(source["game_flow"].clone()).unwrap();
        let transfer=definition.progress_transfer(std::collections::BTreeMap::from([("quests".into(),json!(["quest:loaded"]))])).unwrap();
        json!({"version":"native-save-evolution-debug-load/1","expected_project_revision":source["project_revision"],"program":source,"transfer":transfer})
    }
    #[test]
    fn ordinary_process_rejects_debug_progress_without_creating_session(){
        let mut c=connection();
        let request=serde_json::from_value(json!({"protocol":PROTOCOL,"command":{"op":"open_debug_progress","candidate":candidate()}})).unwrap();
        let error=c.execute(request).unwrap_err();assert_eq!(error.code,"SCRIPT_DEBUG_UNSELECTED");assert!(c.session.is_none());
    }
    #[test]
    fn debug_progress_bad_selection_source_and_schema_leave_candidate_uninstalled(){
        for fault in ["version","source","schema"] {
            let mut value=candidate();
            match fault {"version"=>value["version"]="unknown".into(),"source"=>value["expected_project_revision"]="b".repeat(64).into(),_=>value["transfer"]["schema"]="fixture:wrong".into()};
            let mut c=connection();assert!(open(&mut c,serde_json::from_value(value).unwrap()).is_err(),"{fault}");assert!(c.session.is_none());assert!(c.identity.is_none());
        }
    }
    #[test]
    fn debug_progress_installs_before_first_tick_without_changing_source_or_existing_session(){
        let mut c=connection();let value=candidate();let receipt=open(&mut c,serde_json::from_value(value.clone()).unwrap()).unwrap();
        assert_eq!(receipt["tick"],0);
        let checkpoint=c.session.as_ref().unwrap().checkpoint().unwrap();
        assert_eq!(checkpoint.state.persistence.unwrap().game_flow.unwrap().values["quests"],json!(["quest:loaded"]));
        assert_eq!(open(&mut c,serde_json::from_value(value).unwrap()).unwrap_err().code,"SDK_SESSION_EXISTS");
        assert_eq!(c.identity.as_ref().unwrap().0,receipt["session"]);
    }
}
