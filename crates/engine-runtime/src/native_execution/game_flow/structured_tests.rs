use super::*;
use crate::admission::{ComponentSchemas, NativeProgram};
use serde_json::json;
use std::time::Duration;
fn definition() -> Value {
    json!({"version":"native-game-flow/2","schema":"game:structured/1","system":"game:owner","fields":{
 "inventory":{"shape":{"kind":"array","max_items":128,"items":{"kind":"record","fields":{"id":{"kind":"string","max_bytes":64},"quantity":{"kind":"number"},"equipped":{"kind":"boolean"}}}},"default":[],"carry_on_restart":true},
 "quests":{"shape":{"kind":"array","max_items":64,"items":{"kind":"record","fields":{"id":{"kind":"string","max_bytes":64},"done":{"kind":"boolean"},"goals":{"kind":"array","max_items":8,"items":{"kind":"number"}}}}},"default":[],"carry_on_restart":false},
 "temporary":{"shape":{"kind":"number"},"default":0,"carry_on_restart":false}}})
}
fn source(code: &str) -> Value {
    json!({"op":"open","input_actions":{},"project_revision":"a".repeat(64),"registry":{"schemaVersion":"native-registry/2","components":[],"prefabs":{}},"objects":[],"components":[],"modules":[{"id":"game:module","source":"scripts/progress.ts","code":format!("exports.owner={{onFixedUpdate(ctx){{{code}}}}};")}],"systems":[{"id":"game:owner","module":"game:module","export":"owner","writable":[]}],"seed":42,"persistence":"native-persistence-mailbox/2","game_flow":definition()})
}
fn open(v: Value) -> NativeExecution<ComponentSchemas> {
    serde_json::from_value::<NativeProgram>(v)
        .unwrap()
        .open(Duration::from_secs(1))
        .unwrap()
}
fn values(e: &NativeExecution<ComponentSchemas>) -> Value {
    json!(
        e.checkpoint()
            .state
            .persistence
            .unwrap()
            .game_flow
            .unwrap()
            .values
    )
}
fn workload() -> Value {
    json!({"inventory":(0..64).map(|i|json!({"id":format!("item:{i}"),"quantity":i+1,"equipped":i==0})).collect::<Vec<_>>(),"quests":(0..32).map(|i|json!({"id":format!("quest:{i}"),"done":i%2==0,"goals":[1,2,3,4]})).collect::<Vec<_>>(),"temporary":7})
}

