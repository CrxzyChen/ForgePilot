use ai_game_world::native_schema::*;
use serde_json::Value;
use serde_json::json;

fn load(document: &Value) -> Result<ComponentSchemas, SchemaError> {
    ComponentSchemas::from_json(&serde_json::to_vec(document).unwrap())
}

fn typed_registry() -> ComponentSchemas {
    load(&json!({"schemaVersion":"2.0.0-alpha.1","components":[{"type":"fixture:counter","label":"Counter","fields":[{"name":"n","type":"number","default":0}]}]})).unwrap()
}

fn typed_program(
    fail: bool,
) -> (
    Vec<crate::native_execution::NativeModule>,
    Vec<crate::native_execution::NativeSystem>,
) {
    use crate::native_execution::{NativeModule, NativeSystem};
    (
        vec![NativeModule {
            id: "fixture:module".into(),
            source: "scripts/main.ts".into(),
            code: format!(
                r"
        module.exports.update={{onFixedUpdate(ctx){{
            if(ctx.tick===0){{
                ctx.spawnTyped('fixture:new',{{'instance:first':{{component_type:'fixture:counter',value:{{n:1}}}},'instance:second':{{component_type:'fixture:counter',value:{{n:2}}}}}});
            }}else{{
                try {{ctx.writeField('fixture:new','instance:first','/n','bad');throw Error('accepted invalid value');}}
                catch(e){{if(e.code!=='SDK_SCHEMA_INVALID')throw e;}}
                ctx.writeField('fixture:new','instance:first','/n',3);
                ctx.addTypedComponent('fixture:new','instance:third','fixture:counter',{{n:4}});
                if({fail})throw Error('rollback typed');
            }}
        }}}};"
            ),
        }],
        vec![NativeSystem {
            id: "fixture:system".into(),
            module: "fixture:module".into(),
            export: "update".into(),
            writable: std::rc::Rc::new(Default::default()),
            object_namespace: Some("fixture".into()),
        }],
    )
}

#[test]
fn native_typed_registry_drives_sdk_checkpoint_and_delta() {
    use crate::{native_components::ResidentComponents, native_execution::NativeExecution};
    for fail in [false, true] {
        let (modules, systems) = typed_program(fail);
        let mut host = NativeExecution::open(
            ResidentComponents::open(vec![], typed_registry()).unwrap(),
            modules,
            systems,
            std::time::Duration::from_millis(100),
        )
        .unwrap();
        let delta = host.step(0).unwrap();
        assert_eq!(delta.world.types.len(), 2);
        assert!(
            delta
                .world
                .types
                .iter()
                .all(|(_, kind)| kind.as_deref() == Some("fixture:counter"))
        );
        let checkpoint = host.checkpoint();
        assert_eq!(checkpoint.version, 3);
        let (modules, systems) = typed_program(fail);
        let mut restored = NativeExecution::open_checkpoint(
            checkpoint.clone(),
            typed_registry(),
            modules,
            systems,
            std::time::Duration::from_millis(100),
        )
        .unwrap();
        if fail {
            assert!(host.step(1).is_err());
            assert_eq!(host.checkpoint(), checkpoint);
            assert!(restored.step(1).is_err());
            assert_eq!(restored.checkpoint(), checkpoint);
        } else {
            assert_eq!(host.step(1).unwrap(), restored.step(1).unwrap());
            assert_eq!(host.checkpoint(), restored.checkpoint());
            assert_eq!(host.snapshot().len(), 3);
        }
    }
}
