use super::*;
use crate::{
    native_components::{ComponentData, FieldWrite, StructuralChange},
    native_object_graph::ObjectState,
    native_schema::ComponentSchemas,
};
use serde_json::json;
use std::rc::Rc;
fn schema() -> ComponentSchemas {
    ComponentSchemas::from_json(include_bytes!(
        "../../../../../fixtures/r10/native-render-2d/capabilities/native-components.json"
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
fn begin(world: &mut ResidentComponents<ComponentSchemas>) {
    world.begin_tick(world.tick()).unwrap();
    world
        .begin_system_access(Rc::new(BTreeSet::new()), Some("obj".into()))
        .unwrap();
}
fn write(world: &mut ResidentComponents<ComponentSchemas>, id: &str, pointer: &str, value: f64) {
    world
        .write_batch(vec![FieldWrite {
            key: key(id),
            pointer: pointer.into(),
            value: json!(value),
        }])
        .unwrap();
}
fn finish(world: &mut ResidentComponents<ComponentSchemas>) -> super::super::WorldDelta {
    world.end_system().unwrap();
    world.commit_delta().unwrap()
}
fn near(a: f64, b: f64) {
    assert!((a - b).abs() < 1e-10, "{a} != {b}");
}

#[test]
fn native_transform2d_affine_incremental_reparent_and_delete() {
    let mut w = world();
    let first = w.transforms2d_snapshot().unwrap();
    let m = first["obj:child"];
    near(m[0] * m[2] + m[1] * m[3], -1.5); // Shear must not be lost by decomposing TRS.
    near(first["obj:leaf"][4], 7. + 2_f64.sqrt());
    begin(&mut w);
    write(&mut w, "obj:root", "/position/x", 10.);
    let changed = finish(&mut w);
    assert_eq!(changed.transform_computations, Some(3));
    assert_eq!(changed.transforms2d.unwrap().len(), 3);
    assert_eq!(
        w.transforms2d_snapshot().unwrap()["obj:other"],
        first["obj:other"]
    );
    begin(&mut w);
    write(&mut w, "obj:root", "/position/x", 10.);
    let unchanged = finish(&mut w);
    assert_eq!(unchanged.transform_computations, Some(0));
    assert!(unchanged.transforms2d.unwrap().is_empty());
    begin(&mut w);
    let mut s = w.read_object("obj:root").unwrap().local;
    s.visible = false;
    w.queue_object_state("obj:root".into(), s).unwrap();
    assert_eq!(finish(&mut w).transform_computations, Some(0));
    begin(&mut w);
    w.queue_object_state("obj:leaf".into(), state(Some("obj:other".into())))
        .unwrap();
    assert_eq!(finish(&mut w).transform_computations, Some(1));
    near(w.transforms2d_snapshot().unwrap()["obj:leaf"][4], 101.);
    begin(&mut w);
    w.queue_structure(vec![StructuralChange::Remove {
        key: key("obj:child"),
    }])
    .unwrap();
    assert_eq!(finish(&mut w).transform_computations, Some(1));
    near(w.transforms2d_snapshot().unwrap()["obj:child"][4], 10.);
    begin(&mut w);
    w.queue_structure(vec![StructuralChange::Destroy {
        object: "obj:root".into(),
    }])
    .unwrap();
    let removed = finish(&mut w);
    assert_eq!(removed.transform_computations, Some(0));
    assert!(
        removed
            .transforms2d
            .unwrap()
            .iter()
            .all(|(_, v)| v.is_none())
    );
    assert_eq!(w.transforms2d_snapshot().unwrap().len(), 2);
    w.close();
    assert!(w.transforms2d_snapshot().is_none());
}

#[test]
fn native_transform2d_deep_chain_and_nonfinite_reject_atomically() {
    let ids: Vec<String> = (0..1024).map(|i| format!("obj:n{i}")).collect();
    let mut w = ResidentComponents::open_typed(
        ids.clone(),
        ids.iter()
            .map(|id| (key(id), transform(1., 0., 0., 1., 1.)))
            .collect(),
        schema(),
    )
    .unwrap()
    .with_object_states(
        ids.iter()
            .enumerate()
            .map(|(i, id)| (id.clone(), state(i.checked_sub(1).map(|p| ids[p].clone()))))
            .collect(),
    )
    .unwrap();
    near(w.transforms2d_snapshot().unwrap()[&ids[1023]][4], 1024.);
    begin(&mut w);
    write(&mut w, &ids[0], "/position/x", 2.);
    assert_eq!(finish(&mut w).transform_computations, Some(1024));
    near(w.transforms2d_snapshot().unwrap()[&ids[1023]][4], 1025.);
    let before = w.transforms2d_snapshot();
    let components = w.snapshot();
    begin(&mut w);
    for id in ids.iter().take(32) {
        write(&mut w, id, "/scale/x", 1_000_000_000_000.);
    }
    w.end_system().unwrap();
    assert_eq!(
        w.commit_delta().unwrap_err().code,
        "SDK_TRANSFORM_NONFINITE"
    );
    w.rollback_tick().unwrap();
    assert_eq!(w.transforms2d_snapshot(), before);
    assert_eq!(w.snapshot(), components);
}

#[test]
fn native_transform2d_incremental_matches_independent_matrix_reference() {
    fn multiply(a: [[f64; 3]; 3], b: [[f64; 3]; 3]) -> [[f64; 3]; 3] {
        std::array::from_fn(|r| std::array::from_fn(|c| (0..3).map(|k| a[r][k] * b[k][c]).sum()))
    }
    fn reference(w: &ResidentComponents<ComponentSchemas>, id: &str) -> Affine2D {
        let graph = w.object_graph.as_ref().unwrap();
        let mut path = Vec::new();
        let mut current = Some(id.to_owned());
        while let Some(id) = current {
            current = graph.get(&id).unwrap().local.parent.clone();
            path.push(id);
        }
        let mut matrix = [[1., 0., 0.], [0., 1., 0.], [0., 0., 1.]];
        for id in path.into_iter().rev() {
            let value = &w.records[&key(&id)].value;
            let n = |p: &str| value.pointer(p).unwrap().as_f64().unwrap();
            let angle = n("/rotation") * std::f64::consts::PI / 180.;
            let translation = [
                [1., 0., n("/position/x")],
                [0., 1., n("/position/y")],
                [0., 0., 1.],
            ];
            let rotation = [
                [angle.cos(), -angle.sin(), 0.],
                [angle.sin(), angle.cos(), 0.],
                [0., 0., 1.],
            ];
            let scale = [
                [n("/scale/x"), 0., 0.],
                [0., n("/scale/y"), 0.],
                [0., 0., 1.],
            ];
            matrix = multiply(matrix, multiply(multiply(translation, rotation), scale));
        }
        [
            matrix[0][0],
            matrix[1][0],
            matrix[0][1],
            matrix[1][1],
            matrix[0][2],
            matrix[1][2],
        ]
    }
    let mut w = world();
    for tick in 0..32 {
        begin(&mut w);
        write(&mut w, "obj:root", "/rotation", f64::from(tick) * 11.);
        write(&mut w, "obj:child", "/scale/y", 1. + f64::from(tick) / 20.);
        w.queue_object_state(
            "obj:leaf".into(),
            state(Some(
                if tick % 2 == 0 {
                    "obj:child"
                } else {
                    "obj:other"
                }
                .into(),
            )),
        )
        .unwrap();
        finish(&mut w);
        for (id, actual) in w.transforms2d_snapshot().unwrap() {
            let expected = reference(&w, &id);
            for (a, b) in actual.into_iter().zip(expected) {
                near(a, b);
            }
        }
    }
}

#[test]
fn component_enabled_transform_recomputes_only_affected_subtree() {
    let mut w = world();
    let original = w.transforms2d_snapshot().unwrap();
    begin(&mut w);
    w.set_component_enabled(&key("obj:root"), false).unwrap();
    let delta = finish(&mut w);
    assert_eq!(delta.transform_computations, Some(3));
    assert_eq!(w.transforms2d_snapshot().unwrap()["obj:root"], IDENTITY);
    assert_eq!(
        w.transforms2d_snapshot().unwrap()["obj:other"],
        original["obj:other"]
    );
    begin(&mut w);
    w.set_component_enabled(&key("obj:root"), false).unwrap();
    assert_eq!(finish(&mut w).transform_computations, Some(0));
    begin(&mut w);
    w.set_component_enabled(&key("obj:root"), true).unwrap();
    w.rollback_tick().unwrap();
    assert_eq!(w.transforms2d_snapshot().unwrap()["obj:root"], IDENTITY);
    begin(&mut w);
    w.set_component_enabled(&key("obj:root"), true).unwrap();
    assert_eq!(finish(&mut w).transform_computations, Some(3));
    assert_eq!(w.transforms2d_snapshot().unwrap(), original);
}