#[test]
fn structured_progress_real_lists_copy_isolation_and_all_transfer_modes() {
    for mode in ["continue", "restart", "new_game"] {
        let data = workload();
        let mut e = open(source(&format!(
            "const s={data};ctx.setGameState(s);s.inventory[0].quantity=999;const copy=ctx.getGameState();copy.quests[0].goals[0]=999;if(ctx.getGameState().inventory[0].quantity!==1||ctx.getGameState().quests[0].goals[0]!==1)throw Error('alias');ctx.requestGameFlow('scene:b','{mode}');"
        )));
        e.step(0).unwrap();
        assert_eq!(values(&e), data);
        let t = e.persistence_requests()[0].game_flow.clone().unwrap();
        assert_eq!(t.version, TransferVersion::V2);
        let mut target = source("");
        target["game_flow"]["fields"]["temporary"]["default"] = json!(22);
        let mut target = open(target);
        target.install_game_flow_transfer(&t).unwrap();
        let expected = match mode {
            "continue" => data.clone(),
            "restart" => json!({"inventory":data["inventory"],"quests":[],"temporary":22}),
            _ => json!({"inventory":[],"quests":[],"temporary":22}),
        };
        assert_eq!(values(&target), expected);
        assert_eq!(target.tick(), 0);
    }
}
#[test]
fn structured_progress_invalid_guest_values_are_atomic() {
    for bad in [
        "s.inventory=[{id:'x',quantity:1,equipped:false,unknown:1}]",
        "s.inventory=[{id:'x',quantity:'1',equipped:false}]",
        "s.inventory=Array(129).fill({id:'x',quantity:1,equipped:false})",
        "s.inventory=[{id:'x'.repeat(65),quantity:1,equipped:false}]",
        "s.temporary=NaN",
        "s.temporary=9007199254740992",
        "s.temporary=null",
        "s.temporary=()=>0",
        "s.inventory=[s]",
        "s.inventory=Array(1)",
        "s.inventory.extra=1",
        "s.extra=1",
        "s[Symbol('x')]=1",
        "s.temporary=new (class Foreign {})()",
        "Object.setPrototypeOf(s,{})",
        "Object.defineProperty(s,'hidden',{value:1})",
    ] {
        let mut e = open(source(&format!(
            "const s=ctx.getGameState();{bad};let denied=false;try{{ctx.setGameState(s)}}catch(e){{denied=true}}if(!denied)throw Error('accepted invalid');if(ctx.getGameState().temporary!==0||ctx.getGameState().inventory.length)throw Error('polluted');"
        )));
        e.step(0).unwrap_or_else(|e| panic!("{bad}: {e:?}"));
        assert_eq!(
            values(&e),
            json!({"inventory":[],"quests":[],"temporary":0})
        );
        assert!(e.persistence_requests().is_empty());
    }
}
#[test]
fn structured_progress_exact_restore_failure_rollback_and_scope() {
    let raw = source(&format!("ctx.setGameState({});", workload()));
    let mut e = open(raw.clone());
    e.step(0).unwrap();
    let saved = e.checkpoint();
    let p = serde_json::from_value::<NativeProgram>(raw.clone()).unwrap();
    let restored = p.restore(saved.clone(), Duration::from_secs(1)).unwrap();
    assert_eq!(restored.checkpoint(), saved);
    for kind in ["default", "shape", "value", "missing"] {
        let mut bad = saved.clone();
        let f = bad
            .state
            .persistence
            .as_mut()
            .unwrap()
            .game_flow
            .as_mut()
            .unwrap();
        match kind {
            "default" => f.definition.fields.get_mut("temporary").unwrap().default = json!(99),
            "shape" => {
                f.definition.fields.get_mut("inventory").unwrap().shape = Some(Shape::Boolean)
            }
            "missing" => {
                f.values.remove("quests");
            }
            _ => f.values.get_mut("inventory").unwrap()[0]["unknown"] = json!(true),
        };
        assert!(
            serde_json::from_value::<NativeProgram>(raw.clone())
                .unwrap()
                .restore(bad, Duration::from_secs(1))
                .is_err()
        );
    }
    let mut bad = open(source(&format!(
        "ctx.setGameState({});ctx.requestGameFlow('scene:b','continue');throw Error('fail');",
        workload()
    )));
    let before = bad.checkpoint();
    assert!(bad.step(0).is_err());
    assert_eq!(bad.checkpoint(), before);
    assert!(bad.persistence_requests().is_empty());
    assert!(bad.step(0).is_err());
    let mut scoped = source("old=ctx.getGameState;");
    let code = scoped["modules"][0]["code"].as_str().unwrap().to_owned();
    scoped["modules"][0]["code"] = json!(format!(
        "let old;{code} exports.other={{onFixedUpdate(ctx){{let denied=false;try{{old()}}catch(e){{denied=e.code==='SDK_VIEW_EXPIRED'}}if(!denied)throw Error('stale view');}}}};"
    ));
    let mut other = scoped["systems"][0].clone();
    other["id"] = json!("game:other");
    other["export"] = json!("other");
    scoped["systems"].as_array_mut().unwrap().push(other);
    let mut scoped = open(scoped);
    scoped.step(0).unwrap();
    scoped.step(1).unwrap();
}
#[test]
fn structured_progress_schema_identity_and_original_scalar_bytes() {
    let mut e = open(source("ctx.requestGameFlow('scene:b','continue');"));
    e.step(0).unwrap();
    let t = e.persistence_requests()[0].game_flow.clone().unwrap();
    for bad in ["version", "schema", "signature", "unknown", "nested"] {
        let mut t = t.clone();
        match bad {
            "version" => t.version = TransferVersion::V1,
            "schema" => t.schema = "game:other".into(),
            "signature" => t.signature = "0".repeat(64),
            "nested" => {
                t.values.insert(
                    "inventory".into(),
                    json!([{"id":"x","quantity":true,"equipped":false}]),
                );
            }
            _ => {
                t.values.insert("unknown".into(), json!(0));
            }
        }
        let mut target = open(source(""));
        let before = values(&target);
        assert!(target.install_game_flow_transfer(&t).is_err());
        assert_eq!(values(&target), before);
    }
    let mut raw = source("");
    raw["game_flow"]["fields"]["inventory"]["shape"]["max_items"] = json!(127);
    assert!(open(raw).install_game_flow_transfer(&t).is_err());
    let old = json!({"version":"native-game-flow/1","schema":"game:old","system":"game:owner","fields":{"coins":{"kind":"number","default":0,"carry_on_restart":true}}});
    let d: Definition = serde_json::from_value(old.clone()).unwrap();
    d.validate().unwrap();
    assert_eq!(json!(d), old);
    use sha2::{Digest, Sha256};
    let old_signature = format!(
        "{:x}",
        Sha256::digest(
            serde_json::to_vec(&json!(["native-game-flow/1","game:old",{"coins":["number",true]}]))
                .unwrap()
        )
    );
    assert_eq!(d.signature(), old_signature);
    let mut old2 = old;
    old2["version"] = json!("native-game-flow/2");
    assert!(
        serde_json::from_value::<Definition>(old2)
            .unwrap()
            .validate()
            .is_err()
    );
}
#[test]
fn structured_progress_separate_budget_rejections() {
    let fields = |v: Value| {
        v.as_object()
            .unwrap()
            .iter()
            .map(|(k, v)| (k.clone(), v.clone()))
            .collect::<BTreeMap<_, _>>()
    };
    let elements =
        fields(json!({"a":vec![0;256],"b":vec![0;256],"c":vec![0;256],"d":vec![0;256],"e":[0]}));
    assert_eq!(
        structured::validate_values(&elements).unwrap_err().code,
        "SDK_GAME_FLOW_LIMIT"
    );
    let text = fields(
        json!({"a":"汉".repeat(2700),"b":"汉".repeat(2700),"c":"汉".repeat(2700),"d":"汉".repeat(2700),"e":"x".repeat(400)}),
    );
    assert_eq!(
        structured::validate_values(&text).unwrap_err().code,
        "SDK_GAME_FLOW_LIMIT"
    );
    let item = json!({"a":0,"b":0,"c":0,"d":0});
    let nodes = fields(
        json!({"a":vec![item.clone();256],"b":vec![item.clone();256],"c":vec![item.clone();256],"d":vec![item;256]}),
    );
    assert_eq!(
        structured::validate_values(&nodes).unwrap_err().code,
        "SDK_GAME_FLOW_LIMIT"
    );
    let item = (0..12)
        .map(|i| (format!("f{i}"), json!(0.12345678901234568)))
        .collect::<serde_json::Map<_, _>>();
    let bytes = fields(json!({"a":vec![item;256]}));
    structured::validate_values(&bytes).unwrap();
    assert_eq!(bounded(&bytes).unwrap_err().code, "SDK_GAME_FLOW_LIMIT");
    let mut deep = json!(0);
    for _ in 0..9 {
        deep = json!([deep]);
    }
    assert!(structured::validate_values(&fields(json!({"x":deep}))).is_err());
    let mut shape = json!({"kind":"number"});
    for _ in 0..8 {
        shape = json!({"kind":"array","max_items":1,"items":shape});
    }
    let shape: Shape = serde_json::from_value(shape).unwrap();
    assert!(shape.validate(1, &mut 0).is_err());
}
#[test]
fn structured_progress_permission_and_timeout_do_not_publish() {
    let mut raw = source(
        "let denied=false;try{ctx.getGameState()}catch(e){denied=e.code==='SDK_GAME_FLOW_PERMISSION'}if(ctx.systemId==='game:other'&&!denied)throw Error('permission');",
    );
    let mut other = raw["systems"][0].clone();
    other["id"] = json!("game:other");
    other["export"] = json!("other");
    let code = raw["modules"][0]["code"].as_str().unwrap().to_owned();
    raw["modules"][0]["code"] = json!(format!(
        "{code} exports.other={{onFixedUpdate(ctx){{let denied=false;try{{ctx.getGameState()}}catch(e){{denied=e.code==='SDK_GAME_FLOW_PERMISSION'}}if(!denied)throw Error('permission');}}}};"
    ));
    raw["systems"].as_array_mut().unwrap().push(other);
    let mut e = open(raw);
    let before = e.checkpoint();
    e.step(0).unwrap();
    assert_eq!(
        values(&e),
        json!(before.state.persistence.unwrap().game_flow.unwrap().values)
    );
    let raw = source(&format!(
        "ctx.setGameState({});ctx.requestGameFlow('scene:b','continue');while(true){{}}",
        workload()
    ));
    let mut e = serde_json::from_value::<NativeProgram>(raw)
        .unwrap()
        .open(Duration::from_millis(20))
        .unwrap();
    let before = e.checkpoint();
    assert!(e.step(0).is_err());
    assert_eq!(e.checkpoint(), before);
    assert!(e.persistence_requests().is_empty());
}

#[test]
fn structured_progress_budget_is_data_size_not_legacy_scalar_conversion_estimate() {
    let item = json!({"id":"item","count":1});
    let data = json!({"a":vec![item.clone();256],"b":vec![item.clone();256],"c":vec![item;256]});
    let shape = json!({"kind":"array","max_items":256,"items":{"kind":"record","fields":{"id":{"kind":"string","max_bytes":64},"count":{"kind":"number"}}}});
    let mut raw = source(&format!(
        "const s={data};ctx.setGameState(s);if(ctx.getGameState().c[255].count!==1)throw Error('value');"
    ));
    raw["game_flow"]["fields"] = ["a", "b", "c"]
        .into_iter()
        .map(|k| {
            (
                k.to_owned(),
                json!({"shape":shape,"default":[],"carry_on_restart":true}),
            )
        })
        .collect::<serde_json::Map<_, _>>()
        .into();
    let mut e = open(raw);
    e.step(0).unwrap();
    assert_eq!(values(&e), data);
}
