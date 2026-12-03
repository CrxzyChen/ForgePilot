use crate::native_components::ComponentData;
use crate::native_components::*;
use crate::native_execution::{NativeExecution, NativeModule, NativeSystem};
use crate::native_object_graph::ObjectState;
use crate::native_schema::ComponentSchemas;
use crate::native_spatial::Aabb;
use crate::native_spatial::SpatialFilter;
use serde_json::json;
use std::collections::BTreeSet;
use std::rc::Rc;
use std::time::Duration;

fn program(invalid: bool) -> (Vec<NativeModule>, Vec<NativeSystem>) {
    let value = if invalid { "2000000000" } else { "ctx.tick+10" };
    (
        vec![NativeModule {
            id: "sys:spatial".into(),
            source: "scripts/spatial.ts".into(),
            code: format!(
                "exports.run={{onFixedUpdate(ctx){{ctx.writeField('obj:root','instance:t','/position/x',{value});}}}};"
            ),
        }],
        vec![NativeSystem {
            id: "sys:run".into(),
            module: "sys:spatial".into(),
            export: "run".into(),
            writable: Rc::new(BTreeSet::new()),
            object_namespace: Some("obj".into()),
        }],
    )
}

fn execution(invalid: bool) -> NativeExecution<ComponentSchemas> {
    let (modules, systems) = program(invalid);
    NativeExecution::open(world(), modules, systems, Duration::from_secs(1)).unwrap()
}

#[test]
fn spatial_work_tracks_host_and_guest_walks_without_checkpoint_or_rollback_authority() {
    let mut live = execution(false);
    let before = live.spatial_work_snapshot();
    let query = live
        .spatial_region(
            Aabb {
                min: [-200., -200., 0.],
                max: [200., 200., 0.],
            },
            SpatialFilter::default(),
            256,
        )
        .unwrap();
    let counted = live.spatial_work_snapshot();
    assert_eq!(counted.query_calls, before.query_calls + 1);
    assert_eq!(counted.query_visited_nodes, query.work.visited_nodes as u64);
    assert_eq!(counted.query_tested_leaves, query.work.tested_leaves as u64);
    assert_eq!(
        counted.max_query_visited_nodes,
        query.work.visited_nodes as u64
    );
    live.step(0).unwrap();
    assert_eq!(
        live.spatial_work_snapshot().index2d_updates,
        before.index2d_updates + 3
    );
    assert_eq!(live.spatial_work_snapshot().index3d_updates, 0);
    let checkpoint = live.checkpoint();
    assert!(
        serde_json::to_value(&checkpoint)
            .unwrap()
            .get("spatial_work")
            .is_none()
    );

    let (mut modules, systems) = program(true);
    modules[0].code = modules[0].code.replace("ctx.writeField", "if('spatial_work' in ctx)throw Error('host counter leaked');ctx.querySpatialSnapshot({kind:'region',min:[-200,-200,0],max:[200,200,0],limit:256});ctx.writeField");
    let mut failed =
        NativeExecution::open(world(), modules, systems, Duration::from_secs(1)).unwrap();
    let saved = failed.checkpoint();
    let initial = failed.spatial_work_snapshot();
    assert_eq!(failed.step(0).unwrap_err().code, "SDK_SPATIAL_INVALID");
    assert_eq!(failed.checkpoint(), saved);
    let retained = failed.spatial_work_snapshot();
    assert_eq!(retained.query_calls, 1);
    assert!(retained.query_tested_leaves > 0);
    assert_eq!(retained.index2d_updates, initial.index2d_updates);
    assert_eq!(failed.step(0).unwrap_err().code, "SDK_SESSION_FAILED");
}

#[test]
fn spatial_execution_checkpoint_rebuilds_and_continues() {
    let mut live = execution(false);
    for tick in 0..5 {
        live.step(tick).unwrap();
    }
    let saved = live.checkpoint();
    assert_eq!(saved.version, 5);
    let encoded = serde_json::to_vec(&saved).unwrap();
    let decoded = crate::native_execution::NativeCheckpoint::read_json(encoded.as_slice()).unwrap();
    let (modules, systems) = program(false);
    let mut restored = NativeExecution::open_checkpoint(
        decoded,
        schema(),
        modules,
        systems,
        Duration::from_secs(1),
    )
    .unwrap();
    assert_eq!(restored.checkpoint(), saved);
    assert_eq!(restored.spatial_work().unwrap().updates, 4);
    assert_eq!(live.spatial_work().unwrap().updates, 19);
    let filter = SpatialFilter::default();
    let region = Aabb {
        min: [-200.0, -200.0, 0.0],
        max: [200.0, 200.0, 0.0],
    };
    for tick in 5..10 {
        assert_eq!(live.step(tick).unwrap(), restored.step(tick).unwrap());
        assert_eq!(live.checkpoint(), restored.checkpoint());
        assert_eq!(
            live.spatial_region(region, filter, 256).unwrap().hits,
            restored.spatial_region(region, filter, 256).unwrap().hits
        );
        assert_eq!(
            live.spatial_nearest([0.0; 3], 200.0, filter, 256)
                .unwrap()
                .hits,
            restored
                .spatial_nearest([0.0; 3], 200.0, filter, 256)
                .unwrap()
                .hits
        );
        assert_eq!(
            live.spatial_ray([-200.0, 1.0, 0.0], [1.0, 0.0, 0.0], 400.0, filter, 256)
                .unwrap()
                .hits,
            restored
                .spatial_ray([-200.0, 1.0, 0.0], [1.0, 0.0, 0.0], 400.0, filter, 256)
                .unwrap()
                .hits
        );
    }
    let mut detached = restored.spatial_region(region, filter, 256).unwrap();
    detached.hits.clear();
    assert_eq!(
        restored
            .spatial_region(region, filter, 256)
            .unwrap()
            .hits
            .len(),
        4
    );
}

