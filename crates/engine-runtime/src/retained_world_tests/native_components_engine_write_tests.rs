use crate::native_components::*;
use crate::native_object_graph::ObjectState;
use serde_json::Value;
use serde_json::json;
use std::collections::BTreeSet;
use std::rc::Rc;
#[derive(Debug)]
struct Schema;
impl ComponentValidator for Schema {
    fn schema_revision(&self) -> &str {
        "fixture:engine-write/1"
    }
    fn validate_typed(
        &self,
        key: &ComponentKey,
        kind: Option<&str>,
        value: &Value,
    ) -> Result<(), String> {
        if kind.is_some_and(|kind| kind != "fixture:owned") {
            return Err("Unknown fixture component type".into());
        }
        self.validate(key, value)
    }
    fn validate(&self, _: &ComponentKey, value: &Value) -> Result<(), String> {
        if value["n"].as_u64().is_some_and(|n| n <= 10) {
            Ok(())
        } else {
            Err("bounded n required".into())
        }
    }
}
fn key(child: bool) -> ComponentKey {
    ComponentKey {
        object: if child {
            "fixture:child"
        } else {
            "fixture:root"
        }
        .into(),
        component: "fixture:value".into(),
    }
}
fn state(child: bool) -> ObjectState {
    ObjectState {
        name: "Body".into(),
        parent: child.then(|| key(false).object),
        enabled: true,
        visible: true,
        order: 0,
    }
}
fn world(owned: bool) -> ResidentComponents<Schema> {
    let world = ResidentComponents::open(
        vec![(key(false), json!({"n":0})), (key(true), json!({"n":0}))],
        Schema,
    )
    .unwrap()
    .with_object_states(
        [false, true]
            .into_iter()
            .map(|child| (key(child).object, state(child)))
            .collect(),
    )
    .unwrap();
    if owned {
        world.with_engine_owned([key(true)].into()).unwrap()
    } else {
        world
    }
}

