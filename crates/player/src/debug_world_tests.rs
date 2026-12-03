use crate::ExecutionOwner;
use ai_game_application::persistence::evolution::{identity_report,debug_world as app};
use ai_game_runtime::{admission::NativeProgram,native_session::NativeSession};
use serde_json::{Value,json};
use std::time::Duration;
const GAME:&str="fixture:evolution";
fn selection(release: &str) -> Value {
    json!({"version":"native-save-evolution/1","release":release,"mode":"progress-resume/1","accepts":[]})
}
fn configure(p: &mut Value, policy: &Value, flow: &Value, code: &str) {
    p["program"]["project_revision"]="a".repeat(64).into();
    p["save_evolution"] = policy.clone();
    p["program"]["game_flow"] = flow.clone();
    p["program"]["modules"][0]["code"] = code.into();
    if let Some(catalog) = p.get_mut("scene_catalog").and_then(Value::as_object_mut) {
        for entry in catalog.values_mut() {
            configure(&mut entry["native"], policy, flow, code);
        }
    }
}
fn fixture() -> (Value, Value) {
    let (mut p, scene) = crate::application_scene_tests::tests::fixture();
    let flow = json!({"version":"native-game-flow/2","schema":"fixture:progress/1","system":"fixture:movement","fields":{
        "inventory":{"shape":{"kind":"array","max_items":128,"items":{"kind":"record","fields":{"id":{"kind":"string","max_bytes":64},"count":{"kind":"number"}}}},"default":[],"carry_on_restart":true},
        "quests":{"shape":{"kind":"array","max_items":64,"items":{"kind":"string","max_bytes":64}},"default":[],"carry_on_restart":true}}});
    configure(
        &mut p,
        &selection("release:one"),
        &flow,
        r#"exports.movement={onFixedUpdate(ctx){if(ctx.readInput('input:move')===1){ctx.setGameState({inventory:[{id:'item:potion',count:7}],quests:['quest:escape']});ctx.writeField('fixture:actor','instance:transform','/position/x',123);}}};"#,
    );
    (p, scene)
}
fn upgrade(old: &Value, scene: &Value) -> Value {
    let mut p = old.clone();
    let mut policy = selection("release:two");
    policy["accepts"] = json!([{"from":identity_report(old,scene).unwrap()["identities"][0],"target_scene":"fixture:second","value":{
      "op":"record","fields":{"bag":{"op":"array","from":["inventory"],"item":{"op":"record","fields":{"id":{"op":"item","path":["id"]},"quantity":{"op":"item","path":["count"]},"equipped":{"op":"literal","value":false}}}},"quests":{"op":"old","path":["quests"]},"chapter":{"op":"literal","value":2}}}}]);
    let mut flow = old["program"]["game_flow"].clone();
    flow["schema"] = "fixture:progress/2".into();
    let mut bag = flow["fields"]
        .as_object_mut()
        .unwrap()
        .remove("inventory")
        .unwrap();
    bag["shape"]["items"]["fields"]
        .as_object_mut()
        .unwrap()
        .remove("count");
    bag["shape"]["items"]["fields"]["quantity"] = json!({"kind":"number"});
    bag["shape"]["items"]["fields"]["equipped"] = json!({"kind":"boolean"});
    flow["fields"]["bag"] = bag;
    flow["fields"]["chapter"] =
        json!({"shape":{"kind":"number"},"default":0,"carry_on_restart":true});
    configure(
        &mut p,
        &policy,
        &flow,
        "exports.movement={onFixedUpdate(ctx){}};",
    );
    p
}