#[test]
fn spatial_execution_rejects_identity_and_invalid_restore_without_live_mutation() {
    let live = execution(false);
    let saved = live.checkpoint();
    let restore = |checkpoint, changed_code| {
        let (modules, systems) = program(changed_code);
        NativeExecution::open_checkpoint(
            checkpoint,
            schema(),
            modules,
            systems,
            Duration::from_secs(1),
        )
    };
    let mut downgraded = saved.clone();
    downgraded.version = 4;
    assert_eq!(
        restore(downgraded, false).unwrap_err().code,
        "SDK_REVISION_CONFLICT"
    );
    assert_eq!(
        restore(saved.clone(), true).unwrap_err().code,
        "SDK_REVISION_CONFLICT"
    );
    let mut missing = saved.clone();
    missing.object_metadata = None;
    assert_eq!(
        restore(missing, false).unwrap_err().code,
        "SDK_CHECKPOINT_INVALID"
    );
    let mut bad = saved.clone();
    bad.components
        .iter_mut()
        .find(|(k, _)| k.object == "obj:root" && k.component == "instance:t")
        .unwrap()
        .1
        .value["position"]["x"] = json!(2_000_000_000.0);
    assert_eq!(restore(bad, false).unwrap_err().code, "SDK_SPATIAL_INVALID");
    assert_eq!(live.checkpoint(), saved);
    let plain =
        ResidentComponents::open_typed(saved.objects.clone(), saved.components.clone(), schema())
            .unwrap()
            .with_object_records(saved.object_metadata.clone().unwrap())
            .unwrap();
    let (modules, systems) = program(false);
    let plain = NativeExecution::open(plain, modules, systems, Duration::from_secs(1)).unwrap();
    assert_eq!(plain.checkpoint().version, 4);
    assert_eq!(
        plain.spatial_work().unwrap_err().code,
        "SDK_SPATIAL_UNAVAILABLE"
    );
    let mut upgraded = plain.checkpoint();
    upgraded.version = 5;
    assert_eq!(
        restore(upgraded, false).unwrap_err().code,
        "SDK_REVISION_CONFLICT"
    );
}

#[test]
fn spatial_execution_failed_script_commit_preserves_checkpoint_and_queries() {
    let mut live = execution(true);
    let saved = live.checkpoint();
    let before = live
        .spatial_nearest([0.0; 3], 1000.0, SpatialFilter::default(), 256)
        .unwrap()
        .hits;
    let work = live.spatial_work().unwrap();
    assert_eq!(live.step(0).unwrap_err().code, "SDK_SPATIAL_INVALID");
    assert_eq!(live.checkpoint(), saved);
    assert_eq!(live.spatial_work().unwrap(), work);
    assert_eq!(
        live.spatial_nearest([0.0; 3], 1000.0, SpatialFilter::default(), 256)
            .unwrap()
            .hits,
        before
    );
}

