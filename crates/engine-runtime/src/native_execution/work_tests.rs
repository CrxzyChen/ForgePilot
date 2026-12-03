use super::*;
use serde_json::json;

#[derive(Debug)]
struct Schema;
impl ComponentValidator for Schema {
    fn schema_revision(&self) -> &str {
        "work-fixture/1"
    }
    fn validate(&self, _: &ComponentKey, value: &Value) -> Result<(), String> {
        if value.get("n").and_then(Value::as_u64).is_some() {
            Ok(())
        } else {
            Err("nonnegative integer n".into())
        }
    }
}
fn execution(code: &str) -> NativeExecution<Schema> {
    let key = ComponentKey {
        object: "fixture:object".into(),
        component: "instance:state".into(),
    };
    let mut value = serde_json::Map::from_iter((0..128).map(|i| (format!("f{i}"), json!(i))));
    value.insert("n".into(), json!(0));
    NativeExecution::open(
        ResidentComponents::open(vec![(key.clone(), Value::Object(value))], Schema).unwrap(),
        vec![NativeModule {
            id: "fixture:module".into(),
            source: "scripts/work.ts".into(),
            code: code.into(),
        }],
        vec![NativeSystem {
            id: "fixture:system".into(),
            module: "fixture:module".into(),
            export: "update".into(),
            writable: Rc::new([key].into()),
            object_namespace: None,
        }],
        Duration::from_secs(1),
    )
    .unwrap()
}
#[test]
fn runtime_work_counts_selected_conversion_once_without_full_world_read_or_hidden_module_state() {
    let mut host = execution(
        r"module.exports.update={onFixedUpdate(ctx){
        const view=ctx.readView('fixture:object','instance:state');
        if(ctx.readField('fixture:object','instance:state','/f127')!==127)throw Error('read');
        if(view.read('/n')!==ctx.tick)throw Error('view');
        const n=ctx.readBatch([{object:'fixture:object',component:'instance:state',pointer:'/n'}])[0];
        ctx.writeBatch([{object:'fixture:object',component:'instance:state',pointer:'/n',value:n+1},
                        {object:'fixture:object',component:'instance:state',pointer:'/f0',value:1}]);
    }};",
    );
    let before = host.world_work();
    for tick in 0..600 {
        host.step(tick).unwrap();
    }
    let after = host.world_work();
    assert_eq!(
        after.converted_value_nodes - before.converted_value_nodes,
        3 * 600
    );
    assert_eq!(
        after.converted_value_charge_bytes - before.converted_value_charge_bytes,
        32 * 3 * 600
    );
    assert_eq!(
        after.staged_component_clones - before.staged_component_clones,
        600
    );
    assert_eq!(
        after.candidate_validations - before.candidate_validations,
        600
    );
    assert_eq!(
        after.staged_component_charge_bytes,
        after.candidate_charge_bytes
    );
    assert_eq!(after.full_world_snapshots, before.full_world_snapshots);
    assert_eq!(
        after.full_world_snapshot_charge_bytes,
        before.full_world_snapshot_charge_bytes
    );
    assert_eq!(host.work().module_compilations, 1);
    assert!(!after.overflowed);
    let checkpoint = host.checkpoint();
    assert_eq!(checkpoint.components[0].1.value["n"], 600);
    assert_eq!(
        host.world_work().full_world_snapshots,
        after.full_world_snapshots + 1
    );
    assert!(
        !serde_json::to_value(checkpoint)
            .unwrap()
            .as_object()
            .unwrap()
            .contains_key("world_work")
    );

    let mut root = execution(
        r"module.exports.update={onFixedUpdate(ctx){
        const value=ctx.readField('fixture:object','instance:state','');
        if(Object.keys(value).length!==129)throw Error('root');
    }};",
    );
    root.step(0).unwrap();
    let root_work = root.world_work();
    assert_eq!(root_work.converted_value_nodes, 130);
    assert!(root_work.converted_value_charge_bytes > 32 * 129);
    assert_eq!(root_work.staged_component_clones, 0);
    assert_eq!(root_work.full_world_snapshots, 0);
}
#[test]
fn runtime_work_preserves_failed_candidate_and_conversion_cost_after_authoritative_rollback() {
    let mut host = execution(
        r"module.exports.update={onFixedUpdate(ctx){
        const n=ctx.readField('fixture:object','instance:state','/n');
        ctx.writeField('fixture:object','instance:state','/n',n+1);
        ctx.writeField('fixture:object','instance:state','/n',-1);
    }};",
    );
    let checkpoint = host.checkpoint();
    assert_eq!(host.step(0).unwrap_err().code, "SDK_SYSTEM_FAILED");
    let work = host.world_work();
    assert_eq!(work.converted_value_nodes, 1);
    assert_eq!(work.staged_component_clones, 2);
    assert_eq!(work.candidate_validations, 2);
    assert_eq!(host.checkpoint(), checkpoint);
    assert_eq!(host.step(0).unwrap_err().code, "SDK_SESSION_FAILED");
    assert_eq!(
        host.world_work().candidate_validations,
        work.candidate_validations
    );
}
