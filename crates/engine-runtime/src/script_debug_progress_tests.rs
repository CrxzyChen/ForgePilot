use crate::{admission::NativeProgram,script_debug::*};
use serde_json::{Value,json};
use std::{sync::mpsc,thread,time::Duration};
#[test]
fn debug_progress_capture_uses_committed_tick_without_paused_journal_or_stack() {
 let(events,rx)=mpsc::channel();let(handles,hr)=mpsc::sync_channel(1);let(next,nr)=mpsc::channel();
 let join=thread::spawn(move||{
  use sha2::{Digest,Sha256};
  let code="exports.play={onFixedUpdate(ctx){const n=ctx.getGameState().count+1;ctx.setGameState({count:n});__aigameSourceDebugPoint('scripts/progress.ts',1,()=>[['n',()=>n]]);}};";
  let raw=json!({"op":"open","project_revision":"a".repeat(64),"registry":{"schemaVersion":"native-registry/2","components":[],"prefabs":{}},"objects":[],"components":[],"modules":[{"id":"game:module","source":"scripts/progress.ts","code":code}],"systems":[{"id":"game:play","module":"game:module","export":"play","writable":[]}],"input_actions":{},"seed":42,"persistence":"native-persistence-mailbox/2","game_flow":{"version":"native-game-flow/2","schema":"game:progress/1","system":"game:play","fields":{"count":{"shape":{"kind":"number"},"default":0,"carry_on_restart":true}}}});
  let mut execution=serde_json::from_value::<NativeProgram>(raw).unwrap().open(Duration::from_secs(1)).unwrap();
  let debug=ScriptDebugger::new("session:capture".into(),execution.revision().into(),&execution.control.modules,execution.cancellation_handle(),move|v|{events.send(v).unwrap();});
  debug.publish_progress(0,execution.state.borrow().persistence.as_ref().and_then(|p|p.game_flow.as_ref()));
  debug.configure(Some(vec![ModuleMap{source:"scripts/progress.ts".into(),source_hash:"a".repeat(64),code_hash:format!("{:x}",Sha256::digest(code)),sites:vec![Site{id:1,line:1,column:1,function_name:"onFixedUpdate".into(),variables:vec!["n".into()]}]}]),Configuration{breakpoints:vec![Breakpoint{source:"scripts/progress.ts".into(),source_hash:"a".repeat(64),site:1}],watches:vec![]}).unwrap();
  execution.control.script_debug=Some(debug.clone());handles.send(debug).unwrap();nr.recv().unwrap();execution.step(0).unwrap();nr.recv().unwrap();assert!(execution.step(1).is_err());
  json!(execution.checkpoint().state.persistence.unwrap().game_flow.unwrap().values)
 });
 let debug=hr.recv().unwrap();let initial=debug.capture_progress(0).unwrap();assert_eq!(initial["committedTick"],0);assert_eq!(initial["progress"]["values"]["count"],0);
 next.send(()).unwrap();let first=rx.recv_timeout(Duration::from_secs(3)).unwrap();assert_eq!(first["variables"][0]["value"].as_f64(),Some(1.0));
 let first_stop=first["stop"].as_u64().unwrap();let captured=debug.capture_progress(first_stop).unwrap();assert_eq!(captured["progress"]["values"]["count"],0);assert_eq!(captured["committedTick"],0);assert_eq!(captured.as_object().unwrap().len(),6);assert_eq!(debug.snapshot(),first);
 assert!(debug.capture_progress(first_stop+1).is_err());debug.control("continue",first_stop).unwrap();let ready=rx.recv_timeout(Duration::from_secs(3)).unwrap();assert_eq!(ready["tick"],1);let committed=debug.capture_progress(ready["stop"].as_u64().unwrap()).unwrap();assert_eq!(committed["progress"]["values"]["count"].as_f64(),Some(1.0));assert_eq!(committed["committedTick"],1);
 next.send(()).unwrap();let second=rx.recv_timeout(Duration::from_secs(3)).unwrap();assert_eq!(second["variables"][0]["value"].as_f64(),Some(2.0));let second_stop=second["stop"].as_u64().unwrap();assert_eq!(debug.capture_progress(second_stop).unwrap()["progress"],committed["progress"]);debug.abort();assert!(debug.capture_progress(second_stop).is_err());assert_eq!(join.join().unwrap()["count"].as_f64(),Some(1.0));
}

#[test]
fn debug_progress_capture_rejects_malformed_identity_schema_and_values() {
 use crate::script_debug::progress::Capture;
 let raw=json!({"version":"native-debug-committed-progress/1","session":"session:test","revision":"a".repeat(64),"stop":0,"committedTick":1,"progress":{"definition":{"version":"native-game-flow/2","schema":"game:progress/1","system":"game:play","fields":{"count":{"shape":{"kind":"number"},"default":0,"carry_on_restart":true}}},"values":{"count":1}}});
 serde_json::from_value::<Capture>(raw.clone()).unwrap().validate().unwrap();
 for fault in ["version","session","revision","stop","value","schema"]{let mut bad=raw.clone();match fault{"stop"=>bad["stop"]=json!(9_007_199_254_740_992u64),"value"=>bad["progress"]["values"]["count"]=json!("bad"),"schema"=>bad["progress"]["definition"]["version"]=json!("native-game-flow/1"),other=>bad[other]=json!("bad")};assert!(serde_json::from_value::<Capture>(bad).map(|c|c.validate().is_err()).unwrap_or(true),"{fault}");}
 let mut extra:Value=raw;extra["stack"]=json!([]);assert!(serde_json::from_value::<Capture>(extra).is_err());
}
