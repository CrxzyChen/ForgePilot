use crate::{
    native_components::ResidentComponents,
    native_execution::{NativeExecution, NativeModule, NativeSystem},
    native_schema::ComponentSchemas,
};
use serde_json::{Value, json};
use std::{collections::BTreeSet, rc::Rc, time::Duration};

fn registry() -> Value {
    json!({"schemaVersion":"native-registry/1","components":[{"type":"fixture:counter","label":"Counter","fields":[{"name":"n","type":"number","default":0}]}],"prefabs":{"asset:pair":{"root":"source:root","objects":[{"id":"source:root","components":{"instance:counter":{"component_type":"fixture:counter","value":{"n":1}}}},{"id":"source:other","components":{"instance:counter":{"component_type":"fixture:counter","value":{"n":2}}}}]}}})
}
fn schema(value: &Value) -> ComponentSchemas {
    ComponentSchemas::from_json(&serde_json::to_vec(value).unwrap()).unwrap()
}
fn program(code: &str) -> (Vec<NativeModule>, Vec<NativeSystem>) {
    (
        vec![NativeModule {
            id: "fixture:module".into(),
            source: "scripts/prefab.ts".into(),
            code: code.into(),
        }],
        vec![
            NativeSystem {
                id: "fixture:create".into(),
                module: "fixture:module".into(),
                export: "create".into(),
                writable: Rc::new(BTreeSet::new()),
                object_namespace: Some("spawn".into()),
            },
            NativeSystem {
                id: "fixture:inspect".into(),
                module: "fixture:module".into(),
                export: "inspect".into(),
                writable: Rc::new(BTreeSet::new()),
                object_namespace: Some("spawn".into()),
            },
        ],
    )
}
fn open(code: &str) -> NativeExecution<ComponentSchemas> {
    let (modules, systems) = program(code);
    NativeExecution::open(
        ResidentComponents::open_typed(vec![], vec![], schema(&registry())).unwrap(),
        modules,
        systems,
        Duration::from_secs(1),
    )
    .unwrap()
}
const GOOD: &str = r#"
function check(x){if(!x)throw Error('assertion');}
function rejects(f,code){try{f();}catch(e){check(e.code===code);return;}throw Error('expected '+code);}
let stale;
exports.create={onFixedUpdate(ctx){
 if(ctx.tick!==0)return;
 stale=ctx.instantiatePrefab;
 rejects(()=>ctx.instantiatePrefab('asset:pair','invalid'),'SDK_ID_INVALID');
 rejects(()=>ctx.instantiatePrefab('asset:missing','spawn:no'),'SDK_PREFAB_MISSING');
 rejects(()=>ctx.instantiatePrefab('asset:pair','other:no'),'SDK_STRUCTURE_DENIED');
 const map=ctx.instantiatePrefab('asset:pair','spawn:a');
 check(map['source:root']==='spawn:a');check(map['source:other'].startsWith('spawn:a/'));
 check(ctx.queryObjects().length===0);
 map['source:root']='other:tampered';
 rejects(()=>ctx.instantiatePrefab('asset:pair','spawn:a'),'SDK_STRUCTURE_CONFLICT');
 ctx.instantiatePrefab('asset:pair','spawn:b');
}};
exports.inspect={onFixedUpdate(ctx){
 if(stale)rejects(()=>stale('asset:pair','spawn:stale'),'SDK_VIEW_EXPIRED');
 check(ctx.queryObjects().length===4);
 check(ctx.readField('spawn:b','instance:counter','/n')===1);
 ctx.writeField('spawn:a','instance:counter','/n',7);
}};
"#;

