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
    ComponentSchemas::from_json(
        &serde_json::to_vec(&json!({"schemaVersion":"2.0.0-alpha.1","components":[
            {"type":"core:transform3d","label":"Transform","fields":[
                {"name":"position","type":"vec3","default":{"x":0,"y":0,"z":0}},
                {"name":"rotation","type":"vec3","default":{"x":0,"y":0,"z":0}},
                {"name":"scale","type":"vec3","default":{"x":1,"y":1,"z":1}}]},
            {"type":"spatial:bounds3d","label":"Query bounds","fields":[
                {"name":"min","type":"vec3","default":{"x":-1,"y":-1,"z":-1}},
                {"name":"max","type":"vec3","default":{"x":1,"y":1,"z":1}},
                {"name":"layers","type":"number","default":1}]}
        ]}))
        .unwrap(),
    )
    .unwrap()
}
fn bounds() -> ComponentData {
    ComponentData {
        enabled: true,
        component_type: Some("spatial:bounds3d".into()),
        value: json!({"min":{"x":-1,"y":-2,"z":-3},"max":{"x":2,"y":3,"z":4},"layers":1}),
    }
}
fn key(id: &str, c: &str) -> ComponentKey {
    ComponentKey {
        object: id.into(),
        component: c.into(),
    }
}
fn world() -> ResidentComponents<ComponentSchemas> {
    let ids = ["obj:root", "obj:child", "obj:leaf", "obj:static"];
    let mut records = Vec::new();
    for (i, id) in ids.iter().enumerate() {
        records.push((key(id,"instance:t"),ComponentData {enabled:true,component_type:Some("core:transform3d".into()),value:json!({"position":{"x":if i==3 {100.}else {2.},"y":1.,"z":3.},"rotation":{"x":10.,"y":if i==1 {35.}else {0.},"z":20.},"scale":{"x":if i==0 {-2.}else {1.},"y":1.,"z":1.}})}));
        records.push((key(id, "instance:b"), bounds()));
    }
    ResidentComponents::open_typed(ids.iter().map(|s| (*s).into()).collect(), records, schema())
        .unwrap()
        .with_object_states(
            ids.iter()
                .enumerate()
                .map(|(i, id)| {
                    (
                        (*id).into(),
                        ObjectState {
                            name: "Object".into(),
                            parent: if i == 1 || i == 2 {
                                Some(ids[i - 1].into())
                            } else {
                                None
                            },
                            enabled: true,
                            visible: true,
                            order: 0,
                        },
                    )
                })
                .collect(),
        )
        .unwrap()
        .with_transforms3d()
        .unwrap()
        .with_spatial_index3d()
        .unwrap()
}

#[test]
fn native_spatial3d_sdk_and_checkpoint_replay() {
    let program = || {
        (vec![NativeModule {id:"sys:module".into(),source:"scripts/spatial.ts".into(),code:r#"exports.run={onFixedUpdate(ctx){
        const request={kind:'nearest',point:[0,0,0],radius:1000,limit:256};
        const before=ctx.querySpatialSnapshot(request);if(before.snapshotTick!==ctx.tick||before.hits.length!==4||'work' in before)throw Error('snapshot');
        ctx.writeField('obj:root','instance:t','/position/x',ctx.tick+20);
        const after=ctx.querySpatialSnapshot(request);for(let i=0;i<4;i++)if(before.hits[i].distance!==after.hits[i].distance||before.hits[i].object!==after.hits[i].object)throw Error('early update');
        ctx.setState(before);
    }};"#.into()}],vec![NativeSystem {id:"sys:run".into(),module:"sys:module".into(),export:"run".into(),writable:Rc::new(BTreeSet::new()),object_namespace:Some("obj".into())}])
    };
    let (modules, systems) = program();
    let mut live =
        NativeExecution::open(world(), modules, systems, Duration::from_secs(1)).unwrap();
    live.step(0).unwrap();
    let checkpoint = live.checkpoint();
    assert_eq!(checkpoint.version, 7);
    let (modules, systems) = program();
    let mut restored = NativeExecution::open_checkpoint(
        checkpoint.clone(),
        schema(),
        modules,
        systems,
        Duration::from_secs(1),
    )
    .unwrap();
    assert_eq!(restored.checkpoint(), checkpoint);
    assert_eq!(live.sdk_spatial_work().query_spatial_snapshot, 2);
    assert_eq!(restored.sdk_spatial_work().query_spatial_snapshot, 0);
    for tick in 1..4 {
        assert_eq!(live.step(tick).unwrap(), restored.step(tick).unwrap());
        assert_eq!(live.checkpoint(), restored.checkpoint());
        assert_eq!(
            live.sdk_spatial_work().query_spatial_snapshot,
            (tick + 1) * 2
        );
        assert_eq!(restored.sdk_spatial_work().query_spatial_snapshot, tick * 2);
    }
    let mut wrong = checkpoint;
    wrong.version = 6;
    let (modules, systems) = program();
    assert_eq!(
        NativeExecution::open_checkpoint(wrong, schema(), modules, systems, Duration::from_secs(1))
            .unwrap_err()
            .code,
        "SDK_REVISION_CONFLICT"
    );
}
