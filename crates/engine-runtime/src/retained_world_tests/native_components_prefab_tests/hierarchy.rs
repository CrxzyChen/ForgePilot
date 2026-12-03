use super::*;
use sha2::{Digest, Sha256};

#[test]
fn native_prefab_hierarchy_late_collision_keeps_only_accepted_object() {
    let child = format!("spawn:a/{:x}", Sha256::digest(b"source:other"));
    let code = format!(
        r#"
exports.create={{onFixedUpdate(ctx){{
 ctx.spawnTyped('{child}',{{}});
 try{{ctx.instantiatePrefab('asset:pair','spawn:a');}}
 catch(e){{if(e.code==='SDK_STRUCTURE_CONFLICT')return;}}
 throw Error('collision accepted');
}}}};
exports.inspect={{onFixedUpdate(ctx){{
 if(ctx.queryObjects().length!==1 || ctx.queryObjects()[0]!=='{child}')throw Error('partial instance');
 if(ctx.readObject('{child}').local.parent!==null)throw Error('partial metadata');
}}}};
"#
    );
    let mut host = execution(&code, true);
    host.step(0).unwrap();
    assert_eq!(host.checkpoint().object_metadata.unwrap().len(), 1);
}

fn document() -> Value {
    let mut doc = registry();
    doc["schemaVersion"] = json!("native-registry/2");
    let objects = doc["prefabs"]["asset:pair"]["objects"]
        .as_array_mut()
        .unwrap();
    objects[0]["state"] =
        json!({"name":"Root","parent":null,"enabled":false,"visible":true,"order":4});
    objects[1]["state"] =
        json!({"name":"Child","parent":"source:root","enabled":true,"visible":false,"order":8});
    objects.reverse(); // Source order is intentionally not parent-first.
    doc
}
fn execution(code: &str, metadata: bool) -> NativeExecution<ComponentSchemas> {
    let mut world = ResidentComponents::open_typed(vec![], vec![], schema(&document())).unwrap();
    if metadata {
        world = world.with_object_states(vec![]).unwrap();
    }
    let (modules, systems) = program(code);
    NativeExecution::open(world, modules, systems, Duration::from_secs(1)).unwrap()
}
const CODE: &str = r#"
function check(x){if(!x)throw Error('assertion');}
exports.create={onFixedUpdate(ctx){
 if(ctx.tick===0){
  const a=ctx.instantiatePrefab('asset:pair','spawn:a');
  const b=ctx.instantiatePrefab('asset:pair','spawn:b');
  ctx.setState({a,b});
  check(ctx.queryObjects().length===0);
  try{ctx.instantiatePrefab('asset:pair','spawn:a');throw Error('accepted collision');}
  catch(e){check(e.code==='SDK_STRUCTURE_CONFLICT');}
 } else if(ctx.tick===1){ctx.destroy('spawn:a');check(ctx.queryObjects().length===4);}
}};
exports.inspect={onFixedUpdate(ctx){
 check(ctx.queryObjects().length===(ctx.tick===0?4:2));
 const child=ctx.queryObjects().find(id=>id.startsWith('spawn:b/'));
 const r=ctx.readObject(child);
 check(r.local.parent==='spawn:b' && r.local.name==='Child' && r.local.order===8);
 check(r.local.enabled && !r.local.visible && !r.effective.enabled && !r.effective.visible);
 check(ctx.readObject('spawn:b').local.name==='Root');
}};
"#;

#[test]
fn native_prefab_hierarchy_instances_restore_and_delete_independently() {
    let mut host = execution(CODE, true);
    host.step(0).unwrap();
    let saved = host.checkpoint();
    assert_eq!(saved.object_metadata.as_ref().unwrap().len(), 4);
    let (modules, systems) = program(CODE);
    let mut restored = NativeExecution::open_checkpoint(
        saved,
        schema(&document()),
        modules,
        systems,
        Duration::from_secs(1),
    )
    .unwrap();
    host.step(1).unwrap();
    restored.step(1).unwrap();
    assert_eq!(host.checkpoint(), restored.checkpoint());
    assert_eq!(host.checkpoint().object_metadata.unwrap().len(), 2);
}

#[test]
fn native_prefab_hierarchy_failure_rolls_back_and_old_model_rejects() {
    let code = format!("{CODE}\nexports.inspect={{onFixedUpdate(){{throw Error('rollback');}}}};");
    let mut host = execution(&code, true);
    let before = host.checkpoint();
    assert_eq!(host.step(0).unwrap_err().code, "SDK_SYSTEM_FAILED");
    assert_eq!(host.checkpoint(), before);
    let mut legacy = execution(
        "exports.create={onFixedUpdate(ctx){try{ctx.instantiatePrefab('asset:pair','spawn:a');}catch(e){if(e.code==='SDK_OBJECT_STATE_UNAVAILABLE')return;}throw Error('model not rejected');}};exports.inspect={};",
        false,
    );
    legacy.step(0).unwrap();
    assert!(legacy.checkpoint().objects.is_empty());
}

#[test]
fn native_prefab_hierarchy_catalog_rejects_invalid_states() {
    for (parent, code) in [
        ("source:missing", "SDK_OBJECT_PARENT_MISSING"),
        ("source:other", "SDK_OBJECT_CYCLE"),
    ] {
        let mut doc = document();
        doc["prefabs"]["asset:pair"]["objects"][1]["state"]["parent"] = json!(parent);
        let error = ComponentSchemas::from_json(&serde_json::to_vec(&doc).unwrap()).unwrap_err();
        assert_eq!(error.code, code);
    }
    let mut partial = document();
    partial["prefabs"]["asset:pair"]["objects"][0]
        .as_object_mut()
        .unwrap()
        .remove("state");
    assert_eq!(
        ComponentSchemas::from_json(&serde_json::to_vec(&partial).unwrap())
            .unwrap_err()
            .code,
        "SDK_PREFAB_INVALID"
    );
    let mut old = document();
    old["schemaVersion"] = json!("native-registry/1");
    assert_eq!(
        ComponentSchemas::from_json(&serde_json::to_vec(&old).unwrap())
            .unwrap_err()
            .code,
        "SDK_PREFAB_INVALID"
    );
    let mut nonroot = document();
    nonroot["prefabs"]["asset:pair"]["root"] = json!("source:other");
    assert_eq!(
        ComponentSchemas::from_json(&serde_json::to_vec(&nonroot).unwrap())
            .unwrap_err()
            .code,
        "SDK_PREFAB_INVALID"
    );
}

#[test]
fn native_prefab_hierarchy_capacity_counts_objects_once() {
    let code = "exports.create={onFixedUpdate(ctx){for(let i=0;i<128;i++)ctx.instantiatePrefab('asset:pair','spawn:item'+i);try{ctx.instantiatePrefab('asset:pair','spawn:overflow');}catch(e){if(e.code==='SDK_STRUCTURE_LIMIT')return;}throw Error('limit');}};exports.inspect={onFixedUpdate(ctx){if(ctx.queryObjects().length!==256)throw Error('count');}};";
    let mut host = execution(code, true);
    host.step(0).unwrap();
    assert_eq!(host.checkpoint().object_metadata.unwrap().len(), 256);
}
