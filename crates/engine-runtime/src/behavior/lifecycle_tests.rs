use crate::{
    admission::ComponentSchemas,
    admission::NativeProgram,
    native_execution::{NativeCheckpoint, NativeExecution},
};
use serde_json::{Value, json};
use std::time::Duration;
fn source(code: &str) -> Value {
    json!({"op":"open","project_revision":"c".repeat(64),"input_actions":{},"seed":1,
    "registry":{"schemaVersion":"native-registry/2","components":[{"type":"game:counter","label":"Counter","fields":[{"name":"n","type":"number","default":0}]}],
    "prefabs":{"source:actor":{"root":"source:root","objects":[{"id":"source:root","state":{"name":"Actor","parent":null,"enabled":true,"visible":true,"order":0},"components":{"instance:state":{"component_type":"game:counter","value":{"n":0}}}}]}}},
    "objects":[],"components":[],"object_states":{},
    "modules":[{"id":"game:module","source":"scripts/game.ts","code":code}],
    "systems":[{"id":"game:control","module":"game:module","export":"control","object_namespace":"spawn","writable":[]},
    {"id":"game:actor","module":"game:module","export":"actor","object_namespace":"spawn","writable":[{"object":"spawn:a","component":"instance:state"},{"object":"spawn:b","component":"instance:state"}]}],
    "behaviors":{"version":"native-object-behavior/2","bindings":[{"system":"game:actor","object":"spawn:a","state":"instance:state"},{"system":"game:actor","object":"spawn:b","state":"instance:state"}]}})
}
fn open(raw: &Value, saved: Option<NativeCheckpoint>) -> NativeExecution<ComponentSchemas> {
    let p: NativeProgram = serde_json::from_value(raw.clone()).unwrap();
    if let Some(saved) = saved {
        p.restore(saved, Duration::from_secs(2))
    } else {
        p.open(Duration::from_secs(2))
    }
    .unwrap()
}
const HOOKS: &str = r#"
function event(ctx,hook){ctx.emit('game:life',{hook,object:ctx.behavior.object,generation:ctx.behavior.generation,retired:ctx.behavior.retired===true});}
let expired;
exports.actor={
 onInitialize(ctx){if(expired){let denied=false;try{expired.readInput('game:any')}catch(e){denied=e.code==='SDK_VIEW_EXPIRED'}if(!denied)throw Error('old callback scope');}expired=ctx;event(ctx,'init');ctx.writeField(ctx.behavior.object,'instance:state','/n',ctx.behavior.object==='spawn:a'?10:20);},
 onEnable(ctx){event(ctx,'enable');},onDisable(ctx){event(ctx,'disable');},onParentChanged(ctx){event(ctx,'parent');},onRestore(ctx){event(ctx,'restore');},
 onDestroy(ctx){if(ctx.writeField!==undefined||ctx.getState!==undefined||ctx.readInput!==undefined||ctx.behavior.state.n<10)throw Error('retirement authority');event(ctx,'destroy');},
 onFixedUpdate(ctx){const b=ctx.behavior;const n=ctx.readField(b.object,b.stateComponent,'/n');ctx.writeField(b.object,b.stateComponent,'/n',n+1);}
};
"#;
fn hooks(e: &crate::native_execution::TickReceipt) -> Vec<(String, String)> {
    e.state
        .pending_events
        .iter()
        .map(|e| {
            (
                e.payload["hook"].as_str().unwrap().into(),
                e.payload["object"].as_str().unwrap().into(),
            )
        })
        .collect()
}
#[test]
fn lifecycle_two_dynamic_instances_order_disable_reparent_retire_aba() {
    let raw = source(&format!(
        r#"{HOOKS}
exports.control={{onFixedUpdate(ctx){{
 if(ctx.tick===0){{ctx.instantiatePrefab('source:actor','spawn:a');ctx.instantiatePrefab('source:actor','spawn:b');}}
 if(ctx.tick===1)ctx.writeObjectState('spawn:b',{{...ctx.readObject('spawn:b').local,parent:'spawn:a'}});
 if(ctx.tick===2)ctx.writeObjectState('spawn:a',{{...ctx.readObject('spawn:a').local,enabled:false}});
 if(ctx.tick===3)ctx.writeObjectState('spawn:a',{{...ctx.readObject('spawn:a').local,enabled:true}});
 if(ctx.tick===4)ctx.destroy('spawn:a');
 if(ctx.tick===5)ctx.instantiatePrefab('source:actor','spawn:a');
}}}};"#
    ));
    let mut e = open(&raw, None);
    assert!(hooks(&e.step(0).unwrap()).is_empty());
    let h = hooks(&e.step(1).unwrap());
    assert_eq!(
        h,
        vec![
            ("init".into(), "spawn:a".into()),
            ("enable".into(), "spawn:a".into()),
            ("init".into(), "spawn:b".into()),
            ("enable".into(), "spawn:b".into())
        ]
    );
    let values = e.checkpoint().components;
    assert_eq!(values[0].1.value["n"], 11);
    assert_eq!(values[1].1.value["n"], 20);
    assert_eq!(
        hooks(&e.step(2).unwrap()),
        vec![("parent".into(), "spawn:b".into())]
    );
    assert_eq!(
        hooks(&e.step(3).unwrap()),
        vec![
            ("disable".into(), "spawn:b".into()),
            ("disable".into(), "spawn:a".into())
        ]
    );
    assert_eq!(
        hooks(&e.step(4).unwrap()),
        vec![
            ("enable".into(), "spawn:a".into()),
            ("enable".into(), "spawn:b".into())
        ]
    );
    assert_eq!(
        hooks(&e.step(5).unwrap()),
        vec![
            ("disable".into(), "spawn:b".into()),
            ("destroy".into(), "spawn:b".into()),
            ("disable".into(), "spawn:a".into()),
            ("destroy".into(), "spawn:a".into())
        ]
    );
    let again = e.step(6).unwrap();
    assert_eq!(
        hooks(&again),
        vec![
            ("init".into(), "spawn:a".into()),
            ("enable".into(), "spawn:a".into())
        ]
    );
    assert_eq!(again.state.pending_events[0].payload["generation"], 3);
    assert_eq!(e.work().module_compilations, 1);
}
#[test]
fn lifecycle_restore_preserves_initialized_and_pending_birth_without_replaying_effects() {
    let raw = source(&format!(
        "{HOOKS} exports.control={{onFixedUpdate(ctx){{if(ctx.tick===0){{ctx.instantiatePrefab('source:actor','spawn:a');ctx.instantiatePrefab('source:actor','spawn:b');}}}}}};"
    ));
    let mut e = open(&raw, None);
    e.step(0).unwrap();
    let unborn = e.checkpoint();
    let mut first = open(&raw, Some(unborn.clone()));
    assert_eq!(first.checkpoint(), unborn);
    assert_eq!(
        hooks(&first.step(1).unwrap())
            .iter()
            .filter(|(h, _)| h == "init")
            .count(),
        2
    );
    e.step(1).unwrap();
    let saved = e.checkpoint();
    let mut restored = open(&raw, Some(saved.clone()));
    assert_eq!(restored.checkpoint(), saved);
    let r = restored.step(2).unwrap();
    assert_eq!(
        hooks(&r),
        vec![
            ("restore".into(), "spawn:a".into()),
            ("restore".into(), "spawn:b".into())
        ]
    );
    assert!(hooks(&restored.step(3).unwrap()).is_empty());
    for mode in ["missing", "definition", "facts", "stages"] {
        let mut bad = saved.clone();
        match mode {
            "missing" => bad.state.behavior = None,
            "definition" => {
                bad.state.behavior.as_mut().unwrap().source.bindings[0].system =
                    "game:control".into()
            }
            "facts" => {
                bad.state
                    .behavior
                    .as_mut()
                    .unwrap()
                    .facts
                    .live
                    .get_mut("spawn:a")
                    .unwrap()
                    .generation = 99
            }
            _ => {
                bad.state.behavior.as_mut().unwrap().initialized.clear();
            }
        }
        assert!(
            serde_json::from_value::<NativeProgram>(raw.clone())
                .unwrap()
                .restore(bad, Duration::from_secs(1))
                .is_err(),
            "{mode}"
        );
    }
}
#[test]
fn lifecycle_permission_scope_failure_and_tick_rollback() {
    let raw = source(
        r#"exports.control={onFixedUpdate(ctx){if(ctx.tick===0){ctx.instantiatePrefab('source:actor','spawn:a');ctx.instantiatePrefab('source:actor','spawn:b');}}};
exports.actor={onInitialize(ctx){let denied=0;try{ctx.writeField(ctx.behavior.object==='spawn:a'?'spawn:b':'spawn:a','instance:state','/n',777)}catch(e){denied++;}try{ctx.destroy(ctx.behavior.object)}catch(e){denied++;}if(denied!==2)throw Error('instance permission');ctx.writeField(ctx.behavior.object,'instance:state','/n',42);throw Error('lifecycle failure');}};"#,
    );
    let mut e = open(&raw, None);
    e.step(0).unwrap();
    let before = e.checkpoint();
    let failed = e.step(1).unwrap_err();
    assert_eq!(failed.code, "SDK_SYSTEM_FAILED");
    assert!(failed.detail.contains("lifecycle failure"));
    assert_eq!(e.checkpoint(), before);
    assert!(e.step(1).is_err());
    let mut wrong = raw.clone();
    wrong["systems"][1]["writable"] = json!([]);
    assert!(
        serde_json::from_value::<NativeProgram>(wrong)
            .unwrap()
            .open(Duration::from_secs(1))
            .is_err()
    );
}
#[test]
fn lifecycle_scene_unload_uses_frozen_state_and_distinct_scene_generation() {
    let mut raw = source(&format!(
        r#"{HOOKS} exports.control={{onFixedUpdate(ctx){{if(ctx.tick===0||ctx.tick===3)ctx.scene.instantiate('source:actor','spawn:a');if(ctx.tick===2)ctx.scene.unload('spawn:a');}}}};"#
    ));
    raw["scene_composition"] =
        json!({"version":"native-scene-composition/1","definitions":["source:actor"]});
    let mut e = open(&raw, None);
    for tick in 0..5 {
        e.step(tick).unwrap();
    }
    let s = e.checkpoint().state.behavior.unwrap();
    assert_eq!(s.initialized["spawn:a"].generation, 2);
    assert_eq!(s.initialized["spawn:a"].scene, Some(("spawn:a".into(), 2)));
}
#[test]
fn lifecycle_shared_record_budget_rejects_before_tick_publication() {
    let mut raw = source(
        "exports.control={onFixedUpdate(ctx){for(let i=0;i<256;i++)ctx.instantiatePrefab('source:actor','spawn:o'+i);ctx.emit('game:extra',{});}};exports.actor={};",
    );
    raw["behaviors"]["bindings"]=(0..256).map(|i|json!({"system":"game:actor","object":format!("spawn:o{i}"),"state":"instance:state"})).collect::<Vec<_>>().into();
    raw["systems"][1]["writable"] = (0..256)
        .map(|i| json!({"object":format!("spawn:o{i}"),"component":"instance:state"}))
        .collect::<Vec<_>>()
        .into();
    let mut e = open(&raw, None);
    let before = e.checkpoint();
    assert_eq!(e.step(0).unwrap_err().code, "SDK_EVENT_LIMIT");
    assert_eq!(e.checkpoint(), before);
    raw["behaviors"]["bindings"]
        .as_array_mut()
        .unwrap()
        .push(json!({"system":"game:actor","object":"spawn:overflow","state":"instance:state"}));
    assert!(
        serde_json::from_value::<NativeProgram>(raw)
            .unwrap()
            .open(Duration::from_secs(1))
            .is_err()
    );
}