fn capture(p:&Value)->ai_game_runtime::script_debug::world::Capture {
 let mut e=serde_json::from_value::<NativeProgram>(p["program"].clone()).unwrap().open(Duration::from_secs(1)).unwrap();
 e.step_with_input(0,vec![serde_json::from_value(json!({"action":"input:move","phase":"value","value":1})).unwrap()]).unwrap();
 let mut s=NativeSession::new("session:test".into(),e).unwrap();s.install_world_debug(|_|{}).unwrap();s.capture_debug_world(0).unwrap()
}
fn prepare(p:&Value,s:&Value)->Result<app::Prepared,String>{app::prepare_save(p,s,None,&"a".repeat(64),capture(p))}
fn read(storage:&crate::persistence::testing::Storage,slot:&str)->Value{ai_game_storage::container::execute::<crate::persistence::Context>(Some(&storage.0),GAME,&[json!({"requestId":"read","operation":"read","slot":slot,"tick":0})]).unwrap().remove(0)}
#[test]fn debug_world_complete_roundtrip_and_ordinary_load_preserve_tick_components_and_progress(){
 let storage=crate::persistence::testing::Storage::new();let(p,s)=fixture();let prepared=prepare(&p,&s).unwrap();assert_eq!(prepared.receipt()["capturedTick"],1);assert!(!storage.0.join("world.json").exists());prepared.write::<crate::persistence::Context>(&storage.0,GAME,"world").unwrap();
 let saved=read(&storage,"world");assert_eq!(saved["dataVersion"],9);assert_eq!(saved["data"]["world"]["compatibility"]["progress"]["values"]["inventory"][0]["count"],7);
 let candidate=serde_json::to_value(app::prepare_load::<crate::persistence::Context>(&p,&s,&storage.0,GAME,"world").unwrap()).unwrap();assert_eq!(candidate["tick"],1);assert_eq!(candidate["stack"],"new-session");
 let mut normal=ExecutionOwner::open(&p,&s).unwrap();normal.load_persistent(&storage.0,GAME,"world","load",&p,&s).unwrap();normal.save_persistent(&storage.0,GAME,"ordinary","save").unwrap();let ordinary=read(&storage,"ordinary");assert_eq!(ordinary["dataVersion"],7);assert_eq!(ordinary["data"],saved["data"]["world"]);
 let old=serde_json::to_value(app::prepare_load::<crate::persistence::Context>(&p,&s,&storage.0,GAME,"ordinary").unwrap()).unwrap();assert_eq!(old["runtimeSave"],candidate["runtimeSave"]);
}
#[test]fn debug_world_load_cross_release_is_rejected_but_explicit_progress_and_ordinary_migration_work(){
 let storage=crate::persistence::testing::Storage::new();let(p,s)=fixture();prepare(&p,&s).unwrap().write::<crate::persistence::Context>(&storage.0,GAME,"world").unwrap();let bytes=std::fs::read(storage.0.join("world.json")).unwrap();let next=upgrade(&p,&s);
 assert!(matches!(app::prepare_load::<crate::persistence::Context>(&next,&s,&storage.0,GAME,"world"),Err(e)if e=="SCRIPT_DEBUG_WORLD_RELEASE_CONFLICT"));
 for version in ["native-save-evolution-debug-load/1","native-save-evolution-debug-load/2"]{assert!(ai_game_application::persistence::evolution::debug_progress::prepare_selected::<crate::persistence::Context>(&next,&s,&storage.0,GAME,"world",version).is_err());}
 let selected=serde_json::to_value(ai_game_application::persistence::evolution::debug_progress::prepare_selected::<crate::persistence::Context>(&next,&s,&storage.0,GAME,"world","native-save-evolution-debug-load/3").unwrap()).unwrap();assert_eq!(selected["transfer"]["values"]["bag"][0]["quantity"],7);
 let mut normal=ExecutionOwner::open(&next,&s).unwrap();normal.load_persistent(&storage.0,GAME,"world","load",&next,&s).unwrap();normal.save_persistent(&storage.0,GAME,"migrated","save").unwrap();let migrated=serde_json::to_value(app::prepare_load::<crate::persistence::Context>(&next,&s,&storage.0,GAME,"migrated").unwrap()).unwrap();assert_eq!(migrated["tick"],0);assert_eq!(std::fs::read(storage.0.join("world.json")).unwrap(),bytes);
}
#[test]fn debug_world_malformed_capture_source_and_failed_commit_preserve_existing_slot(){
 let storage=crate::persistence::testing::Storage::new();let(p,s)=fixture();prepare(&p,&s).unwrap().write::<crate::persistence::Context>(&storage.0,GAME,"world").unwrap();let bytes=std::fs::read(storage.0.join("world.json")).unwrap();
 for fault in ["version","tick","revision","progress"]{let mut c=capture(&p);match fault{"version"=>c.version="bad".into(),"tick"=>c.tick+=1,"revision"=>c.revision="b".repeat(64),_=>{c.progress.values.insert("quests".into(),json!(["different"]));}}assert!(app::prepare_save(&p,&s,None,&"a".repeat(64),c).is_err(),"{fault}");}
 assert!(app::prepare_save(&p,&s,None,&"b".repeat(64),capture(&p)).is_err());
 {let _fault=crate::persistence::testing::Injection::start(&["rename"]);assert!(prepare(&p,&s).unwrap().write::<crate::persistence::Context>(&storage.0,GAME,"world").is_err());}
 assert_eq!(std::fs::read(storage.0.join("world.json")).unwrap(),bytes);assert!(storage.temporaries().is_empty());
 let saved=read(&storage,"world");for fault in ["version","mode","extra","runtime","identity"]{let mut data=saved["data"].clone();match fault{"version"=>data["version"]="unknown".into(),"mode"=>data["mode"]="paused-stack".into(),"extra"=>data["stack"]=json!([]),"runtime"=>data["world"]["runtimeVersion"]=6.into(),_=>data["world"]["compatibility"]["identity"]["source_revision"]="b".repeat(64).into()};ai_game_storage::container::execute::<crate::persistence::Context>(Some(&storage.0),GAME,&[json!({"requestId":"bad","operation":"write","slot":"bad","tick":1,"dataVersion":9,"data":data})]).unwrap();assert!(app::prepare_load::<crate::persistence::Context>(&p,&s,&storage.0,GAME,"bad").is_err(),"{fault}");let mut normal=ExecutionOwner::open(&p,&s).unwrap();let before=normal.session_identity().to_owned();assert!(normal.load_persistent(&storage.0,GAME,"bad","load",&p,&s).is_err());assert_eq!(normal.session_identity(),before);}
}
