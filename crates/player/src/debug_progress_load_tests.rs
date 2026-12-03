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
fn save_old(storage: &crate::persistence::testing::Storage) -> (Value, Value, Vec<u8>) {
    let (p, s) = fixture();
    let mut player = ExecutionOwner::open(&p, &s).unwrap();
    player
        .step(&[json!({"action":"input:move","value":1})])
        .unwrap();
    assert_eq!(
        player
            .save_persistent(&storage.0, GAME, "old", "save")
            .unwrap()["status"],
        "saved"
    );
    let bytes = std::fs::read(storage.0.join("old.json")).unwrap();
    (p, s, bytes)
}

fn candidate(p:&Value,s:&Value,storage:&crate::persistence::testing::Storage,slot:&str)->Result<Value,String>{
 serde_json::to_value(prepare_load::<crate::persistence::Context>(p,s,&storage.0,GAME,slot)?).map_err(|e|e.to_string())
}
#[test]
fn debug_progress_migration_uses_application_candidate_without_world_or_slot_write(){
 let storage=crate::persistence::testing::Storage::new();let(p,s,bytes)=save_old(&storage);let next=upgrade(&p,&s);
 let result=candidate(&next,&s,&storage,"old").unwrap();
 assert_eq!(result["transfer"]["values"],json!({"bag":[{"id":"item:potion","quantity":7,"equipped":false}],"quests":["quest:escape"],"chapter":2}));
 assert_eq!(result["from"]["release"],"release:one");assert_eq!(result["to"]["release"],"release:two");assert_eq!(result["to"]["scene_key"],"fixture:second");
 assert_eq!(result["mode"],"progress-only");assert_eq!(result["originalSlot"],"unchanged");assert_eq!(result.as_object().unwrap().len(),8);
 assert_eq!(std::fs::read(storage.0.join("old.json")).unwrap(),bytes);
 let same=candidate(&p,&s,&storage,"old").unwrap();assert_eq!(same["from"],same["to"]);assert_eq!(same["transfer"]["values"]["inventory"][0]["count"],7);
 let mut normal=ExecutionOwner::open(&next,&s).unwrap();normal.load_persistent(&storage.0,GAME,"old","load",&next,&s).unwrap();normal.step(&[]).unwrap();normal.save_persistent(&storage.0,GAME,"upgraded","save").unwrap();
 let after=candidate(&next,&s,&storage,"upgraded").unwrap();assert_eq!(after["transfer"]["values"],result["transfer"]["values"]);assert_eq!(after["from"],after["to"]);
}
#[test]
fn debug_progress_original_identity_migration_and_container_rejections_preserve_file(){
 let storage=crate::persistence::testing::Storage::new();let(p,s,bytes)=save_old(&storage);let next=upgrade(&p,&s);
 assert!(candidate(&next,&s,&storage,"missing").is_err());
 for fault in ["unknown","migration","source","resources"]{
  let mut bad=next.clone();
  match fault{
   "unknown"=>{bad["save_evolution"]["accepts"]=json!([]);for e in bad["scene_catalog"].as_object_mut().unwrap().values_mut(){e["native"]["save_evolution"]["accepts"]=json!([]);}},
   "migration"=>{let value=json!({"op":"old","path":["missing"]});bad["save_evolution"]["accepts"][0]["value"]=value.clone();for e in bad["scene_catalog"].as_object_mut().unwrap().values_mut(){e["native"]["save_evolution"]["accepts"][0]["value"]=value.clone();}},
   "source"=>{bad=p.clone();bad["program"]["project_revision"]="b".repeat(64).into();},
   _=>{bad["scene_catalog"]["fixture:second"]["native"]["resources"]=json!([]);}
  }
  assert!(candidate(&bad,&s,&storage,"old").is_err(),"{fault}");assert_eq!(std::fs::read(storage.0.join("old.json")).unwrap(),bytes);
 }
 assert!(candidate(&next,&s,&storage,"../old").is_err());
 let plain=crate::application_scene_tests::tests::fixture();let mut normal=ExecutionOwner::open(&plain.0,&plain.1).unwrap();normal.save_persistent(&storage.0,GAME,"legacy","save").unwrap();
 assert_eq!(candidate(&next,&s,&storage,"legacy").unwrap_err(),"SCRIPT_DEBUG_SAVE_VERSION");
 assert_eq!(candidate(&next,&s,&storage,"old").unwrap()["transfer"]["values"]["bag"][0]["quantity"],7);
}
