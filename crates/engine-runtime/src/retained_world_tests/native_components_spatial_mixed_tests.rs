use crate::native_components::*;
use crate::native_components::{ComponentData, ComponentKey};
use crate::native_object_graph::ObjectState;
use crate::admission::NativeProgram;
use crate::native_schema::ComponentSchemas;
use serde_json::{Value, json};
use std::{collections::BTreeSet, rc::Rc, time::Duration};

fn registry() -> Value {
    json!({"schemaVersion":"2.0.0-alpha.1","components":[
        {"type":"core:transform2d","label":"2D","fields":[
            {"name":"position","type":"vec2","default":{"x":0,"y":0}},
            {"name":"rotation","type":"number","default":0},
            {"name":"scale","type":"vec2","default":{"x":1,"y":1}}]},
        {"type":"core:transform3d","label":"3D","fields":[
            {"name":"position","type":"vec3","default":{"x":0,"y":0,"z":0}},
            {"name":"rotation","type":"vec3","default":{"x":0,"y":0,"z":0}},
            {"name":"scale","type":"vec3","default":{"x":1,"y":1,"z":1}}]},
        {"type":"render:shape2d","label":"Shape","fields":[
            {"name":"size","type":"vec2","default":{"x":2,"y":2}}]},
        {"type":"spatial:bounds3d","label":"Bounds","fields":[
            {"name":"min","type":"vec3","default":{"x":-1,"y":-1,"z":-1}},
            {"name":"max","type":"vec3","default":{"x":1,"y":1,"z":1}},
            {"name":"layers","type":"number","default":1}]}
    ]})
}
fn schema() -> ComponentSchemas {
    ComponentSchemas::from_json(&serde_json::to_vec(&registry()).unwrap()).unwrap()
}
fn key(object: &str, component: &str) -> ComponentKey {
    ComponentKey {
        object: object.into(),
        component: component.into(),
    }
}
fn data(kind: &str, value: Value) -> ComponentData {
    ComponentData {
        enabled: true,
        component_type: Some(kind.into()),
        value,
    }
}
fn source() -> ResidentComponents<ComponentSchemas> {
    let ids = ["obj:root", "obj:child", "obj:static"];
    let mut components = vec![
        (
            key(ids[0], "instance:t2"),
            data(
                "core:transform2d",
                json!({"position":{"x":10,"y":0},"rotation":0,"scale":{"x":1,"y":1}}),
            ),
        ),
        (
            key(ids[0], "instance:t3"),
            data(
                "core:transform3d",
                json!({"position":{"x":100,"y":0,"z":0},"rotation":{"x":0,"y":0,"z":0},"scale":{"x":1,"y":1,"z":1}}),
            ),
        ),
    ];
    for id in &ids[1..] {
        components.push((
            key(id, "instance:shape"),
            data("render:shape2d", json!({"size":{"x":2,"y":2}})),
        ));
        components.push((
            key(id, "instance:bounds"),
            data(
                "spatial:bounds3d",
                json!({"min":{"x":-1,"y":-1,"z":-1},"max":{"x":1,"y":1,"z":1},"layers":1}),
            ),
        ));
    }
    ResidentComponents::open_typed(
        ids.iter().map(|s| (*s).into()).collect(),
        components,
        schema(),
    )
    .unwrap()
    .with_object_states(
        ids.iter()
            .map(|id| {
                (
                    (*id).into(),
                    ObjectState {
                        name: (*id).into(),
                        parent: (*id == "obj:child").then(|| "obj:root".into()),
                        enabled: true,
                        visible: true,
                        order: 0,
                    },
                )
            })
            .collect(),
    )
    .unwrap()
}
fn world() -> ResidentComponents<ComponentSchemas> {
    source().with_mixed_spatial_indexes().unwrap()
}
fn begin(world: &mut ResidentComponents<ComponentSchemas>) {
    world.begin_tick(world.tick()).unwrap();
    world
        .begin_system_access(Rc::new(BTreeSet::new()), Some("obj".into()))
        .unwrap();
}

fn program(code: &str, mode: &str) -> Value {
    let source = source();
    json!({"op":"open","spatial":mode,"object_states":source.object_metadata().unwrap().into_iter().map(|(id,r)|(id,r.local)).collect::<std::collections::BTreeMap<_,_>>(),
        "input_actions":{},"project_revision":"c".repeat(64),"registry":registry(),
        "objects":["obj:root","obj:child","obj:static"],"components":source.typed_snapshot(),"seed":7,
        "modules":[{"id":"sys:module","source":"scripts/mixed.ts","code":code}],
        "systems":[{"id":"sys:run","module":"sys:module","export":"run","writable":[],"object_namespace":"obj"}]})
}
fn parsed(value: Value) -> NativeProgram {
    serde_json::from_value(value).unwrap()
}