fn restore_program() -> (
    Vec<crate::native_execution::NativeModule>,
    Vec<crate::native_execution::NativeSystem>,
) {
    use crate::native_execution::{NativeModule, NativeSystem};
    (vec![NativeModule { id:"fixture:restore-module".into(),source:"scripts/restore.ts".into(),code:r"
        module.exports.update={onFixedUpdate(ctx){
            let denied=false;
            try{ctx.writeField('fixture:child','fixture:value','/n',8)}catch(e){denied=e.code==='SDK_ENGINE_WRITE_DENIED'}
            if(!denied || ctx.readField('fixture:child','fixture:value','/n')!==0)throw Error('lost ownership');
            ctx.writeField('fixture:root','fixture:value','/n',ctx.tick+1);
            ctx.setState((ctx.getState()||0)+1);ctx.randomU32();ctx.emit('fixture:event',{tick:ctx.tick});
        }};".into() }],vec![NativeSystem { id:"fixture:restore-system".into(),module:"fixture:restore-module".into(),export:"update".into(),
            writable:Rc::new([key(false),key(true)].into()),object_namespace:Some("fixture".into()) }])
}
#[test]
fn engine_owned_checkpoint_restores_all_models_and_continues() {
    use crate::native_execution::{NativeCheckpoint, NativeExecution};
    use std::time::Duration;
    for version in 3..=7 {
        let mut source = if version == 3 {
            ResidentComponents::open(
                vec![(key(false), json!({"n":0})), (key(true), json!({"n":0}))],
                Schema,
            )
            .unwrap()
        } else {
            world(false)
        };
        if version == 5 {
            source = source.with_spatial_index2d().unwrap();
        }
        if version >= 6 {
            source = source.with_transforms3d().unwrap();
        }
        if version == 7 {
            source = source.with_spatial_index3d().unwrap();
        }
        source = source.with_engine_owned([key(true)].into()).unwrap();
        let (modules, systems) = restore_program();
        let mut original =
            NativeExecution::open_seeded(source, modules, systems, Duration::from_secs(1), 42)
                .unwrap();
        original.step(0).unwrap();
        let saved = original.checkpoint();
        assert_eq!(saved.version, version);
        let bytes = serde_json::to_vec(&saved).unwrap();
        let decoded = NativeCheckpoint::read_json(bytes.as_slice()).unwrap();
        let (modules, systems) = restore_program();
        let mut restored = NativeExecution::open_checkpoint_with_engine_owned(
            decoded,
            Schema,
            modules,
            systems,
            Duration::from_secs(1),
            [key(true)].into(),
        )
        .unwrap();
        assert_eq!(restored.checkpoint(), saved);
        for tick in 1..5 {
            assert_eq!(original.step(tick).unwrap(), restored.step(tick).unwrap());
            assert_eq!(original.checkpoint(), restored.checkpoint());
        }
    }
}
#[test]
fn ownership_restore_rejects_changed_source_missing_records_and_checkpoint_policy_injection() {
    use crate::native_execution::{NativeCheckpoint, NativeExecution};
    use std::time::Duration;
    let (modules, systems) = restore_program();
    let host =
        NativeExecution::open_seeded(world(true), modules, systems, Duration::from_secs(1), 42)
            .unwrap();
    let saved = host.checkpoint();
    for policy in [BTreeSet::new(), [key(false)].into()] {
        let (modules, systems) = restore_program();
        assert_eq!(
            NativeExecution::open_checkpoint_with_engine_owned(
                saved.clone(),
                Schema,
                modules,
                systems,
                Duration::from_secs(1),
                policy
            )
            .unwrap_err()
            .code,
            "SDK_REVISION_CONFLICT"
        );
    }
    let mut missing = saved.clone();
    missing
        .components
        .retain(|(key, _)| key.object != "fixture:child");
    let (modules, systems) = restore_program();
    assert_eq!(
        NativeExecution::open_checkpoint_with_engine_owned(
            missing,
            Schema,
            modules,
            systems,
            Duration::from_secs(1),
            [key(true)].into()
        )
        .unwrap_err()
        .code,
        "SDK_ENGINE_OWNERSHIP_INVALID"
    );
    let mut forged = serde_json::to_value(&saved).unwrap();
    forged["engine_owned"] = json!([]);
    assert_eq!(
        NativeCheckpoint::read_json(serde_json::to_vec(&forged).unwrap().as_slice())
            .unwrap_err()
            .code,
        "SDK_CHECKPOINT_INVALID"
    );
    assert_eq!(host.checkpoint(), saved);
    let plain =
        NativeExecution::open_seeded(world(false), vec![], vec![], Duration::from_secs(1), 42)
            .unwrap();
    let saved = plain.checkpoint();
    let restored = NativeExecution::open_checkpoint_with_engine_owned(
        saved.clone(),
        Schema,
        vec![],
        vec![],
        Duration::from_secs(1),
        BTreeSet::new(),
    )
    .unwrap();
    assert_eq!(restored.checkpoint(), saved);
}

#[test]
fn quickjs_guest_reads_owned_components_but_cannot_write_or_restore_without_policy() {
    use crate::native_execution::{NativeExecution, NativeModule, NativeSystem};
    use std::time::Duration;
    let program = || {
        (vec![NativeModule {
        id:"fixture:module".into(),source:"scripts/main.ts".into(),
        code:r"module.exports.update={onFixedUpdate(ctx){
            if(ctx.readField('fixture:child','fixture:value','/n')!==0)throw Error('read');
            let denied=false;
            try{ctx.writeField('fixture:child','fixture:value','/n',8)}catch(e){denied=e.code==='SDK_ENGINE_WRITE_DENIED'}
            if(!denied)throw Error('ownership bypass');
            ctx.writeField('fixture:root','fixture:value','/n',1);
        }};".into(),
    }],vec![NativeSystem { id:"fixture:system".into(),module:"fixture:module".into(),export:"update".into(),
        writable:Rc::new([key(false),key(true)].into()),object_namespace:Some("fixture".into()) }])
    };
    let (modules, systems) = program();
    let mut host =
        NativeExecution::open_seeded(world(true), modules, systems, Duration::from_millis(100), 7)
            .unwrap();
    let receipt = host.step(0).unwrap();
    assert_eq!(receipt.world.components.len(), 1);
    assert_eq!(receipt.world.components[0].0, key(false));
    let (modules, systems) = program();
    assert_eq!(
        NativeExecution::open_checkpoint(
            host.checkpoint(),
            Schema,
            modules,
            systems,
            Duration::from_millis(100)
        )
        .unwrap_err()
        .code,
        "SDK_REVISION_CONFLICT"
    );
}
