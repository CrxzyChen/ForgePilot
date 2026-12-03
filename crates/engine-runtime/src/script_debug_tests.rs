use super::script_debug::*;
use crate::admission::NativeProgram;
use serde_json::json;
use std::{sync::mpsc,thread,time::Duration};
fn source(code:&str)->serde_json::Value{json!({"op":"open","project_revision":"a".repeat(64),"registry":{"schemaVersion":"native-registry/2","components":[],"prefabs":{}},"objects":[],"components":[],"modules":[{"id":"game:module","source":"scripts/test.ts","code":format!("exports.play={{onFixedUpdate(ctx){{{code}}}}};")}],"systems":[{"id":"game:play","module":"game:module","export":"play","writable":[]}],"input_actions":{},"seed":42})}
fn run(code:&str,bps:Vec<u32>)->(ScriptDebugger,mpsc::Receiver<serde_json::Value>,thread::JoinHandle<(bool,serde_json::Value)>) {
 run_raw(source(code),bps)
}
fn run_raw(raw:serde_json::Value,bps:Vec<u32>)->(ScriptDebugger,mpsc::Receiver<serde_json::Value>,thread::JoinHandle<(bool,serde_json::Value)>) {
 let (events,rx)=mpsc::channel();let(handle,hr)=mpsc::sync_channel(1);let(start,sr)=mpsc::sync_channel(1);
 let join=thread::spawn(move||{
  use sha2::{Digest,Sha256};
  let program:NativeProgram=serde_json::from_value(raw.clone()).unwrap();let mut execution=program.open(Duration::from_millis(250)).unwrap();
  let code=raw["modules"][0]["code"].as_str().unwrap();let maps=vec![ModuleMap{source:"scripts/test.ts".into(),source_hash:"a".repeat(64),code_hash:format!("{:x}",Sha256::digest(code)),sites:(1..=3).map(|id|Site{id,line:id+1,column:1,function_name:"onFixedUpdate".into(),variables:vec!["n".into(),"p".into(),"s".into()]}).collect()}];
  let debug=ScriptDebugger::new("session:test".into(),execution.revision().into(),&execution.control.modules,execution.cancellation_handle(),move|v|{events.send(v).unwrap();});
  debug.configure(Some(maps),Configuration{breakpoints:bps.into_iter().map(|site|Breakpoint{source:"scripts/test.ts".into(),source_hash:"a".repeat(64),site}).collect(),watches:vec![]}).unwrap();
  execution.control.script_debug=Some(debug.clone());handle.send(debug).unwrap();sr.recv().unwrap();
  let ok=execution.step(0).is_ok();(ok,json!(execution.checkpoint().state.systems))
 });let debug=hr.recv().unwrap();start.send(()).unwrap();(debug,rx,join)
}
const CODE:&str=r#"let n=1;let touched=0;let p=new Proxy({},{get(){touched++;throw Error('getter')},ownKeys(){touched++;throw Error('keys')}});let s='hello';const readers=()=>[['n',()=>n],['p',()=>p],['s',()=>s]];__aigameSourceDebugPoint('scripts/test.ts',1,readers);n++;__aigameSourceDebugPoint('scripts/test.ts',2,readers);ctx.setState({n,touched});__aigameSourceDebugPoint('scripts/test.ts',3,readers);"#;
#[test]fn script_debug_real_stack_steps_no_prefix_replay_and_does_not_observe_proxy(){
 let(d,rx,t)=run(CODE,vec![1]);let a=rx.recv_timeout(Duration::from_secs(3)).unwrap();assert_eq!(a["variables"][0]["value"].as_f64(),Some(1.0));assert_eq!(a["variables"][1]["kind"],"object");assert_eq!(a["variables"][2]["value"],"hello");assert_eq!(a["tick"],0);assert_eq!(a["system"],"game:play");
 assert!(d.control("step",0).is_err());thread::sleep(Duration::from_millis(300));d.control("step",1).unwrap();let b=rx.recv_timeout(Duration::from_secs(3)).unwrap();assert_eq!(b["site"]["id"],2);assert_eq!(b["variables"][0]["value"].as_f64(),Some(2.0));d.control("continue",2).unwrap();let done=rx.recv_timeout(Duration::from_secs(3)).unwrap();assert_eq!(done["state"],"ready");assert_eq!(done["tick"],1);let(ok,state)=t.join().unwrap();assert!(ok);assert_eq!(state["game:play"],json!({"n":2,"touched":0}));
}
#[test]fn script_debug_abort_rolls_back_uncommitted_state_and_rejects_old_stop(){
 let(d,rx,t)=run(CODE,vec![3]);let a=rx.recv_timeout(Duration::from_secs(3)).unwrap();assert_eq!(a["tick"],0);d.abort();assert!(d.control("continue",1).is_err());let(ok,state)=t.join().unwrap();assert!(!ok);assert_eq!(state,json!({}));
}
#[test]fn script_debug_unhit_breakpoint_and_exception_keep_normal_commit_contract(){
 let(_d,_rx,t)=run(CODE,vec![]);let(ok,state)=t.join().unwrap();assert!(ok);assert_eq!(state["game:play"]["n"],2);
 let(_d,_rx,t)=run(&(CODE.to_owned()+"throw Error('actual failure');"),vec![]);let(ok,state)=t.join().unwrap();assert!(!ok);assert_eq!(state,json!({}));
}
#[test]fn script_debug_capacity_and_source_controls_preserve_original_failure_and_large_values(){
 let(d,rx,t)=run(&CODE.replace("let s='hello'","let s='x'.repeat(2048)"),vec![1]);
 let a=rx.recv_timeout(Duration::from_secs(3)).unwrap();assert_eq!(a["variables"][2]["kind"],"OMITTED");
 assert!(d.configure(None,Configuration{breakpoints:vec![],watches:vec!["p.value".into()]}).is_err());
 assert!(d.configure(None,Configuration{breakpoints:vec![Breakpoint{source:"scripts/test.ts".into(),source_hash:"b".repeat(64),site:1}],watches:vec![]}).is_err());
 assert!(d.configure(None,Configuration{breakpoints:vec![],watches:vec!["n".into();65]}).is_err());
 assert_eq!(d.snapshot(),a);d.control("continue",1).unwrap();let(ok,state)=t.join().unwrap();assert!(ok);assert_eq!(state["game:play"]["n"],2);
 let(d,rx,t)=run(&(CODE.to_owned()+"while(true){}"),vec![1]);rx.recv_timeout(Duration::from_secs(3)).unwrap();d.control("continue",1).unwrap();let(ok,state)=t.join().unwrap();assert!(!ok);assert_eq!(state,json!({}));
}
#[test]fn script_debug_behavior_stop_uses_actual_object_generation_and_lifecycle_handler(){
 let mut raw=source("let n=1,p={},s='actor';__aigameSourceDebugPoint('scripts/test.ts',1,()=>[['n',()=>n],['p',()=>p],['s',()=>s]]);");
 raw["registry"]["components"]=json!([{"type":"game:counter","label":"Counter","fields":[{"name":"n","type":"number","default":0}]}]);
 raw["objects"]=json!(["spawn:a"]);
 raw["object_states"]=json!({"spawn:a":{"name":"Actor","parent":null,"enabled":true,"visible":true,"order":0}});
 raw["components"]=json!([[{"object":"spawn:a","component":"instance:state"},{"component_type":"game:counter","value":{"n":0}}]]);
 raw["systems"][0]["object_namespace"]=json!("spawn");
 raw["systems"][0]["writable"]=json!([{"object":"spawn:a","component":"instance:state"}]);
 raw["behaviors"]=json!({"version":"native-object-behavior/2","bindings":[{"system":"game:play","object":"spawn:a","state":"instance:state"}]});
 let code=raw["modules"][0]["code"].as_str().unwrap().replace("onFixedUpdate","onInitialize");raw["modules"][0]["code"]=code.into();
 let(d,rx,t)=run_raw(raw,vec![1]);let a=rx.recv_timeout(Duration::from_secs(3)).unwrap();assert_eq!(a["object"],"spawn:a");assert_eq!(a["generation"],1);assert_eq!(a["handler"],"onInitialize");assert_eq!(a["system"],"game:play");d.control("continue",1).unwrap();assert!(t.join().unwrap().0);
}
