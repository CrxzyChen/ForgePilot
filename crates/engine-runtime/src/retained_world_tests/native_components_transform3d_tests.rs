use crate::native_components::ComponentData;
use crate::native_components::*;
use crate::native_execution::NativeExecution;
use crate::native_object_graph::ObjectState;
use crate::native_schema::ComponentSchemas;
use serde_json::{Value, json};
use std::time::Duration;

fn schema() -> ComponentSchemas {
    ComponentSchemas::from_json(
        &serde_json::to_vec(&json!({"schemaVersion":"2.0.0-alpha.1","components":[
            {"type":"core:transform3d","label":"Transform","fields":[
                {"name":"position","type":"vec3","default":{"x":0,"y":0,"z":0}},
                {"name":"rotation","type":"vec3","default":{"x":0,"y":0,"z":0}},
                {"name":"scale","type":"vec3","default":{"x":1,"y":1,"z":1}}]},
            {"type":"core:transform2d","label":"Transform2D","fields":[
                {"name":"position","type":"vec2","default":{"x":0,"y":0}},
                {"name":"rotation","type":"number","default":0},
                {"name":"scale","type":"vec2","default":{"x":1,"y":1}}]}
        ]}))
        .unwrap(),
    )
    .unwrap()
}
fn vec3(v: [f64; 3]) -> Value {
    json!({"x":v[0],"y":v[1],"z":v[2]})
}
fn data(p: [f64; 3], r: [f64; 3], s: [f64; 3]) -> ComponentData {
    ComponentData {
        enabled: true,
        component_type: Some("core:transform3d".into()),
        value: json!({"position":vec3(p),"rotation":vec3(r),"scale":vec3(s)}),
    }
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

#[test]
fn native_transform3d_deep_chain_and_execution_restore() {
    let ids: Vec<_> = (0..1024).map(|i| format!("obj:{i}")).collect();
    let w = ResidentComponents::open_typed(
        ids.clone(),
        ids.iter()
            .map(|id| (key(id), data([1., 0., 0.], [0.; 3], [1.; 3])))
            .collect(),
        schema(),
    )
    .unwrap()
    .with_object_states(
        ids.iter()
            .enumerate()
            .map(|(i, id)| (id.clone(), state(i.checked_sub(1).map(|j| ids[j].clone()))))
            .collect(),
    )
    .unwrap()
    .with_transforms3d()
    .unwrap();
    assert_eq!(w.transforms3d_snapshot().unwrap()[&ids[1023]][9], 1024.);
    let mut execution = NativeExecution::open(w, vec![], vec![], Duration::from_secs(1)).unwrap();
    execution.step(0).unwrap();
    let checkpoint = execution.checkpoint();
    assert_eq!(checkpoint.version, 6);
    let mut restored = NativeExecution::open_checkpoint(
        checkpoint.clone(),
        schema(),
        vec![],
        vec![],
        Duration::from_secs(1),
    )
    .unwrap();
    assert_eq!(
        restored.transforms3d_snapshot(),
        execution.transforms3d_snapshot()
    );
    assert_eq!(restored.checkpoint(), checkpoint);
    assert_eq!(restored.step(1).unwrap(), execution.step(1).unwrap());
    let mut wrong = checkpoint;
    wrong.version = 4;
    assert_eq!(
        NativeExecution::open_checkpoint(wrong, schema(), vec![], vec![], Duration::from_secs(1))
            .unwrap_err()
            .code,
        "SDK_REVISION_CONFLICT"
    );
}
