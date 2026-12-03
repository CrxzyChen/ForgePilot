use crate::checkpoint_storage::{array, field};
use crate::{Command, Motion, UntrustedCheckpoint, tests::body};
use ciborium::Value;
fn at<'a>(mut v: &'a mut Value, path: &str) -> &'a mut Value {
    for key in path.split('/') {
        v = if let Value::Array(a) = v {
            &mut a[key.parse::<usize>().unwrap()]
        } else {
            &mut v
                .as_map_mut()
                .unwrap()
                .iter_mut()
                .find(|(k, _)| k.as_text() == Some(key))
                .unwrap()
                .1
        };
    }
    v
}
fn check(value: &Value, dimension: u8) -> crate::Result<()> {
    let mut bytes = Vec::new();
    ciborium::into_writer(value, &mut bytes).unwrap();
    let wire = crate::checkpoint_wire::encode(dimension, &bytes).unwrap();
    UntrustedCheckpoint::read(wire.as_slice())
        .unwrap()
        .validate_physical_state()
}
fn fixture() -> Value {
    let mut world = crate::two::World::new([0., 0.], 3).unwrap();
    let mut sensor = body("graph:sensor", Motion::Fixed, [0., 0.]);
    sensor.sensor = true;
    sensor.shape = crate::Shape::Ball { radius: 2. };
    world
        .apply(&[
            Command::Insert(body("graph:a", Motion::Dynamic, [0., 0.])),
            Command::Insert(body("graph:b", Motion::Dynamic, [0.8, 0.])),
            Command::Insert(sensor),
        ])
        .unwrap();
    world.step(0).unwrap();
    ciborium::from_reader(world.checkpoint().unwrap().payload()).unwrap()
}
#[test]
fn graph_rejects_resealed_cycles_dangling_edges_and_collider_indices() {
    let original = fixture();
    check(&original, 2).unwrap();
    for name in ["contact_graph", "intersection_graph"] {
        let base = format!("3/narrow_phase/{name}/graph");
        for (suffix, new) in [
            ("nodes/0/weight/index", Value::from(999)),
            ("nodes/0/next/0", Value::from(999)),
            ("edges/0/node/0", Value::from(999)),
            ("edges/0/next/0", Value::from(0)),
            ("edges/0/prev/0", Value::from(0)),
        ] {
            let mut value = original.clone();
            *at(&mut value, &format!("{base}/{suffix}")) = new;
            assert_eq!(
                check(&value, 2).unwrap_err().code,
                "PHYSICS_SAVE_CONTACT_GRAPH_INVALID",
                "{name}/{suffix}"
            );
        }
        let mut value = original.clone();
        let edges = at(&mut value, &format!("{base}/edges"))
            .as_array_mut()
            .unwrap();
        edges.push(edges[0].clone());
        assert!(check(&value, 2).is_err());
        let mut value = original.clone();
        let nodes = at(&mut value, &format!("{base}/nodes"))
            .as_array_mut()
            .unwrap();
        let h = field(&nodes[0], "weight").unwrap().clone();
        *at(&mut nodes[1], "weight") = h;
        assert!(check(&value, 2).is_err());
    }
    for (path, new) in [
        ("3/narrow_phase/graph_indices/data/0/0", Value::from(999)),
        (
            "3/narrow_phase/graph_indices/data/0/1/contact_graph_index",
            Value::from(999),
        ),
        (
            "3/narrow_phase/graph_indices/data/0/1/intersection_graph_index",
            Value::from(999),
        ),
        (
            "3/narrow_phase/contact_graph/graph/edges/0/weight/collider1/index",
            Value::from(999),
        ),
    ] {
        let mut value = original.clone();
        *at(&mut value, path) = new;
        assert_eq!(
            check(&value, 2).unwrap_err().code,
            "PHYSICS_SAVE_CONTACT_GRAPH_INVALID",
            "{path}"
        );
    }
}
#[test]
fn graph_rejects_resealed_island_contact_link_inconsistency() {
    let original = fixture();
    let mut copy = original.clone();
    let islands = at(&mut copy, "3/islands/persistent/islands/v")
        .as_array()
        .unwrap();
    let island = islands
        .iter()
        .position(|v| {
            !v.is_null()
                && !array(field(v, "contact_links").unwrap())
                    .unwrap()
                    .is_empty()
        })
        .unwrap();
    let link = format!("3/islands/persistent/islands/v/{island}/contact_links");
    for (path, new) in [
        (format!("{link}/0/edge_id"), Value::from(999)),
        (format!("{link}/0/body1/index"), Value::from(999)),
        (
            "3/islands/persistent/contact_link_locs/0/0".into(),
            Value::from(999),
        ),
        (
            "3/islands/persistent/contact_link_locs/0/1".into(),
            Value::from(999),
        ),
    ] {
        let mut value = original.clone();
        *at(&mut value, &path) = new;
        assert_eq!(
            check(&value, 2).unwrap_err().code,
            "PHYSICS_SAVE_CONTACT_GRAPH_INVALID",
            "{path}"
        );
    }
    let mut value = original.clone();
    at(&mut value, &link).as_array_mut().unwrap().clear();
    at(&mut value, "3/islands/persistent/contact_link_locs")
        .as_array_mut()
        .unwrap()
        .clear();
    assert_eq!(
        check(&value, 2).unwrap_err().code,
        "PHYSICS_SAVE_CONTACT_GRAPH_INVALID"
    );
    let mut value = original.clone();
    let links = at(&mut value, &link).as_array_mut().unwrap();
    links.push(links[0].clone());
    assert_eq!(
        check(&value, 2).unwrap_err().code,
        "PHYSICS_SAVE_CONTACT_GRAPH_INVALID"
    );
}
#[test]
fn graph_accepts_contact_sensor_deletion_and_reuse_in_both_dimensions() {
    macro_rules! run {
        ($module:ident,$n:literal) => {{
            let mut world = crate::$module::World::new([0.; $n], 3).unwrap();
            let mut sensor = body("graph:sensor", Motion::Fixed, [0.; $n]);
            sensor.sensor = true;
            sensor.shape = crate::Shape::Ball { radius: 2. };
            let mut near = [0.; $n];
            near[0] = 0.8;
            world
                .apply(&[
                    Command::Insert(body("graph:a", Motion::Dynamic, [0.; $n])),
                    Command::Insert(body("graph:b", Motion::Dynamic, near)),
                    Command::Insert(sensor.clone()),
                ])
                .unwrap();
            world.step(0).unwrap();
            let check_world = |w: &crate::$module::World| {
                let saved = w.checkpoint().unwrap();
                let work = w.work();
                UntrustedCheckpoint::read(saved.encode_untrusted().unwrap().as_slice())
                    .unwrap()
                    .validate_physical_state()
                    .unwrap();
                assert_eq!(w.work(), work);
            };
            check_world(&world);
            let value: Value =
                ciborium::from_reader(world.checkpoint().unwrap().payload()).unwrap();
            let narrow = field(&array(&value).unwrap()[3], "narrow_phase").unwrap();
            for name in ["contact_graph", "intersection_graph"] {
                assert!(
                    !array(
                        field(
                            field(field(narrow, name).unwrap(), "graph").unwrap(),
                            "edges"
                        )
                        .unwrap()
                    )
                    .unwrap()
                    .is_empty()
                );
            }
            world
                .apply(&[Command::Remove {
                    id: "graph:sensor".into(),
                }])
                .unwrap();
            check_world(&world);
            world.apply(&[Command::Insert(sensor)]).unwrap();
            check_world(&world);
            world.step(1).unwrap();
            check_world(&world);
            world
                .apply(&[Command::Remove {
                    id: "graph:a".into(),
                }])
                .unwrap();
            check_world(&world);
            world
                .apply(&[Command::Insert(body("graph:a", Motion::Dynamic, [0.; $n]))])
                .unwrap();
            check_world(&world);
            world.step(2).unwrap();
            check_world(&world);
        }};
    }
    run!(two, 2);
    run!(three, 3);
}
