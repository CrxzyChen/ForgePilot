use crate::checkpoint_solver_bucket_tests::{at, check};
use crate::{Command, Motion, tests::body};
use ciborium::Value;

fn tree_fixture(dim: u8) -> Value {
    macro_rules! run {
        ($module:ident, $n:literal) => {{
            let mut world = crate::$module::World::new([0.; $n], 8).unwrap();
            for i in 0..8 {
                let mut p = [0.; $n];
                p[0] = i as f32 * 2.;
                world
                    .apply(&[Command::Insert(body(
                        &format!("tree:{i}"),
                        Motion::Dynamic,
                        p,
                    ))])
                    .unwrap();
            }
            world.step(0).unwrap();
            ciborium::from_reader(world.checkpoint().unwrap().payload()).unwrap()
        }};
    }
    if dim == 2 {
        run!(two, 2)
    } else {
        run!(three, 3)
    }
}

#[test]
fn broad_tree_rejects_resealed_topology_and_leaf_map_corruption() {
    for dim in [2, 3] {
        let original = tree_fixture(dim);
        check(&original, dim).unwrap();
        for (path, changed) in [
            ("3/broad_phase/tree/nodes/0/left/children", Value::from(0)),
            ("3/broad_phase/tree/nodes/0/left/data", Value::from(999)),
            (
                "3/broad_phase/tree/nodes/0/left/mins",
                Value::Array(vec![Value::Float(999.); dim as usize]),
            ),
            ("3/broad_phase/tree/parents/1", Value::from(999)),
            ("3/broad_phase/tree/leaf_node_indices/v/0", Value::from(999)),
            ("3/broad_phase/tree/leaf_node_indices/n", Value::from(0)),
            (
                "3/broad_phase/tree/free_wide_nodes",
                Value::Array(vec![Value::from(0)]),
            ),
            (
                "3/broad_phase/prev_updated_leaves",
                Value::Array(vec![Value::from(8192)]),
            ),
        ] {
            let mut value = original.clone();
            *at(&mut value, path) = changed;
            assert_eq!(
                check(&value, dim).unwrap_err().code,
                "PHYSICS_SAVE_BROAD_PHASE_INVALID",
                "{dim}: {path}"
            );
        }
        let mut value = original.clone();
        let left = at(&mut value, "3/broad_phase/tree/nodes/0/left").clone();
        *at(&mut value, "3/broad_phase/tree/nodes/0/right") = left;
        assert!(check(&value, dim).is_err(), "shared subtree");
        let mut value = original.clone();
        let copy = at(&mut value, "3/broad_phase/tree/nodes/0").clone();
        at(&mut value, "3/broad_phase/tree/nodes")
            .as_array_mut()
            .unwrap()
            .push(copy);
        at(&mut value, "3/broad_phase/tree/parents")
            .as_array_mut()
            .unwrap()
            .push(Value::from(0));
        assert!(check(&value, dim).is_err(), "unreachable allocated slot");
    }
}

#[test]
fn broad_pairs_reject_resealed_map_adjacency_and_pending_handles() {
    for dim in [2, 3] {
        let original = crate::checkpoint_solver_bucket_tests::fixture(dim, false);
        check(&original, dim).unwrap();
        for (path, changed) in [
            ("3/broad_phase/pairs/0/0/0/generation", Value::from(999)),
            (
                "3/broad_phase/pair_adjacency/data/0/1",
                Value::Array(vec![]),
            ),
            ("3/broad_phase/pair_adjacency/data/0/0", Value::from(999)),
            ("3/broad_phase/pairs/0/1", Value::from(u64::MAX)),
        ] {
            let mut value = original.clone();
            *at(&mut value, path) = changed;
            assert_eq!(
                check(&value, dim).unwrap_err().code,
                "PHYSICS_SAVE_BROAD_PHASE_INVALID",
                "{dim}: {path}"
            );
        }
        for path in [
            "3/broad_phase/pairs",
            "3/broad_phase/pair_adjacency/data/0/1",
        ] {
            let mut value = original.clone();
            let a = at(&mut value, path).as_array_mut().unwrap();
            a.push(a[0].clone());
            assert!(check(&value, dim).is_err(), "duplicate {path}");
        }
        let mut value = original.clone();
        let mut h = at(&mut value, "3/broad_phase/pairs/0/0/0").clone();
        *at(&mut h, "generation") = Value::from(999);
        *at(&mut value, "3/broad_phase/pending_set_aabb") = Value::Array(vec![h]);
        assert!(check(&value, dim).is_err(), "unknown pending handle");
    }
}