#[test]
fn mixed_guest_snapshot_is_explicit_and_checkpoint_continues() {
    let code = r#"exports.run={onFixedUpdate(ctx){
        const request={kind:'nearest',point:[0,0,0],radius:1000,limit:256};
        function reject(req,code){try{ctx.querySpatialSnapshot(req)}catch(e){if(e.code===code)return;throw e}throw Error('accepted');}
        reject(request,'SDK_SPATIAL_SPACE_REQUIRED');
        for(const space of ['mixed',null,3])reject({...request,space},'SDK_SPATIAL_REQUEST_INVALID');
        reject({...request,space:'2d',extra:1},'SDK_SPATIAL_REQUEST_INVALID');
        const before={};
        for(const space of ['2d','3d']){
            const q=ctx.querySpatialSnapshot({...request,space});
            if(q.space!==space||q.snapshotTick!==ctx.tick||q.hits.length!==2)throw Error('snapshot');
            before[space]=q.hits[1].distance;
        }
        if(before['2d']===before['3d'])throw Error('dimension alias');
        ctx.writeField('obj:root','instance:t2','/position/x',20+ctx.tick);
        ctx.writeField('obj:root','instance:t3','/position/x',200+ctx.tick);
        for(const space of ['2d','3d'])if(ctx.querySpatialSnapshot({...request,space}).hits[1].distance!==before[space])throw Error('early publish');
        ctx.setState({count:(ctx.getState()?.count??0)+1,random:ctx.randomU32()});
    }};"#;
    let value = program(code, "mixed-spatial-snapshots/1");
    let mut live = parsed(value.clone()).open(Duration::from_secs(1)).unwrap();
    live.step(0).unwrap();
    let saved = live.checkpoint();
    assert_eq!(saved.version, 8);
    let encoded = serde_json::to_vec(&saved).unwrap();
    let decoded = crate::native_execution::NativeCheckpoint::read_json(encoded.as_slice()).unwrap();
    let mut restored = parsed(value.clone())
        .restore(decoded, Duration::from_secs(1))
        .unwrap();
    assert_eq!(saved, restored.checkpoint());
    for tick in 1..5 {
        assert_eq!(live.step(tick).unwrap(), restored.step(tick).unwrap());
        assert_eq!(live.checkpoint(), restored.checkpoint());
    }
    for mode in [
        Some("shape2d-snapshot/2"),
        Some("bounds3d-snapshot/1"),
        None,
    ] {
        let mut wrong = value.clone();
        if let Some(mode) = mode {
            wrong["spatial"] = json!(mode);
        } else {
            wrong.as_object_mut().unwrap().remove("spatial");
        }
        assert_eq!(
            parsed(wrong)
                .restore(saved.clone(), Duration::from_secs(1))
                .unwrap_err()
                .code,
            "SDK_SPATIAL_MODEL_CONFLICT"
        );
    }
    let mut tampered = saved;
    tampered.version = 7;
    assert_eq!(
        parsed(value)
            .restore(tampered, Duration::from_secs(1))
            .unwrap_err()
            .code,
        "SDK_SPATIAL_MODEL_CONFLICT"
    );
}

#[test]
fn mixed_extension_does_not_change_single_space_request_shapes() {
    for mode in ["shape2d-snapshot/2", "bounds3d-snapshot/1"] {
        let value = program(
            r#"exports.run={onFixedUpdate(ctx){
            const request={kind:'nearest',point:[0,0,0],radius:1000,limit:256};
            if('space' in ctx.querySpatialSnapshot(request))throw Error('changed result');
            try{ctx.querySpatialSnapshot({...request,space:'2d'})}catch(e){if(e.code==='SDK_SPATIAL_REQUEST_INVALID')return;throw e}throw Error('accepted');
        }};"#,
            mode,
        );
        parsed(value)
            .open(Duration::from_secs(1))
            .unwrap()
            .step(0)
            .unwrap();
    }
}

#[test]
fn mixed_binding_preserves_value_isolation_and_callback_expiry() {
    let mut world = world();
    begin(&mut world);
    let world = Rc::new(std::cell::RefCell::new(world));
    let runtime = ai_game_script_quickjs::rquickjs::Runtime::new().unwrap();
    let context = ai_game_script_quickjs::rquickjs::Context::full(&runtime).unwrap();
    context.with(|ctx| {
        let sdk=ai_game_script_quickjs::world_bindings::binding::component_sdk(ctx.clone(),Rc::clone(&world)).unwrap();
        ctx.globals().set("sdk",sdk).unwrap();
        ctx.eval::<(),_>(r#"
            JSON.parse=JSON.stringify=()=>{throw Error('JSON text forbidden')};
            const request={kind:'nearest',point:[0,0,0],radius:1000,limit:256,space:'2d'};
            const first=sdk.querySpatialSnapshot(request);first.hits[0].object='obj:bad';first.hits.pop();
            const next=sdk.querySpatialSnapshot(request);
            if(next.hits.length!==2||next.hits[0].object==='obj:bad')throw Error('alias');
            function expired(){try{sdk.querySpatialSnapshot(request)}catch(e){if(e.code==='SDK_VIEW_EXPIRED')return;throw e}throw Error('live');}
        "#).unwrap();
        world.borrow_mut().end_system().unwrap();
        ctx.eval::<(),_>("expired()").unwrap();
        world.borrow_mut().begin_system_access(Rc::new(BTreeSet::new()),Some("obj".into())).unwrap();
        ctx.eval::<(),_>("expired()").unwrap();
        world.borrow_mut().close();ctx.eval::<(),_>("expired()").unwrap();
    });
    assert_eq!(world.borrow().sdk_spatial_work().query_spatial_snapshot, 5);
    assert!(!world.borrow().sdk_spatial_work().overflowed);
}
