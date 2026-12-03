use super::*;
use crate::admission::NativeProgram;
use serde_json::json;
use std::time::Duration;

fn source(code: &str) -> Value {
    json!({"op":"open","input_actions":{},"project_revision":"a".repeat(64),
    "registry":{"schemaVersion":"native-registry/2","components":[],"prefabs":{}},"objects":[],"components":[],
    "modules":[{"id":"game:module","source":"scripts/gameplay.ts","code":format!("exports.owner={{onFixedUpdate(ctx){{{code}}}}};")}],
    "systems":[{"id":"game:owner","module":"game:module","export":"owner","writable":[]}],"seed":42,
    "persistence":"native-persistence-mailbox/2","game_flow":{"version":"native-game-flow/1","schema":"game:progress/1","system":"game:owner",
      "fields":{"coins":{"kind":"number","default":0,"carry_on_restart":true},"health":{"kind":"number","default":10,"carry_on_restart":false},"name":{"kind":"string","default":"hero","carry_on_restart":false}}}})
}
fn open(raw: Value) -> NativeExecution<crate::admission::ComponentSchemas> {
    serde_json::from_value::<NativeProgram>(raw)
        .unwrap()
        .open(Duration::from_secs(1))
        .unwrap()
}
fn values(e: &NativeExecution<crate::admission::ComponentSchemas>) -> BTreeMap<String, Value> {
    e.checkpoint()
        .state
        .persistence
        .unwrap()
        .game_flow
        .unwrap()
        .values
}