#[test]
fn broad_tree_accepts_empty_single_multi_leaf_and_reinsert_states() {
    macro_rules! run {
        ($module:ident, $n:literal) => {{
            let mut world = crate::$module::World::new([0.; $n], 24).unwrap();
            for round in 0..3 {
                for i in 0..24 {
                    let mut p = [0.; $n];
                    p[0] = i as f32 * 2.;
                    world
                        .apply(&[Command::Insert(body(
                            &format!("leaves:{i}"),
                            Motion::Dynamic,
                            p,
                        ))])
                        .unwrap();
                    world.step((round * 48 + i) as u64).unwrap();
                    let saved = world.checkpoint().unwrap();
                    check(&ciborium::from_reader(saved.payload()).unwrap(), $n).unwrap();
                    assert_eq!(saved.payload(), world.checkpoint().unwrap().payload());
                }
                for i in 0..24 {
                    world
                        .apply(&[Command::Remove {
                            id: format!("leaves:{i}"),
                        }])
                        .unwrap();
                    check(
                        &ciborium::from_reader(world.checkpoint().unwrap().payload()).unwrap(),
                        $n,
                    )
                    .unwrap();
                    world.step((round * 48 + 24 + i) as u64).unwrap();
                    check(
                        &ciborium::from_reader(world.checkpoint().unwrap().payload()).unwrap(),
                        $n,
                    )
                    .unwrap();
                }
            }
        }};
    }
    run!(two, 2);
    run!(three, 3);
}

#[test]
fn broad_pairs_release_on_reused_slots() {
    macro_rules! run {
        ($module:ident, $n:literal) => {{
            let mut world = crate::$module::World::new([0.; $n], 2).unwrap();
            for tick in 0..160 {
                if tick > 0 {
                    world
                        .apply(&[Command::Remove {
                            id: "pairs:a".into(),
                        }])
                        .unwrap();
                    if tick % 2 == 0 {
                        world
                            .apply(&[Command::Remove {
                                id: "pairs:b".into(),
                            }])
                            .unwrap();
                    }
                }
                world
                    .apply(&[Command::Insert(body("pairs:a", Motion::Dynamic, [0.; $n]))])
                    .unwrap();
                let mut p = [0.; $n];
                p[0] = 0.8;
                if tick == 0 || tick % 2 == 0 {
                    world
                        .apply(&[Command::Insert(body("pairs:b", Motion::Dynamic, p))])
                        .unwrap();
                } else {
                    world
                        .apply(&[Command::Pose {
                            id: "pairs:b".into(),
                            position: p,
                            orientation: if $n == 2 {
                                crate::Orientation::Angle(0.)
                            } else {
                                crate::Orientation::Quaternion([0., 0., 0., 1.])
                            },
                        }])
                        .unwrap();
                }
                world.step(tick).unwrap();
                let mut value: Value =
                    ciborium::from_reader(world.checkpoint().unwrap().payload()).unwrap();
                assert_eq!(
                    at(&mut value, "3/broad_phase/pairs")
                        .as_array()
                        .unwrap()
                        .len(),
                    1,
                    "{} cycle {tick}: stale broad pairs",
                    stringify!($module)
                );
                check(&value, $n).unwrap();
            }
        }};
    }
    run!(two, 2);
    run!(three, 3);
}
