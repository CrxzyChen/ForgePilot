use super::*;
use crate::native_spatial::SpatialFilter;
use crate::{
    native_components::{ComponentData, FieldWrite, StructuralChange},
    native_object_graph::ObjectState,
    native_schema::ComponentSchemas,
};
use serde_json::json;
use std::rc::Rc;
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
fn begin(w: &mut ResidentComponents<ComponentSchemas>) {
    w.begin_tick(w.tick()).unwrap();
    w.begin_system_access(Rc::new(BTreeSet::new()), Some("obj".into()))
        .unwrap();
}
fn write(
    w: &mut ResidentComponents<ComponentSchemas>,
    id: &str,
    c: &str,
    pointer: &str,
    value: f64,
) {
    w.write_batch(vec![FieldWrite {
        key: key(id, c),
        pointer: pointer.into(),
        value: json!(value),
    }])
    .unwrap();
}
fn finish(w: &mut ResidentComponents<ComponentSchemas>) -> super::super::WorldDelta {
    w.end_system().unwrap();
    w.commit_delta().unwrap()
}
fn query(
    w: &ResidentComponents<ComponentSchemas>,
    filter: SpatialFilter,
) -> Vec<crate::native_spatial::SpatialHit> {
    w.spatial_index()
        .unwrap()
        .nearest([0.; 3], 1000., filter, 256)
        .unwrap()
        .hits
}

#[test]
fn native_spatial3d_affine_corners_incremental_and_rebuild() {
    let mut w = world();
    let before = w.spatial_index().unwrap().work();
    begin(&mut w);
    write(&mut w, "obj:root", "instance:t", "/position/x", 20.);
    assert_eq!(finish(&mut w).transform3d_computations, Some(3));
    assert_eq!(
        w.spatial_index().unwrap().work().updates - before.updates,
        3
    );
    let mut reference = SpatialIndex::default();
    for (id, m) in w.transforms3d_snapshot().unwrap() {
        let mut min = [f64::INFINITY; 3];
        let mut max = [f64::NEG_INFINITY; 3];
        // Independent eight-corner expansion, not center/extents propagation.
        for x in [-1., 2.] {
            for y in [-2., 3.] {
                for z in [-3., 4.] {
                    for a in 0..3 {
                        let p = m[a] * x + m[3 + a] * y + m[6 + a] * z + m[9 + a];
                        min[a] = min[a].min(p);
                        max[a] = max[a].max(p);
                    }
                }
            }
        }
        reference
            .upsert(
                &id,
                SpatialEntry {
                    bounds: Aabb { min, max },
                    layers: 1,
                    enabled: true,
                    visible: true,
                },
            )
            .unwrap();
    }
    let rebuilt = ResidentComponents::open_typed(w.objects(), w.typed_snapshot(), schema())
        .unwrap()
        .with_object_records(w.object_metadata().unwrap())
        .unwrap()
        .with_transforms3d()
        .unwrap()
        .with_spatial_index3d()
        .unwrap();
    for x in -20..40 {
        let p = [f64::from(x), 5., 10.];
        let actual = w
            .spatial_index()
            .unwrap()
            .nearest(p, 1000., SpatialFilter::default(), 256)
            .unwrap()
            .hits;
        let expected = reference
            .nearest(p, 1000., SpatialFilter::default(), 256)
            .unwrap()
            .hits;
        assert_eq!(actual.len(), expected.len());
        for (a, b) in actual.iter().zip(expected) {
            assert_eq!(a.object, b.object);
            assert!((a.distance - b.distance).abs() < 1e-10);
        }
        assert_eq!(
            actual,
            rebuilt
                .spatial_index()
                .unwrap()
                .nearest(p, 1000., SpatialFilter::default(), 256)
                .unwrap()
                .hits
        );
    }
    let before = w.spatial_index().unwrap().work();
    begin(&mut w);
    finish(&mut w);
    assert_eq!(w.spatial_index().unwrap().work(), before);
}

#[test]
fn native_spatial3d_layers_bounds_enable_flags_and_deletion() {
    let mut w = world();
    let f = SpatialFilter {
        layers: 2,
        ..SpatialFilter::default()
    };
    assert!(query(&w, f).is_empty());
    begin(&mut w);
    write(&mut w, "obj:root", "instance:b", "/layers", 2.);
    write(&mut w, "obj:root", "instance:b", "/max/x", 10.);
    finish(&mut w);
    assert_eq!(
        query(&w, f)
            .iter()
            .map(|h| h.object.as_str())
            .collect::<Vec<_>>(),
        ["obj:root"]
    );
    begin(&mut w);
    w.set_component_enabled(&key("obj:root", "instance:b"), false)
        .unwrap();
    finish(&mut w);
    assert!(query(&w, f).is_empty());
    begin(&mut w);
    w.set_component_enabled(&key("obj:root", "instance:b"), true)
        .unwrap();
    let mut state = w.read_object("obj:root").unwrap().local;
    state.visible = false;
    w.queue_object_state("obj:root".into(), state).unwrap();
    finish(&mut w);
    assert!(
        query(
            &w,
            SpatialFilter {
                include_hidden: false,
                ..f
            }
        )
        .is_empty()
    );
    assert_eq!(query(&w, f).len(), 1);
    begin(&mut w);
    w.queue_structure(vec![StructuralChange::Destroy {
        object: "obj:child".into(),
    }])
    .unwrap();
    finish(&mut w);
    assert_eq!(query(&w, SpatialFilter::default()).len(), 2);
    w.close();
    assert!(w.spatial3d.is_none());
}

#[test]
fn native_spatial3d_failed_changes_leave_index_and_transform_unchanged() {
    let mut w = world();
    let before = query(&w, SpatialFilter::default());
    let work = w.spatial_index().unwrap().work();
    let transforms = w.transforms3d_snapshot();
    let source = w.typed_snapshot();
    for (c, p, v) in [
        ("instance:b", "/min/x", 100.),
        ("instance:b", "/layers", -1.),
        ("instance:b", "/layers", 1.5),
        ("instance:b", "/layers", 4294967296.),
        ("instance:t", "/position/x", 2e9),
    ] {
        begin(&mut w);
        write(&mut w, "obj:root", c, p, v);
        w.end_system().unwrap();
        assert_eq!(w.commit_delta().unwrap_err().code, "SDK_SPATIAL_INVALID");
        assert_eq!(w.transforms3d_snapshot(), transforms);
        assert_eq!(w.spatial3d.as_ref().unwrap().work(), work);
        w.rollback_tick().unwrap();
        assert_eq!(w.typed_snapshot(), source);
        assert_eq!(query(&w, SpatialFilter::default()), before);
    }
    begin(&mut w);
    w.queue_structure(vec![StructuralChange::AddTyped {
        key: key("obj:root", "instance:duplicate"),
        data: bounds(),
    }])
    .unwrap();
    w.end_system().unwrap();
    assert_eq!(w.commit_tick().unwrap_err().code, "SDK_SPATIAL_DUPLICATE");
    w.rollback_tick().unwrap();
    assert_eq!(query(&w, SpatialFilter::default()), before);
}