#[test]
fn native_prefab_instances_are_atomic_independent_and_revision_bound() {
    let mut host = open(GOOD);
    host.step(0).unwrap();
    let saved = host.checkpoint();
    assert_eq!(saved.objects.len(), 4);
    assert_eq!(
        saved
            .components
            .iter()
            .find(|(k, _)| k.object == "spawn:a")
            .unwrap()
            .1
            .value["n"],
        7
    );
    let (modules, systems) = program(GOOD);
    let mut restored = NativeExecution::open_checkpoint(
        saved.clone(),
        schema(&registry()),
        modules,
        systems,
        Duration::from_secs(1),
    )
    .unwrap();
    host.step(1).unwrap();
    restored.step(1).unwrap();
    assert_eq!(host.checkpoint(), restored.checkpoint());
    let mut changed = registry();
    changed["prefabs"]["asset:pair"]["objects"][0]["components"]["instance:counter"]["value"]["n"] =
        json!(9);
    let (modules, systems) = program(GOOD);
    assert_eq!(
        NativeExecution::open_checkpoint(
            saved,
            schema(&changed),
            modules,
            systems,
            Duration::from_secs(1)
        )
        .unwrap_err()
        .code,
        "SDK_REVISION_CONFLICT"
    );
}
#[test]
fn native_prefab_failure_rolls_back_entire_instance_group() {
    let code = r#"exports.create={onFixedUpdate(ctx){ctx.instantiatePrefab('asset:pair','spawn:a');ctx.setState(7);ctx.randomU32();}};exports.inspect={onFixedUpdate(ctx){throw Error('rollback')}};"#;
    let mut host = open(code);
    let before = host.checkpoint();
    assert!(host.step(0).is_err());
    assert_eq!(host.checkpoint(), before);
}

#[test]
fn native_prefab_capacity_rejection_preserves_accepted_queue() {
    let code = r#"exports.create={onFixedUpdate(ctx){for(let i=0;i<128;i++)ctx.instantiatePrefab('asset:pair','spawn:p'+i);try{ctx.instantiatePrefab('asset:pair','spawn:overflow');throw Error('missing rejection')}catch(e){if(e.code!=='SDK_STRUCTURE_LIMIT')throw e;}if(ctx.queryObjects().length!==0)throw Error('early visibility');}};exports.inspect={onFixedUpdate(ctx){if(ctx.queryObjects().length!==256)throw Error('partial queue')}};"#;
    let mut host = open(code);
    host.step(0).unwrap();
    assert_eq!(host.checkpoint().objects.len(), 256);
}

#[test]
fn native_prefab_late_collision_does_not_queue_earlier_objects() {
    use sha2::{Digest, Sha256};
    let child = format!("spawn:c/{:x}", Sha256::digest(b"source:other"));
    let code = format!(
        r#"exports.create={{onFixedUpdate(ctx){{ctx.spawnTyped('{child}',{{}});try{{ctx.instantiatePrefab('asset:pair','spawn:c');throw Error('missing rejection')}}catch(e){{if(e.code!=='SDK_STRUCTURE_CONFLICT')throw e;}}}}}};exports.inspect={{onFixedUpdate(ctx){{const objects=ctx.queryObjects();if(objects.length!==1||objects[0]!=='{child}')throw Error('partial prefab');}}}};"#
    );
    let mut host = open(&code);
    host.step(0).unwrap();
    assert_eq!(host.checkpoint().objects, vec![child]);
}

#[test]
fn component_enabled_prefab_state_and_late_failure_rollback() {
    let mut doc = registry();
    let components = doc["prefabs"]["asset:pair"]["objects"][0]["components"]
        .as_object_mut()
        .unwrap();
    let component = components.keys().next().unwrap().clone();
    components.get_mut(&component).unwrap()["enabled"] = json!(false);
    let code = format!(
        r#"
exports.create={{onFixedUpdate(ctx){{
 if(ctx.tick===0)ctx.instantiatePrefab('asset:pair','spawn:a');
 if(ctx.tick===1)ctx.setComponentEnabled('spawn:a','{component}',true);
}}}};
exports.inspect={{onFixedUpdate(ctx){{
 if(ctx.tick===0 && ctx.readComponentEnabled('spawn:a','{component}')!==false)throw Error('prefab flag lost');
 if(ctx.tick===1){{if(ctx.readComponentEnabled('spawn:a','{component}')!==true)throw Error('not visible');throw Error('late failure');}}
}}}};
"#
    );
    let (modules, systems) = program(&code);
    let mut host = NativeExecution::open(
        ResidentComponents::open_typed(vec![], vec![], schema(&doc)).unwrap(),
        modules,
        systems,
        Duration::from_secs(1),
    )
    .unwrap();
    host.step(0).unwrap();
    let before = host.checkpoint();
    assert!(host.step(1).is_err());
    assert_eq!(host.checkpoint(), before);
}

mod hierarchy;
