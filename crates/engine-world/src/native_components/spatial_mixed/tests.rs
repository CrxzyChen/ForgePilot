use super::*;
use crate::native_components::{ComponentData, ComponentKey, FieldWrite, StructuralChange};
use crate::native_object_graph::ObjectState;
use crate::native_schema::ComponentSchemas;
use crate::native_spatial::{Aabb, SpatialFilter};
use serde_json::{Value, json};
use std::{collections::BTreeSet, rc::Rc};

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
fn write(
    world: &mut ResidentComponents<ComponentSchemas>,
    object: &str,
    component: &str,
    pointer: &str,
    value: f64,
) {
    world
        .write_batch(vec![FieldWrite {
            key: key(object, component),
            pointer: pointer.into(),
            value: json!(value),
        }])
        .unwrap();
}
fn hits(world: &ResidentComponents<ComponentSchemas>, space: SpatialSpace, x: f64) -> Vec<String> {
    world
        .spatial_index_in(space)
        .unwrap()
        .nearest([x, 0., 0.], 0., SpatialFilter::default(), 256)
        .unwrap()
        .hits
        .into_iter()
        .map(|h| h.object)
        .collect()
}
fn assert_rebuild(world: &ResidentComponents<ComponentSchemas>) {
    let rebuilt = ResidentComponents::open_typed(
        world.object_metadata().unwrap().keys().cloned().collect(),
        world.typed_snapshot(),
        schema(),
    )
    .unwrap()
    .with_object_records(world.object_metadata().unwrap())
    .unwrap()
    .with_mixed_spatial_indexes()
    .unwrap();
    assert_eq!(
        world.transforms2d_snapshot(),
        rebuilt.transforms2d_snapshot()
    );
    assert_eq!(
        world.transforms3d_snapshot(),
        rebuilt.transforms3d_snapshot()
    );
    for space in [SpatialSpace::Two, SpatialSpace::Three] {
        let a = world.spatial_index_in(space).unwrap();
        let b = rebuilt.spatial_index_in(space).unwrap();
        let filter = SpatialFilter::default();
        assert_eq!(
            a.nearest([0.; 3], 1000., filter, 256).unwrap().hits,
            b.nearest([0.; 3], 1000., filter, 256).unwrap().hits
        );
        let region = Aabb {
            min: [-1000.; 3],
            max: [1000.; 3],
        };
        assert_eq!(
            a.region(region, filter, 256).unwrap().hits,
            b.region(region, filter, 256).unwrap().hits
        );
        assert_eq!(
            a.ray([-1000., 0., 0.], [1., 0., 0.], 2000., filter, 256)
                .unwrap()
                .hits,
            b.ray([-1000., 0., 0.], [1., 0., 0.], 2000., filter, 256)
                .unwrap()
                .hits
        );
    }
}

#[test]
fn mixed_indexes_isolate_dimensions_and_reuse_unchanged_data() {
    let mut world = world();
    assert_eq!(
        world.spatial_index().unwrap_err().code,
        "SDK_SPATIAL_SPACE_REQUIRED"
    );
    assert_eq!(hits(&world, SpatialSpace::Two, 10.), vec!["obj:child"]);
    assert_eq!(hits(&world, SpatialSpace::Three, 100.), vec!["obj:child"]);
    assert!(hits(&world, SpatialSpace::Two, 100.).is_empty());
    assert!(hits(&world, SpatialSpace::Three, 10.).is_empty());
    for (component, space, other) in [
        ("instance:t2", SpatialSpace::Two, SpatialSpace::Three),
        ("instance:t3", SpatialSpace::Three, SpatialSpace::Two),
    ] {
        let before = world.spatial_index_in(space).unwrap().work();
        let untouched = world.spatial_index_in(other).unwrap().work();
        begin(&mut world);
        write(&mut world, "obj:root", component, "/position/x", 20.);
        world.end_system().unwrap();
        let delta = world.commit_delta().unwrap();
        let (changed, unchanged) = match space {
            SpatialSpace::Two => (
                delta.transforms2d.unwrap().len(),
                delta.transforms3d.unwrap().len(),
            ),
            SpatialSpace::Three => (
                delta.transforms3d.unwrap().len(),
                delta.transforms2d.unwrap().len(),
            ),
        };
        assert_eq!((changed, unchanged), (2, 0));
        assert_eq!(
            world.spatial_index_in(space).unwrap().work().updates - before.updates,
            1
        );
        assert_eq!(world.spatial_index_in(other).unwrap().work(), untouched);
        assert_rebuild(&world);
    }
    let before =
        [SpatialSpace::Two, SpatialSpace::Three].map(|s| world.spatial_index_in(s).unwrap().work());
    begin(&mut world);
    world.end_system().unwrap();
    let delta = world.commit_delta().unwrap();
    assert_eq!(delta.transform_computations, Some(0));
    assert_eq!(delta.transform3d_computations, Some(0));
    assert_eq!(
        [SpatialSpace::Two, SpatialSpace::Three].map(|s| world.spatial_index_in(s).unwrap().work()),
        before
    );
}

#[test]
fn mixed_failure_never_publishes_either_index_and_destroy_removes_both() {
    for (component, pointer) in [("instance:shape", "/size/x"), ("instance:bounds", "/max/x")] {
        let mut world = world();
        let before = world.typed_snapshot();
        let matrices2 = world.transforms2d_snapshot();
        let matrices3 = world.transforms3d_snapshot();
        let work = [SpatialSpace::Two, SpatialSpace::Three]
            .map(|s| world.spatial_index_in(s).unwrap().work());
        begin(&mut world);
        write(&mut world, "obj:root", "instance:t2", "/position/x", 30.);
        write(&mut world, "obj:root", "instance:t3", "/position/x", 300.);
        write(&mut world, "obj:child", component, pointer, -10.);
        world.end_system().unwrap();
        assert_eq!(
            world.commit_delta().unwrap_err().code,
            "SDK_SPATIAL_INVALID"
        );
        world.rollback_tick().unwrap();
        assert_eq!(world.typed_snapshot(), before);
        assert_eq!(world.transforms2d_snapshot(), matrices2);
        assert_eq!(world.transforms3d_snapshot(), matrices3);
        assert_eq!(
            [SpatialSpace::Two, SpatialSpace::Three]
                .map(|s| world.spatial_index_in(s).unwrap().work()),
            work
        );
        assert_rebuild(&world);
        begin(&mut world);
        world
            .queue_structure(vec![StructuralChange::Destroy {
                object: "obj:root".into(),
            }])
            .unwrap();
        world.end_system().unwrap();
        world.commit_delta().unwrap();
        assert!(hits(&world, SpatialSpace::Two, 10.).is_empty());
        assert!(hits(&world, SpatialSpace::Three, 100.).is_empty());
        assert_rebuild(&world);
    }
}