#[test]
fn game_flow_continue_restart_new_game_and_candidate_lifecycle() {
    for (mode, expected) in [
        ("continue", json!({"coins":7,"health":3,"name":"hero"})),
        ("restart", json!({"coins":7,"health":20,"name":"target"})),
        ("new_game", json!({"coins":1,"health":20,"name":"target"})),
    ] {
        let mut origin = open(source(&format!(
            "let s=ctx.getGameState();s.coins=7;s.health=3;ctx.setGameState(s);ctx.requestGameFlow('scene:b','{mode}');"
        )));
        origin.step(0).unwrap();
        let transfer = origin.persistence_requests()[0].game_flow.clone().unwrap();
        let mut raw = source("");
        raw["game_flow"]["fields"]["coins"]["default"] = json!(1);
        raw["game_flow"]["fields"]["health"]["default"] = json!(20);
        raw["game_flow"]["fields"]["name"]["default"] = json!("target");
        let mut target = open(raw);
        target.install_game_flow_transfer(&transfer).unwrap();
        assert_eq!(json!(values(&target)), expected);
        assert_eq!(target.tick(), 0);
        target.step(0).unwrap();
        assert_eq!(
            target
                .install_game_flow_transfer(&transfer)
                .unwrap_err()
                .code,
            "SDK_GAME_FLOW_LIFECYCLE"
        );
    }
}
#[test]
fn game_flow_state_and_intent_roll_back_and_failed_session_stays_failed() {
    let mut e = open(source(
        "ctx.setGameState({coins:9,health:2,name:'x'});ctx.requestGameFlow('scene:b','continue');throw Error('fail');",
    ));
    let before = e.checkpoint();
    assert!(e.step(0).is_err());
    assert_eq!(e.checkpoint(), before);
    assert!(e.persistence_requests().is_empty());
    assert!(e.step(0).is_err());
}
#[test]
fn game_flow_bounded_schema_permission_and_pending_rejections() {
    for expression in [
        "ctx.setGameState({coins:1,health:2,name:'x',unknown:1})",
        "ctx.setGameState({coins:NaN,health:2,name:'x'})",
        "ctx.setGameState({coins:1,health:2,name:'x'.repeat(65536)})",
        "ctx.setGameState({coins:1,health:2,name:{handle:1}})",
        "ctx.requestGameFlow('scene:b','unknown')",
    ] {
        let mut e = open(source(&format!(
            "let denied=false;try{{{expression}}}catch(e){{denied=true}}if(!denied)throw Error('not rejected');"
        )));
        e.step(0).unwrap();
        assert!(e.persistence_requests().is_empty());
    }
    let mut raw = source("ctx.getGameState()");
    raw["systems"][0]["id"] = json!("game:other");
    assert!(
        serde_json::from_value::<NativeProgram>(raw)
            .unwrap()
            .open(Duration::from_secs(1))
            .is_err()
    );
    let mut e = open(source(
        "ctx.requestGameFlow('scene:b','continue');for(const call of [()=>ctx.requestScene('scene:c'),()=>ctx.requestLoad('slot'),()=>ctx.requestGameFlow('scene:c','new_game')]){let denied=false;try{call()}catch(e){denied=e.code==='SDK_GAME_FLOW_PENDING'}if(!denied)throw Error('second replacement accepted')}ctx.requestSave('slot');",
    ));
    e.step(0).unwrap();
    assert_eq!(e.persistence_requests().len(), 2);
}
#[test]
fn game_flow_checkpoint_exact_source_and_no_implicit_migration() {
    let raw = source("ctx.setGameState({coins:17,health:2,name:'saved'});");
    let mut e = open(raw.clone());
    e.step(0).unwrap();
    let saved = e.checkpoint();
    let restored = serde_json::from_value::<NativeProgram>(raw.clone())
        .unwrap()
        .restore(saved.clone(), Duration::from_secs(1))
        .unwrap();
    assert_eq!(restored.checkpoint(), saved);
    for change in ["definition", "missing", "values"] {
        let mut bad = saved.clone();
        match change {
            "definition" => {
                bad.state
                    .persistence
                    .as_mut()
                    .unwrap()
                    .game_flow
                    .as_mut()
                    .unwrap()
                    .definition
                    .fields
                    .get_mut("health")
                    .unwrap()
                    .default = json!(999);
            }
            "missing" => bad.state.persistence.as_mut().unwrap().game_flow = None,
            _ => {
                bad.state
                    .persistence
                    .as_mut()
                    .unwrap()
                    .game_flow
                    .as_mut()
                    .unwrap()
                    .values
                    .insert("unknown".into(), json!(1));
            }
        }
        assert!(
            serde_json::from_value::<NativeProgram>(raw.clone())
                .unwrap()
                .restore(bad, Duration::from_secs(1))
                .is_err()
        );
    }
    let mut old = raw.clone();
    old.as_object_mut().unwrap().remove("game_flow");
    assert!(
        serde_json::from_value::<NativeProgram>(old)
            .unwrap()
            .restore(saved, Duration::from_secs(1))
            .is_err()
    );
}
#[test]
fn game_flow_source_and_transfer_strict_versions_fields_and_budgets() {
    for (key, value) in [
        ("version", json!("native-game-flow/2")),
        ("system", json!("game:missing")),
        ("fields", json!({})),
    ] {
        let mut raw = source("");
        raw["game_flow"][key] = value;
        assert!(
            serde_json::from_value::<NativeProgram>(raw)
                .map_or(true, |p| p.open(Duration::from_secs(1)).is_err())
        );
    }
    let mut e = open(source("ctx.requestGameFlow('scene:b','continue');"));
    e.step(0).unwrap();
    let transfer = e.persistence_requests()[0].game_flow.clone().unwrap();
    for change in ["schema", "signature", "missing", "unknown", "type"] {
        let mut bad = transfer.clone();
        match change {
            "schema" => bad.schema = "game:other".into(),
            "signature" => bad.signature = "0".repeat(64),
            "missing" => {
                bad.values.remove("name");
            }
            "unknown" => {
                bad.values.insert("unknown".into(), json!(0));
            }
            _ => {
                bad.values.insert("coins".into(), json!(false));
            }
        }
        let mut target = open(source(""));
        assert!(target.install_game_flow_transfer(&bad).is_err());
        assert_eq!(values(&target)["coins"], json!(0));
    }
    let mut raw = source("");
    raw["game_flow"]["fields"] = (0..257)
        .map(|i| {
            (
                format!("v{i}"),
                json!({"kind":"number","default":0,"carry_on_restart":false}),
            )
        })
        .collect::<serde_json::Map<_, _>>()
        .into();
    assert!(
        serde_json::from_value::<NativeProgram>(raw)
            .unwrap()
            .open(Duration::from_secs(1))
            .is_err()
    );
}
#[test]
fn game_flow_unselected_api_and_revision_are_unchanged() {
    let mut raw = source(
        "if(ctx.getGameState!==undefined||ctx.setGameState!==undefined||ctx.requestGameFlow!==undefined)throw Error('implicit selection');for(let i=0;i<16;i++)ctx.requestScene('scene:b');",
    );
    raw.as_object_mut().unwrap().remove("game_flow");
    let mut e = open(raw);
    e.step(0).unwrap();
    assert_eq!(e.persistence_requests().len(), 16);
    assert!(
        !serde_json::to_string(&e.checkpoint())
            .unwrap()
            .contains("game_flow")
    );
}
