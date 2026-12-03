use crate::native_components::*;
use crate::{
    native_components::ComponentData,
    native_execution::{NativeExecution, NativeModule, NativeSystem},
    native_object_graph::ObjectState,
    native_schema::ComponentSchemas,
};
use serde_json::json;
use std::collections::BTreeSet;
use std::{rc::Rc, time::Duration};
fn schema() -> ComponentSchemas {
    ComponentSchemas::from_json(include_bytes!(
        "../../../../fixtures/r10/native-render-2d/capabilities/native-components.json"
    ))
    .unwrap()
}
fn key(id: &str) -> ComponentKey {
    ComponentKey {
        object: id.into(),
        component: "instance:t".into(),
    }
}
fn state(parent: Option<String>) -> ObjectState {
    ObjectState {
        name: "Object".into(),
        parent,
        enabled: true,
        visible: true,
        order: 0,
    }
}
fn transform(x: f64, y: f64, rotation: f64, sx: f64, sy: f64) -> ComponentData {
    ComponentData {
        enabled: true,
        component_type: Some("core:transform2d".into()),
        value: json!({"position":{"x":x,"y":y},"rotation":rotation,"scale":{"x":sx,"y":sy}}),
    }
}
fn world() -> ResidentComponents<ComponentSchemas> {
    let ids = vec!["obj:root", "obj:child", "obj:leaf", "obj:other"];
    ResidentComponents::open_typed(
        ids.iter().map(|s| (*s).into()).collect(),
        vec![
            (key(ids[0]), transform(3., 4., 0., 2., 1.)),
            (key(ids[1]), transform(2., 0., 45., 1., 1.)),
            (key(ids[2]), transform(1., 0., 0., 1., 1.)),
            (key(ids[3]), transform(100., 0., 0., 1., 1.)),
        ],
        schema(),
    )
    .unwrap()
    .with_object_states(
        ids.iter()
            .enumerate()
            .map(|(i, id)| {
                (
                    (*id).into(),
                    state(match i {
                        1 => Some("obj:root".into()),
                        2 => Some("obj:child".into()),
                        _ => None,
                    }),
                )
            })
            .collect(),
    )
    .unwrap()
}

#[test]
fn native_transform2d_duplicate_rolls_back_execution_and_restore_rebuilds() {
    let code = "exports.run={onFixedUpdate(ctx){ctx.addTypedComponent('obj:root','instance:duplicate','core:transform2d',{position:{x:1,y:2},rotation:0,scale:{x:1,y:1}});}};";
    let program = || {
        (
            vec![NativeModule {
                id: "sys:module".into(),
                source: "scripts/transform.ts".into(),
                code: code.into(),
            }],
            vec![NativeSystem {
                id: "sys:run".into(),
                module: "sys:module".into(),
                export: "run".into(),
                writable: Rc::new(BTreeSet::new()),
                object_namespace: Some("obj".into()),
            }],
        )
    };
    let (modules, systems) = program();
    let mut execution =
        NativeExecution::open(world(), modules, systems, Duration::from_secs(1)).unwrap();
    let snapshot = execution.checkpoint();
    let transforms = execution.transforms2d_snapshot();
    assert_eq!(
        execution.step(0).unwrap_err().code,
        "SDK_TRANSFORM_DUPLICATE"
    );
    assert_eq!(execution.checkpoint(), snapshot);
    assert_eq!(execution.transforms2d_snapshot(), transforms);
    let (modules, systems) = program();
    let restored = NativeExecution::open_checkpoint(
        snapshot,
        schema(),
        modules,
        systems,
        Duration::from_secs(1),
    )
    .unwrap();
    assert_eq!(restored.transforms2d_snapshot(), transforms);
}
