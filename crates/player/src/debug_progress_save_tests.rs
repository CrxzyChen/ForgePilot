use crate::ExecutionOwner;
use ai_game_application::persistence::evolution::{identity_report,debug_progress::prepare_load};
use serde_json::{Value,json};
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

fn capture(p:&Value)->ai_game_runtime::script_debug::progress::Capture {
 serde_json::from_value(json!({"version":"native-debug-committed-progress/1","session":"session:test","revision":"a".repeat(64),"stop":3,"committedTick":2,"progress":{"definition":p["program"]["game_flow"],"values":{"inventory":[{"id":"item:potion","count":7}],"quests":["quest:escape"]}}})).unwrap()
}
fn prepare(p:&Value,s:&Value)->Result<ai_game_application::persistence::evolution::progress_save::Prepared,String>{
 ai_game_application::persistence::evolution::progress_save::prepare(p,s,None,&"a".repeat(64),capture(p))
}
fn read(storage:&crate::persistence::testing::Storage)->Value{ai_game_storage::container::execute::<crate::persistence::Context>(Some(&storage.0),GAME,&[json!({"requestId":"read","operation":"read","slot":"progress","tick":0})]).unwrap().remove(0)}
fn load(p:&Value,s:&Value,storage:&crate::persistence::testing::Storage)->Value{serde_json::to_value(ai_game_application::persistence::evolution::debug_progress::prepare_selected::<crate::persistence::Context>(p,s,&storage.0,GAME,"progress","native-save-evolution-debug-load/2").unwrap()).unwrap()}
#[test]
fn debug_progress_save_explicit_format_roundtrip_and_ordinary_migration(){
 let storage=crate::persistence::testing::Storage::new();let(p,s)=fixture();let prepared=prepare(&p,&s).unwrap();assert!(!storage.0.join("progress.json").exists());assert_eq!(prepared.receipt()["capturedTick"],2);
 let receipt=prepared.write::<crate::persistence::Context>(&storage.0,GAME,"progress").unwrap();assert_eq!(receipt["status"],"saved");let bytes=std::fs::read(storage.0.join("progress.json")).unwrap();
 let saved=read(&storage);assert_eq!(saved["dataVersion"],8);assert_eq!(saved["data"]["version"],"native-player-progress-save/1");assert_eq!(saved["data"].as_object().unwrap().len(),4);assert!(saved["data"].get("runtimeSave").is_none());
 assert_eq!(prepare_load::<crate::persistence::Context>(&p,&s,&storage.0,GAME,"progress").unwrap_err(),"SCRIPT_DEBUG_SAVE_VERSION");
 let same=load(&p,&s,&storage);assert_eq!(same["from"],same["to"]);assert_eq!(same["transfer"]["values"],json!(capture(&p).progress.values));
 let next=upgrade(&p,&s);let changed=load(&next,&s,&storage);assert_eq!(changed["transfer"]["values"]["bag"][0]["quantity"],7);assert_eq!(changed["to"]["scene_key"],"fixture:second");
 for target in [&p,&next]{let mut normal=ExecutionOwner::open(target,&s).unwrap();let before=normal.session_identity().to_owned();normal.load_persistent(&storage.0,GAME,"progress","load",target,&s).unwrap();assert_ne!(normal.session_identity(),before);normal.save_persistent(&storage.0,GAME,"ordinary","save").unwrap();let roundtrip=serde_json::to_value(prepare_load::<crate::persistence::Context>(target,&s,&storage.0,GAME,"ordinary").unwrap()).unwrap();assert_eq!(roundtrip["transfer"],if std::ptr::eq(target,&p){same["transfer"].clone()}else{changed["transfer"].clone()});}
 assert_eq!(std::fs::read(storage.0.join("progress.json")).unwrap(),bytes);
}
#[test]
fn debug_progress_save_failure_keeps_original_slot_and_validates_source_before_commit(){
 let storage=crate::persistence::testing::Storage::new();let(p,s)=fixture();prepare(&p,&s).unwrap().write::<crate::persistence::Context>(&storage.0,GAME,"progress").unwrap();let bytes=std::fs::read(storage.0.join("progress.json")).unwrap();
 assert!(ai_game_application::persistence::evolution::progress_save::prepare(&p,&s,None,&"b".repeat(64),capture(&p)).is_err());
 let mut bad=capture(&p);bad.progress.values.insert("inventory".into(),json!([{"id":"x","count":"bad"}]));assert!(ai_game_application::persistence::evolution::progress_save::prepare(&p,&s,None,&"a".repeat(64),bad).is_err());
 {let _fault=crate::persistence::testing::Injection::start(&["rename"]);assert!(prepare(&p,&s).unwrap().write::<crate::persistence::Context>(&storage.0,GAME,"progress").is_err());}
 assert_eq!(std::fs::read(storage.0.join("progress.json")).unwrap(),bytes);assert!(storage.temporaries().is_empty());assert!(prepare(&p,&s).unwrap().write::<crate::persistence::Context>(&storage.0,GAME,"../escape").is_err());
}
#[test]
fn debug_progress_save_same_release_identity_and_progress_envelope_are_strict(){
 let storage=crate::persistence::testing::Storage::new();let(p,s)=fixture();prepare(&p,&s).unwrap().write::<crate::persistence::Context>(&storage.0,GAME,"progress").unwrap();let saved=read(&storage);let bytes=std::fs::read(storage.0.join("progress.json")).unwrap();
 for fault in ["version","mode","extra","tick","schema","values","identity"]{let mut data=saved["data"].clone();match fault{"version"=>data["version"]=json!("unknown"),"mode"=>data["mode"]=json!("full-world"),"extra"=>data["world"]=json!({}),"tick"=>data["capturedTick"]=json!(9_007_199_254_740_992u64),"schema"=>data["compatibility"]["progress"]["definition"]["schema"]=json!("other:schema"),"values"=>data["compatibility"]["progress"]["values"]["inventory"]=json!("bad"),_=>data["compatibility"]["identity"]["source_revision"]=json!("b".repeat(64))};let receipt=ai_game_storage::container::execute::<crate::persistence::Context>(Some(&storage.0),GAME,&[json!({"requestId":"write","operation":"write","slot":"bad","tick":0,"dataVersion":8,"data":data})]).unwrap().remove(0);assert_eq!(receipt["status"],"saved");let mut normal=ExecutionOwner::open(&p,&s).unwrap();let id=normal.session_identity().to_owned();assert!(normal.load_persistent(&storage.0,GAME,"bad","load",&p,&s).is_err(),"{fault}");assert_eq!(normal.session_identity(),id);}
 assert_eq!(std::fs::read(storage.0.join("progress.json")).unwrap(),bytes);
}
