use crate::{admission::NativeProgram,native_session::{NativeSession,AdvanceRequest,PROTOCOL},script_debug::*};
use serde_json::{Value,json};
use std::{sync::mpsc,thread,time::Duration};
fn source()->Value {json!({"op":"open","project_revision":"a".repeat(64),"registry":{"schemaVersion":"native-registry/2","components":[],"prefabs":{}},"objects":[],"components":[],"modules":[{"id":"game:module","source":"scripts/world.ts","code":"exports.play={onFixedUpdate(ctx){const n=ctx.getGameState().count+1;ctx.setGameState({count:n});ctx.setState({n});}};"}],"systems":[{"id":"game:play","module":"game:module","export":"play","writable":[]}],"input_actions":{},"seed":42,"persistence":"native-persistence-mailbox/2","game_flow":{"version":"native-game-flow/2","schema":"game:progress/1","system":"game:play","fields":{"count":{"shape":{"kind":"number"},"default":0,"carry_on_restart":true}}}})}
fn run(fail:bool)->(ScriptDebugger,mpsc::Receiver<Value>,thread::JoinHandle<Value>){
 let(tx,rx)=mpsc::channel();let(ht,hr)=mpsc::sync_channel(1);let(st,sr)=mpsc::sync_channel(1);
 let join=thread::spawn(move||{
  use sha2::{Digest,Sha256};
  let raw=source();let program=||serde_json::from_value::<NativeProgram>(raw.clone()).unwrap();
  let mut execution=program().open(Duration::from_secs(1)).unwrap();let revision=execution.revision().to_owned();
  let code=format!("exports.play={{onFixedUpdate(ctx){{const n=ctx.getGameState().count+1;__aigameSourceDebugPoint('scripts/world.ts',1,()=>[['n',()=>n]]);ctx.setGameState({{count:n}});ctx.setState({{n}});__aigameSourceDebugPoint('scripts/world.ts',2,()=>[['n',()=>n]]);{}}}}};",if fail{"throw Error('actual failure');"}else{""});
  let mut modules:Vec<crate::native_execution::NativeModule>=serde_json::from_value(raw["modules"].clone()).unwrap();modules[0].code=code.clone();execution.install_world_debug_modules(modules).unwrap();assert_eq!(execution.revision(),revision);
  let mut session=NativeSession::new("session:world".into(),execution).unwrap();let debug=session.install_world_debug(move|v|{tx.send(v).unwrap();}).unwrap();
  debug.configure(Some(vec![ModuleMap{source:"scripts/world.ts".into(),source_hash:"a".repeat(64),code_hash:format!("{:x}",Sha256::digest(&code)),sites:(1..=2).map(|id|Site{id,line:id,column:1,function_name:"onFixedUpdate".into(),variables:vec!["n".into()]}).collect()}]),Configuration{breakpoints:(1..=2).map(|site|Breakpoint{source:"scripts/world.ts".into(),source_hash:"a".repeat(64),site}).collect(),watches:vec![]}).unwrap();
  ht.send(debug.clone()).unwrap();sr.recv().unwrap();
  let receipt=session.advance(AdvanceRequest{protocol:PROTOCOL.into(),session:"session:world".into(),revision:revision.clone(),sequence:0,expected_tick:0,ticks:1,inputs:vec![vec![]],persistence_boundary:None,persistence_inputs:vec![]}).unwrap();
  if fail {assert!(receipt.failure.is_some());assert!(session.capture_debug_world(debug.snapshot()["stop"].as_u64().unwrap()).is_err());return json!({"failed":true});}
  assert!(receipt.failure.is_none());let captured=session.capture_debug_world(debug.snapshot()["stop"].as_u64().unwrap()).unwrap();assert_eq!(captured.tick,1);assert_eq!(captured.revision,revision);assert_eq!(captured.progress.values["count"],1);
  let encoded=serde_json::to_value(&captured.encoded).unwrap();let crate::persistence::EncodedSave::Components{checkpoint_json,..}=captured.encoded else{panic!("components")};
  let point=serde_json::from_str(&checkpoint_json).unwrap();let mut restored=program().restore(point,Duration::from_secs(1)).unwrap();assert_eq!(restored.tick(),1);assert_eq!(restored.revision(),revision);assert_eq!(restored.checkpoint().state.systems["game:play"]["n"],1);restored.step(1).unwrap();assert_eq!(restored.checkpoint().state.systems["game:play"]["n"],2);encoded
 });let d=hr.recv().unwrap();st.send(()).unwrap();(d,rx,join)
}
#[test]fn debug_world_real_commit_skips_remaining_breakpoints_and_restores_ordinary_execution(){
 let(d,rx,t)=run(false);let paused=rx.recv_timeout(Duration::from_secs(3)).unwrap();assert_eq!(paused["site"]["id"],1);let stop=paused["stop"].as_u64().unwrap();assert!(d.world_boundary(stop).is_err());assert!(d.commit_tick(stop+1).is_err());d.commit_tick(stop).unwrap();let ready=rx.recv_timeout(Duration::from_secs(3)).unwrap();assert_eq!(ready["state"],"ready");assert_eq!(ready["tick"],1);assert_eq!(ready["stop"],stop+1);assert!(ready.get("variables").is_none());assert!(d.world_boundary(stop).is_err());d.world_boundary(stop+1).unwrap();let saved=t.join().unwrap();assert_eq!(saved["kind"],"Components");assert!(!saved.to_string().contains("sourceHash"));
}
#[test]fn debug_world_commit_failure_is_terminal_and_cannot_be_saved(){
 let(d,rx,t)=run(true);let p=rx.recv_timeout(Duration::from_secs(3)).unwrap();d.commit_tick(p["stop"].as_u64().unwrap()).unwrap();let failed=rx.recv_timeout(Duration::from_secs(3)).unwrap();assert_eq!(failed["state"],"failed");assert!(d.world_boundary(failed["stop"].as_u64().unwrap()).is_err());assert!(d.control("continue",failed["stop"].as_u64().unwrap()).is_err());assert_eq!(t.join().unwrap()["failed"],true);
}
#[test]fn debug_world_instrumentation_rejects_changed_module_identity_and_preserves_old_mode(){
 let mut e=serde_json::from_value::<NativeProgram>(source()).unwrap().open(Duration::from_secs(1)).unwrap();let revision=e.revision().to_owned();let mut bad:Vec<crate::native_execution::NativeModule>=serde_json::from_value(source()["modules"].clone()).unwrap();bad[0].source="scripts/other.ts".into();assert!(e.install_world_debug_modules(bad).is_err());assert_eq!(e.revision(),revision);
 let mut session=NativeSession::new("session:old".into(),e).unwrap();let old=session.install_script_debug(|_|{}).unwrap();assert!(old.world_boundary(0).is_err());assert!(old.commit_tick(0).is_err());assert!(session.capture_debug_world(0).is_err());
}