#[test]
fn lifecycle_cancelled_birth_and_retirement_failure_preserve_transactions() {
    let mut raw = source(
        "exports.control={onFixedUpdate(ctx){if(ctx.tick===0)ctx.instantiatePrefab('source:actor','spawn:a');}};exports.actor={onInitialize(){throw Error('cancelled init')},onDestroy(){throw Error('cancelled destroy')}};exports.remove={onFixedUpdate(ctx){if(ctx.tick===0)ctx.destroy('spawn:a')}};",
    );
    raw["systems"].as_array_mut().unwrap().push(json!({"id":"game:remove","module":"game:module","export":"remove","object_namespace":"spawn","writable":[]}));
    let mut e = open(&raw, None);
    e.step(0).unwrap();
    e.step(1).unwrap();
    assert!(
        e.checkpoint()
            .state
            .behavior
            .unwrap()
            .initialized
            .is_empty()
    );
    for handler in ["onDisable", "onDestroy"] {
        let raw = source(&format!(
            "exports.control={{onFixedUpdate(ctx){{if(ctx.tick===0)ctx.instantiatePrefab('source:actor','spawn:a');if(ctx.tick===2)ctx.destroy('spawn:a')}}}};exports.actor={{{handler}(ctx){{ctx.emit('game:rollback',{{}});throw Error('retire failed')}}}};"
        ));
        let mut e = open(&raw, None);
        for t in 0..3 {
            e.step(t).unwrap();
        }
        let prior = e.checkpoint();
        assert!(e.step(3).unwrap_err().detail.contains("retire failed"));
        assert_eq!(prior, e.checkpoint());
        assert!(e.step(3).is_err());
    }
}
#[test]
fn lifecycle_strict_versions_fields_state_and_restore_queue_budget() {
    for mode in [
        "version",
        "unknown",
        "null",
        "missing",
        "duplicate",
        "state_missing",
    ] {
        let mut raw = source("exports.control={};exports.actor={};");
        match mode {
            "version" => raw["behaviors"]["version"] = json!("native-object-behavior/99"),
            "unknown" => raw["behaviors"]["bindings"][0]["extra"] = json!(true),
            "null" => raw["behaviors"]["bindings"][0]["state"] = Value::Null,
            "missing" => {
                raw["behaviors"]["bindings"][0]
                    .as_object_mut()
                    .unwrap()
                    .remove("state");
            }
            "duplicate" => {
                raw["behaviors"]["bindings"][1] = raw["behaviors"]["bindings"][0].clone()
            }
            _ => {
                raw["objects"] = json!(["spawn:a"]);
                raw["object_states"] = json!({"spawn:a":{"name":"A","parent":null,"enabled":true,"visible":true,"order":0}});
            }
        }
        let result = serde_json::from_value::<NativeProgram>(raw);
        assert!(
            result.is_err() || result.unwrap().open(Duration::from_secs(1)).is_err(),
            "{mode}"
        );
    }
    let mut old = source("exports.control={};exports.actor={};");
    old["behaviors"] = json!({"version":"native-object-behavior/1","bindings":[{"system":"game:actor","object":"spawn:a","state":null}]});
    assert!(serde_json::from_value::<NativeProgram>(old).is_err());
    let raw = source(
        "exports.control={onFixedUpdate(ctx){if(ctx.tick===0)ctx.instantiatePrefab('source:actor','spawn:a')}};exports.actor={};",
    );
    let mut e = open(&raw, None);
    e.step(0).unwrap();
    let mut saved = e.checkpoint();
    saved.state.pending_events = (0..256)
        .map(|_| crate::native_execution::state::NativeEvent {
            kind: "game:test".into(),
            source_system: "game:control".into(),
            payload: json!({}),
        })
        .collect();
    assert!(
        serde_json::from_value::<NativeProgram>(raw)
            .unwrap()
            .restore(saved, Duration::from_secs(1))
            .is_err()
    );
}
#[test]
fn lifecycle_physical_save_and_both_restore_assemblies_keep_instance_stages() {
    use crate::{
        execution::WorldRuntime,
        native_execution::UntrustedNativePhysicsCheckpoint,
        persistence::{RestorePoint, SaveCapture},
    };
    let selected = source(
        "exports.control={onFixedUpdate(ctx){if(ctx.tick===0){ctx.instantiatePrefab('source:actor','spawn:a');ctx.instantiatePrefab('source:actor','spawn:b')}}};exports.actor={onInitialize(ctx){ctx.writeField(ctx.behavior.object,'instance:state','/n',10)},onRestore(ctx){ctx.writeField(ctx.behavior.object,'instance:state','/n',20)},onFixedUpdate(ctx){const b=ctx.behavior;ctx.writeField(b.object,b.stateComponent,'/n',Number(ctx.readField(b.object,b.stateComponent,'/n'))+1)}};",
    );
    let mut raw: Value = serde_json::from_str(include_str!(
        "../../../../fixtures/engine/runtime/physics-source.json"
    ))
    .unwrap();
    raw["registry"]["schemaVersion"] = json!("native-registry/2");
    raw["registry"]["prefabs"] = selected["registry"]["prefabs"].clone();
    raw["registry"]["components"]
        .as_array_mut()
        .unwrap()
        .push(selected["registry"]["components"][0].clone());
    for key in ["modules", "systems", "behaviors"] {
        raw[key] = selected[key].clone();
    }
    let mut live = WorldRuntime::open(
        serde_json::from_value(raw.clone()).unwrap(),
        None,
        Duration::from_secs(2),
    )
    .unwrap();
    live.advance(&[]).unwrap();
    live.advance(&[]).unwrap();
    let capture = |w: &WorldRuntime| {
        let SaveCapture::Physics(saved) = w.capture_save(None).unwrap() else {
            panic!("physical capture")
        };
        UntrustedNativePhysicsCheckpoint::read(saved.encode_untrusted().unwrap().as_slice())
            .unwrap()
    };
    let mut independent = live
        .restore_physics_observed(capture(&live), Duration::from_secs(2), |_| {})
        .unwrap();
    let mut admitted = WorldRuntime::open(
        serde_json::from_value(raw).unwrap(),
        Some(RestorePoint::Physics(capture(&live))),
        Duration::from_secs(2),
    )
    .unwrap();
    assert_eq!(
        independent.diagnostic_checkpoint(),
        admitted.diagnostic_checkpoint()
    );
    for _ in 0..2 {
        assert_eq!(
            independent.advance(&[]).unwrap(),
            admitted.advance(&[]).unwrap()
        );
    }
    let saved = admitted.diagnostic_checkpoint();
    assert_eq!(saved.state.behavior.unwrap().initialized.len(), 2);
    assert!(
        saved
            .components
            .iter()
            .filter(|(k, _)| k.component == "instance:state")
            .all(|(_, v)| v.value["n"] == 22)
    );
}