#[test]
fn spatial_sdk_strict_values_isolation_and_scope() {
    let mut w = world();
    begin(&mut w);
    let w = Rc::new(std::cell::RefCell::new(w));
    let runtime = ai_game_script_quickjs::rquickjs::Runtime::new().unwrap();
    let context = ai_game_script_quickjs::rquickjs::Context::full(&runtime).unwrap();
    context.with(|ctx| {
        let sdk=ai_game_script_quickjs::world_bindings::binding::component_sdk(ctx.clone(),Rc::clone(&w)).unwrap();ctx.globals().set("sdk",sdk).unwrap();
        ctx.eval::<(),_>(r#"
            JSON.parse=JSON.stringify=()=>{throw Error('JSON text forbidden')};
            function reject(request,code){try{sdk.querySpatialSnapshot(request)}catch(e){if(e.code===code)return;throw e}throw Error('accepted')}
            const request={kind:'region',min:[-1000,-1000,0],max:[1000,1000,0],limit:256};
            const first=sdk.querySpatialSnapshot(request);
            if(first.snapshotTick!==0||first.hits.length!==4||'work' in first)throw Error('result');
            first.hits[0].object='obj:bad';first.hits.pop();
            if(sdk.querySpatialSnapshot(request).hits[0].object==='obj:bad'||sdk.querySpatialSnapshot(request).hits.length!==4)throw Error('alias');
            for(const limit of [0,257])reject({...request,limit},'SDK_SPATIAL_QUERY_LIMIT');
            for(const limit of [-1,1.5,null,true,'2'])reject({...request,limit},'SDK_SPATIAL_REQUEST_INVALID');
            for(const value of [{},[],{...request,extra:1},{...request,min:[0,0]},{...request,filter:{layers:-1}},{...request,filter:{layers:1,extra:true}},{...request,filter:{layers:1,include_hidden:1}}])reject(value,'SDK_SPATIAL_REQUEST_INVALID');
            reject({...request,min:[NaN,0,0]},'SDK_NUMBER_INVALID');
            reject({...request,min:[2000,0,0]},'SDK_SPATIAL_INVALID');
            if(sdk.querySpatialSnapshot({...request,filter:{layers:0}}).hits.length!==0)throw Error('mask');
            const nearest=sdk.querySpatialSnapshot({kind:'nearest',point:[0,0,0],radius:1000,limit:2});
            if(nearest.hits.length!==2)throw Error('nearest');
            const ray=sdk.querySpatialSnapshot({kind:'ray',origin:[-200,1,0],direction:[1,0,0],length:400,limit:256});
            if(ray.hits.length===0)throw Error('ray');
            reject({kind:'ray',origin:[0,0,0],direction:[0,0,0],length:1,limit:1},'SDK_SPATIAL_INVALID');
        "#).unwrap();
        w.borrow_mut().end_system().unwrap();
        ctx.eval::<(),_>("reject({},'SDK_VIEW_EXPIRED')").unwrap();
        w.borrow_mut().begin_system_access(Rc::new(BTreeSet::new()),Some("obj".into())).unwrap();
        ctx.eval::<(),_>("reject({},'SDK_VIEW_EXPIRED')").unwrap();
        w.borrow_mut().close();ctx.eval::<(),_>("reject({},'SDK_VIEW_EXPIRED')").unwrap();
    });
}

#[test]
fn spatial_sdk_entry_counter_includes_rejection_reentrancy_and_rollback() {
    let mut store = world();
    begin(&mut store);
    let store = Rc::new(std::cell::RefCell::new(store));
    let runtime = ai_game_script_quickjs::rquickjs::Runtime::new().unwrap();
    let context = ai_game_script_quickjs::rquickjs::Context::full(&runtime).unwrap();
    context.with(|ctx| {
        let sdk = ai_game_script_quickjs::world_bindings::binding::component_sdk(ctx.clone(), Rc::clone(&store)).unwrap();
        ctx.globals().set("sdk", sdk).unwrap();
        ctx.eval::<(), _>(r#"
            const q={kind:'nearest',point:[0,0,0],radius:1000,limit:2};
            function reject(call,code){try{call()}catch(e){if(e.code===code)return;throw e}throw Error('accepted')}
            sdk.querySpatialSnapshot(q);
            reject(()=>sdk.querySpatialSnapshot({...q,limit:0}),'SDK_SPATIAL_QUERY_LIMIT');
            reject(()=>sdk.querySpatialSnapshot({}),'SDK_SPATIAL_REQUEST_INVALID');
            reject(()=>sdk.querySpatialSnapshot({...q,point:[NaN,0,0]}),'SDK_NUMBER_INVALID');
            sdk.querySpatialSnapshot({...q,get radius(){sdk.querySpatialSnapshot(q);return 1000}});
            if('sdk_spatial_work' in sdk)throw Error('guest diagnostic exposed');
        "#).unwrap();
        assert_eq!(store.borrow().sdk_spatial_work().query_spatial_snapshot, 6);
        store.borrow_mut().end_system().unwrap();
        ctx.eval::<(), _>("reject(()=>sdk.querySpatialSnapshot(q),'SDK_VIEW_EXPIRED')").unwrap();
    });
    let counted = store.borrow().sdk_spatial_work();
    assert_eq!(counted.query_spatial_snapshot, 7);
    assert!(!counted.overflowed);
    store.borrow_mut().rollback_tick().unwrap();
    assert_eq!(store.borrow().sdk_spatial_work(), counted);
    assert_eq!(world().sdk_spatial_work().query_spatial_snapshot, 0);
    assert_eq!(store.borrow().sdk_access_work().read_field, 0);
}

#[test]
fn spatial_sdk_tick_snapshot_and_restore_match() {
    let code = r#"
      const req={kind:'nearest',point:[0,0,0],radius:1000,limit:256};
      function query(ctx){
        const q=ctx.querySpatialSnapshot(req);
        if(q.snapshotTick!==ctx.tick||q.hits.length!==(ctx.tick===0?4:3))throw Error('snapshot boundary');
        return q;
      }
      exports.writer={onFixedUpdate(ctx){
        const before=query(ctx);
        ctx.writeField('obj:root','instance:t','/position/x',20+ctx.tick);
        if(ctx.tick===0)ctx.destroy('obj:leaf');
        const after=query(ctx);
        for(let i=0;i<before.hits.length;i++)if(before.hits[i].object!==after.hits[i].object||before.hits[i].distance!==after.hits[i].distance)throw Error('uncommitted query changed');
        ctx.setState(before);
      }};
      exports.reader={onFixedUpdate(ctx){ctx.setState(query(ctx));}};
    "#;
    let program = || {
        (
            vec![NativeModule {
                id: "sys:snapshot".into(),
                source: "scripts/snapshot.ts".into(),
                code: code.into(),
            }],
            ["writer", "reader"]
                .into_iter()
                .map(|name| NativeSystem {
                    id: format!("sys:{name}"),
                    module: "sys:snapshot".into(),
                    export: name.into(),
                    writable: Rc::new(BTreeSet::new()),
                    object_namespace: Some("obj".into()),
                })
                .collect(),
        )
    };
    let (modules, systems) = program();
    let mut live =
        NativeExecution::open(world(), modules, systems, Duration::from_secs(1)).unwrap();
    live.step(0).unwrap();
    let snapshot = live.checkpoint();
    let (modules, systems) = program();
    let mut restored = NativeExecution::open_checkpoint(
        snapshot,
        schema(),
        modules,
        systems,
        Duration::from_secs(1),
    )
    .unwrap();
    for tick in 1..4 {
        let a = live.step(tick).unwrap();
        let b = restored.step(tick).unwrap();
        assert_eq!(a, b);
        assert_eq!(live.checkpoint(), restored.checkpoint());
    }
}

fn schema() -> ComponentSchemas {
    ComponentSchemas::from_json(include_bytes!(
        "../../../../fixtures/r10/native-render-2d/capabilities/native-components.json"
    ))
    .unwrap()
}
fn key(id: &str, component: &str) -> ComponentKey {
    ComponentKey {
        object: id.into(),
        component: component.into(),
    }
}
fn world() -> ResidentComponents<ComponentSchemas> {
    let ids = ["obj:root", "obj:child", "obj:leaf", "obj:static"];
    let mut records = Vec::new();
    for (i, id) in ids.iter().enumerate() {
        records.push((key(id,"instance:t"),ComponentData {enabled:true,component_type:Some("core:transform2d".into()),value:json!({"position":{"x":if i==3 {100.0} else {2.0},"y":1.0},"rotation":if i==1 {45.0} else {0.0},"scale":{"x":if i==0 {-2.0} else {1.0},"y":1.0}})}));
        records.push((
            key(id, "instance:s"),
            ComponentData {
                enabled: true,
                component_type: Some("render:shape2d".into()),
                value: json!({"size":{"x":2.0,"y":4.0},"color":"#ffffff","layer":0}),
            },
        ));
    }
    ResidentComponents::open_typed(
        ids.iter().map(|id| (*id).into()).collect(),
        records,
        schema(),
    )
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
                        order: i as u64,
                    },
                )
            })
            .collect(),
    )
    .unwrap()
    .with_spatial_index2d()
    .unwrap()
}
fn begin(w: &mut ResidentComponents<ComponentSchemas>) {
    w.begin_tick(w.tick()).unwrap();
    w.begin_system_access(Rc::new(BTreeSet::new()), Some("obj".into()))
        .unwrap();
}

#[test]
fn spatial_sdk_is_absent_on_nonspatial_worlds() {
    let source = world();
    let mut plain =
        ResidentComponents::open_typed(source.objects(), source.typed_snapshot(), schema())
            .unwrap()
            .with_object_records(source.object_metadata().unwrap())
            .unwrap();
    begin(&mut plain);
    let plain = Rc::new(std::cell::RefCell::new(plain));
    let runtime = ai_game_script_quickjs::rquickjs::Runtime::new().unwrap();
    let context = ai_game_script_quickjs::rquickjs::Context::full(&runtime).unwrap();
    context.with(|ctx| {
        let sdk = ai_game_script_quickjs::world_bindings::binding::component_sdk(
            ctx.clone(),
            Rc::clone(&plain),
        )
        .unwrap();
        assert!(!sdk.contains_key("querySpatialSnapshot").unwrap());
    });
}
