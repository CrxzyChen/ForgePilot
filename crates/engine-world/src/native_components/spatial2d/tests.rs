use super::*;
use crate::native_components::{ComponentData, FieldWrite, StructuralChange};
use crate::native_object_graph::ObjectState;
use crate::native_schema::ComponentSchemas;
use crate::native_spatial::SpatialFilter;
use serde_json::json;
use std::rc::Rc;

fn schema() -> ComponentSchemas {
    ComponentSchemas::from_json(include_bytes!(
        "../../../../../fixtures/r10/native-render-2d/capabilities/native-components.json"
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
fn write(
    w: &mut ResidentComponents<ComponentSchemas>,
    id: &str,
    component: &str,
    pointer: &str,
    value: f64,
) {
    w.write_batch(vec![FieldWrite {
        key: key(id, component),
        pointer: pointer.into(),
        value: json!(value),
    }])
    .unwrap();
}
fn finish(w: &mut ResidentComponents<ComponentSchemas>) {
    w.end_system().unwrap();
    w.commit_delta().unwrap();
}
fn all(w: &ResidentComponents<ComponentSchemas>, filter: SpatialFilter) -> Vec<String> {
    w.spatial_index2d()
        .unwrap()
        .region(
            Aabb {
                min: [-1000.0, -1000.0, 0.0],
                max: [1000.0, 1000.0, 0.0],
            },
            filter,
            256,
        )
        .unwrap()
        .hits
        .into_iter()
        .map(|h| h.object)
        .collect()
}

#[test]
fn committed_spatial_hierarchy_matches_corners_and_rebuild() {
    let mut w = world();
    let before = w.spatial_index2d().unwrap().work();
    begin(&mut w);
    assert_eq!(
        w.spatial_index2d().unwrap_err().code,
        "SDK_LIFECYCLE_INVALID"
    );
    write(&mut w, "obj:root", "instance:t", "/position/x", 20.0);
    finish(&mut w);
    assert_eq!(
        w.spatial_index2d().unwrap().work().updates - before.updates,
        3
    );
    let transforms = w.transforms2d_snapshot().unwrap();
    // Independent oracle transforms all four corners, rather than reproducing
    // the absolute-coefficient extents algorithm used by the adapter.
    let mut reference = SpatialIndex::default();
    for (id, m) in transforms {
        let corners = [(-1.0, -2.0), (-1.0, 2.0), (1.0, -2.0), (1.0, 2.0)]
            .map(|(x, y)| [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5], 0.0]);
        let bounds = Aabb {
            min: std::array::from_fn(|a| {
                corners.iter().map(|p| p[a]).fold(f64::INFINITY, f64::min)
            }),
            max: std::array::from_fn(|a| {
                corners
                    .iter()
                    .map(|p| p[a])
                    .fold(f64::NEG_INFINITY, f64::max)
            }),
        };
        reference
            .upsert(
                &id,
                SpatialEntry {
                    bounds,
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
        .with_spatial_index2d()
        .unwrap();
    for x in -30..120 {
        let point = [f64::from(x), 2.0, 0.0];
        let actual = w
            .spatial_index2d()
            .unwrap()
            .nearest(point, 1000.0, SpatialFilter::default(), 256)
            .unwrap()
            .hits;
        let expected = reference
            .nearest(point, 1000.0, SpatialFilter::default(), 256)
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
                .spatial_index2d()
                .unwrap()
                .nearest(point, 1000.0, SpatialFilter::default(), 256)
                .unwrap()
                .hits
        );
    }
    let unchanged = w.spatial_index2d().unwrap().work();
    begin(&mut w);
    finish(&mut w);
    assert_eq!(w.spatial_index2d().unwrap().work(), unchanged);
}

#[test]
fn committed_spatial_filters_shape_changes_delete_and_close() {
    let mut w = world();
    let f = SpatialFilter {
        include_hidden: false,
        ..SpatialFilter::default()
    };
    begin(&mut w);
    let mut state = w.read_object("obj:root").unwrap().local;
    state.visible = false;
    w.queue_object_state("obj:root".into(), state).unwrap();
    finish(&mut w);
    assert_eq!(all(&w, f), ["obj:static"]);
    assert_eq!(all(&w, SpatialFilter::default()).len(), 4);
    begin(&mut w);
    w.set_component_enabled(&key("obj:static", "instance:s"), false)
        .unwrap();
    finish(&mut w);
    assert!(all(&w, f).is_empty());
    begin(&mut w);
    w.set_component_enabled(&key("obj:static", "instance:s"), true)
        .unwrap();
    write(&mut w, "obj:static", "instance:s", "/size/x", 20.0);
    finish(&mut w);
    assert_eq!(
        w.spatial_index2d()
            .unwrap()
            .nearest([90.0, 1.0, 0.0], 0.0, f, 1)
            .unwrap()
            .hits[0]
            .object,
        "obj:static"
    );
    begin(&mut w);
    w.queue_structure(vec![StructuralChange::Destroy {
        object: "obj:child".into(),
    }])
    .unwrap();
    finish(&mut w);
    assert_eq!(
        all(&w, SpatialFilter::default()),
        ["obj:root", "obj:static"]
    );
    w.close();
    assert!(w.spatial2d.is_none());
    assert!(w.spatial_index2d().is_err());
}

#[test]
fn rejected_spatial_commit_rolls_back_all_derived_state() {
    let mut w = world();
    let transforms = w.transforms2d_snapshot();
    let before = w.spatial_index2d().unwrap().work();
    let source = w.typed_snapshot();
    begin(&mut w);
    write(
        &mut w,
        "obj:root",
        "instance:t",
        "/position/x",
        2_000_000_000.0,
    );
    w.end_system().unwrap();
    assert_eq!(w.commit_delta().unwrap_err().code, "SDK_SPATIAL_INVALID");
    assert_eq!(w.spatial2d.as_ref().unwrap().work(), before);
    assert_eq!(w.transforms2d_snapshot(), transforms);
    w.rollback_tick().unwrap();
    assert_eq!(w.typed_snapshot(), source);
    assert_eq!(w.spatial_index2d().unwrap().work(), before);
    begin(&mut w);
    write(&mut w, "obj:root", "instance:t", "/position/x", 10.0);
    w.end_system().unwrap();
    w.commit_tick().unwrap();
    assert_eq!(
        w.spatial_index2d().unwrap().work().updates - before.updates,
        3
    );
}