#[test]
fn lifecycle_initial_disabled_hierarchy_initializes_parent_first_then_events_before_fixed() {
    let mut raw = source(
        "function mark(c,h){c.emit('game:life',{hook:h,object:c.behavior.object})}exports.control={onFixedUpdate(c){c.emit('game:pulse',{});if(c.tick===1)c.writeObjectState('spawn:b',{...c.readObject('spawn:b').local,enabled:true})}};exports.actor={onInitialize(c){mark(c,'init')},onEnable(c){mark(c,'enable')},onEvent(e,c){if(e.type==='game:pulse')mark(c,'event')},onFixedUpdate(c){mark(c,'fixed')}};",
    );
    raw["objects"] = json!(["spawn:a", "spawn:b"]);
    raw["object_states"] = json!({"spawn:a":{"name":"A","parent":"spawn:b","enabled":true,"visible":false,"order":0},"spawn:b":{"name":"B","parent":null,"enabled":false,"visible":false,"order":0}});
    raw["components"]=["spawn:a","spawn:b"].map(|o|json!([{"object":o,"component":"instance:state"},{"component_type":"game:counter","value":{"n":0}}])).into();
    let life = |r: crate::native_execution::TickReceipt| {
        r.state
            .pending_events
            .into_iter()
            .filter(|e| e.kind == "game:life")
            .map(|e| {
                (
                    e.payload["hook"].as_str().unwrap().to_owned(),
                    e.payload["object"].as_str().unwrap().to_owned(),
                )
            })
            .collect::<Vec<_>>()
    };
    let mut e = open(&raw, None);
    assert_eq!(
        life(e.step(0).unwrap()),
        vec![
            ("init".into(), "spawn:b".into()),
            ("init".into(), "spawn:a".into())
        ]
    );
    assert!(life(e.step(1).unwrap()).is_empty());
    assert_eq!(
        life(e.step(2).unwrap()),
        vec![
            ("enable".into(), "spawn:b".into()),
            ("enable".into(), "spawn:a".into()),
            ("event".into(), "spawn:a".into()),
            ("event".into(), "spawn:b".into()),
            ("fixed".into(), "spawn:a".into()),
            ("fixed".into(), "spawn:b".into())
        ]
    );
}
#[test]
fn lifecycle_retired_snapshot_limit_and_synchronous_callbacks_fail_closed() {
    let mut raw = source(
        "exports.control={onFixedUpdate(c){if(c.tick===0)c.instantiatePrefab('source:actor','spawn:a');if(c.tick===2)c.destroy('spawn:a')}};exports.actor={};",
    );
    raw["registry"]["components"][0]["fields"]
        .as_array_mut()
        .unwrap()
        .push(json!({"name":"blob","type":"string","default":""}));
    raw["registry"]["prefabs"]["source:actor"]["objects"][0]["components"]["instance:state"]["value"]
        ["blob"] = json!("");
    let mut e = open(&raw, None);
    e.step(0).unwrap();
    e.step(1).unwrap();
    e.step(2).unwrap();
    let mut saved = e.checkpoint();
    // Guest values already have a stricter conservative charge. Exercise the
    // encoded retirement boundary on the untrusted restore route as well.
    saved.state.behavior.as_mut().unwrap().facts.pending[0].retired_state.as_mut().unwrap()["blob"]=json!("x".repeat(70_000));
    let failed=serde_json::from_value::<NativeProgram>(raw).unwrap().restore(saved,Duration::from_secs(1)).err().unwrap();
    assert_eq!(failed.code,"SDK_OBJECT_LIFETIME_LIMIT");
    for result in ["1", "Promise.resolve()"] {
        let raw = source(&format!(
            "exports.control={{onFixedUpdate(c){{if(c.tick===0)c.instantiatePrefab('source:actor','spawn:a')}}}};exports.actor={{onInitialize(){{return {result}}}}};"
        ));
        let mut e = open(&raw, None);
        e.step(0).unwrap();
        let saved = e.checkpoint();
        assert!(e.step(1).is_err());
        assert_eq!(e.checkpoint(), saved);
    }
}
