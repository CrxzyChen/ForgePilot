use super::*;
use crate::native_components::{ComponentData, FieldWrite, StructuralChange};
use crate::native_object_graph::ObjectState;
use crate::native_schema::ComponentSchemas;
use serde_json::{Value, json};
use std::{collections::BTreeSet, rc::Rc};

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
fn world() -> ResidentComponents<ComponentSchemas> {
    let ids = ["obj:root", "obj:child", "obj:leaf", "obj:static"];
    ResidentComponents::open_typed(
        ids.iter().map(|s| (*s).into()).collect(),
        vec![
            (
                key(ids[0]),
                data([3., 4., 5.], [10., 20., 30.], [2., 1., -1.]),
            ),
            (
                key(ids[1]),
                data([2., 1., 0.], [40., 15., -20.], [1., 3., 1.]),
            ),
            (key(ids[2]), data([1., 2., 3.], [0., 0., 90.], [1., 1., 1.])),
            (key(ids[3]), data([100., 0., 0.], [0.; 3], [1.; 3])),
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
                    state(if i == 1 || i == 2 {
                        Some(ids[i - 1].into())
                    } else {
                        None
                    }),
                )
            })
            .collect(),
    )
    .unwrap()
    .with_transforms3d()
    .unwrap()
}
fn begin(w: &mut ResidentComponents<ComponentSchemas>) {
    w.begin_tick(w.tick()).unwrap();
    w.begin_system_access(Rc::new(BTreeSet::new()), Some("obj".into()))
        .unwrap();
}
fn write(w: &mut ResidentComponents<ComponentSchemas>, id: &str, pointer: &str, value: f64) {
    w.write_batch(vec![FieldWrite {
        key: key(id),
        pointer: pointer.into(),
        value: json!(value),
    }])
    .unwrap();
}
fn finish(w: &mut ResidentComponents<ComponentSchemas>) -> super::super::WorldDelta {
    w.end_system().unwrap();
    w.commit_delta().unwrap()
}
fn reference_point(
    w: &ResidentComponents<ComponentSchemas>,
    id: &str,
    mut point: [f64; 3],
) -> [f64; 3] {
    let metadata = w.object_metadata().unwrap();
    let values = w.typed_snapshot();
    let mut current = Some(id.to_owned());
    while let Some(id) = current {
        if let Some((_, record)) = values.iter().find(|(k, r)| {
            k.object == id && r.component_type.as_deref() == Some("core:transform3d")
        }) {
            if record.enabled {
                let v = &record.value;
                let read = |group: &str, axis: &str| v[group][axis].as_f64().unwrap();
                for (i, axis) in ["x", "y", "z"].into_iter().enumerate() {
                    point[i] *= read("scale", axis);
                }
                // Independent geometric rotations, no matrix or quaternion helper.
                for (axis, a, b) in [("x", 1, 2), ("y", 2, 0), ("z", 0, 1)] {
                    let angle = read("rotation", axis).to_radians();
                    let (x, y) = (point[a], point[b]);
                    point[a] = angle.cos() * x - angle.sin() * y;
                    point[b] = angle.sin() * x + angle.cos() * y;
                }
                for (i, axis) in ["x", "y", "z"].into_iter().enumerate() {
                    point[i] += read("position", axis);
                }
            }
        }
        current = metadata[&id].local.parent.clone();
    }
    point
}
fn compare(w: &ResidentComponents<ComponentSchemas>) {
    for (id, m) in w.transforms3d_snapshot().unwrap() {
        for point in [[0., 0., 0.], [1., 0., 0.], [0., 1., 0.], [0., 0., 1.]] {
            let expected = reference_point(w, &id, point);
            for a in 0..3 {
                let actual = m[a] * point[0] + m[3 + a] * point[1] + m[6 + a] * point[2] + m[9 + a];
                assert!(
                    (actual - expected[a]).abs() < 1e-10,
                    "{id} {a}: {actual} != {}",
                    expected[a]
                );
            }
        }
    }
    let rebuilt = ResidentComponents::open_typed(w.objects(), w.typed_snapshot(), schema())
        .unwrap()
        .with_object_records(w.object_metadata().unwrap())
        .unwrap()
        .with_transforms3d()
        .unwrap();
    assert_eq!(w.transforms3d_snapshot(), rebuilt.transforms3d_snapshot());
}

#[test]
fn native_transform3d_incremental_reference_static_reparent_disable_delete() {
    let mut w = world();
    compare(&w);
    let static_before = w.transforms3d_snapshot().unwrap()["obj:static"];
    for step in 0..32 {
        begin(&mut w);
        write(&mut w, "obj:root", "/position/x", 10. + f64::from(step));
        let d = finish(&mut w);
        assert_eq!(d.transform3d_computations, Some(3));
        assert_eq!(d.transforms3d.unwrap().len(), 3);
        assert_eq!(
            w.transforms3d_snapshot().unwrap()["obj:static"],
            static_before
        );
        compare(&w);
    }
    begin(&mut w);
    write(&mut w, "obj:root", "/position/x", 41.);
    assert_eq!(finish(&mut w).transform3d_computations, Some(0));
    begin(&mut w);
    w.queue_object_state("obj:child".into(), state(Some("obj:static".into())))
        .unwrap();
    assert_eq!(finish(&mut w).transform3d_computations, Some(2));
    compare(&w);
    begin(&mut w);
    w.set_component_enabled(&key("obj:child"), false).unwrap();
    assert_eq!(finish(&mut w).transform3d_computations, Some(2));
    compare(&w);
    begin(&mut w);
    w.queue_structure(vec![StructuralChange::Destroy {
        object: "obj:child".into(),
    }])
    .unwrap();
    let d = finish(&mut w);
    assert_eq!(d.transform3d_computations, Some(0));
    assert_eq!(d.transforms3d.unwrap().len(), 2);
    compare(&w);
    w.close();
    assert!(w.transforms3d_snapshot().is_none());
}

#[test]
fn native_transform3d_failure_publishes_neither_dimension() {
    let mut w = world();
    let before = w.transforms3d_snapshot();
    let before2d = w.transforms2d_snapshot();
    let source = w.typed_snapshot();
    begin(&mut w);
    w.queue_structure(vec![StructuralChange::AddTyped {
        key: ComponentKey {
            object: "obj:root".into(),
            component: "instance:2d".into(),
        },
        data: ComponentData {
            enabled: true,
            component_type: Some("core:transform2d".into()),
            value: json!({"position":{"x":99,"y":0},"rotation":0,"scale":{"x":1,"y":1}}),
        },
    }])
    .unwrap();
    write(&mut w, "obj:root", "/scale/x", 1e308);
    write(&mut w, "obj:child", "/scale/x", 1e308);
    w.end_system().unwrap();
    assert_eq!(
        w.commit_delta().unwrap_err().code,
        "SDK_TRANSFORM_NONFINITE"
    );
    assert_eq!(w.transforms2d_snapshot(), before2d);
    assert_eq!(w.transforms3d_snapshot(), before);
    w.rollback_tick().unwrap();
    assert_eq!(w.typed_snapshot(), source);
    begin(&mut w);
    w.queue_structure(vec![StructuralChange::AddTyped {
        key: ComponentKey {
            object: "obj:root".into(),
            component: "instance:duplicate".into(),
        },
        data: data([0.; 3], [0.; 3], [1.; 3]),
    }])
    .unwrap();
    w.end_system().unwrap();
    assert_eq!(w.commit_tick().unwrap_err().code, "SDK_TRANSFORM_DUPLICATE");
    w.rollback_tick().unwrap();
    assert_eq!(w.transforms3d_snapshot(), before);
}
