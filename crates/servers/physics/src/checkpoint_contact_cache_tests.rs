use crate::checkpoint_solver_bucket_tests::{at, check, fixture};
use crate::{Command, Motion, Shape, UntrustedCheckpoint, tests::body};
use ciborium::Value;

const RIGID: &str = "3/narrow_phase/contact_graph/graph/edges/0/weight/contacts/Rigid";

#[test]
fn contact_cache_rejects_resealed_geometry_ids_and_workspace() {
    for dim in [2, 3] {
        let original = fixture(dim, false);
        check(&original, dim).unwrap();
        for (suffix, changed) in [
            ("workspace", Value::Map(vec![])),
            ("manifolds/0/subshape1", Value::from(1)),
            ("manifolds/0/subshape_poses", Value::Map(vec![])),
            (
                "manifolds/0/local_n1",
                Value::Array(vec![Value::Float(2.); dim as usize]),
            ),
            ("manifolds/0/points/0/fid1", Value::from(u64::MAX)),
            (
                "manifolds/0/points/0/data/tangent_impulse",
                Value::Float(0.),
            ),
            ("manifolds/0/data/user_data", Value::from(1)),
            ("manifolds/0/data/solver_flags", Value::from(3)),
            ("manifolds/0/data/friction", Value::Float(-0.5)),
            ("manifolds/0/data/restitution", Value::Float(1.5)),
            ("manifolds/0/data/relative_dominance", Value::from(32768)),
            (
                "manifolds/0/data/solver_contacts/0/contact_id/0",
                Value::from(0x8000_0001u32),
            ),
            (
                "manifolds/0/data/solver_contacts/0/anchor1",
                Value::Array(vec![Value::Float(0.)]),
            ),
            ("manifolds/0/data/rigid_body2", Value::Null),
        ] {
            let mut v = original.clone();
            *at(&mut v, &format!("{RIGID}/{suffix}")) = changed;
            assert!(check(&v, dim).is_err(), "{dim}: {suffix}");
        }
        let mut v = original.clone();
        let contacts = at(&mut v, &format!("{RIGID}/manifolds/0/data/solver_contacts"))
            .as_array_mut()
            .unwrap();
        contacts.push(contacts[0].clone());
        assert!(check(&v, dim).is_err(), "duplicate tracked point selection");
        let mut v = original.clone();
        *at(
            &mut v,
            "3/narrow_phase/contact_graph/graph/edges/0/weight/event_status",
        ) = Value::from(4);
        assert!(check(&v, dim).is_err());
        if dim == 2 {
            let mut v = original.clone();
            let points = at(&mut v, &format!("{RIGID}/manifolds/0/points"))
                .as_array_mut()
                .unwrap();
            while points.len() < 3 {
                points.push(points[0].clone());
            }
            assert!(check(&v, dim).is_err(), "2D inline point capacity");
        }
    }
}

#[test]
fn contact_cache_rejects_resealed_recycle_rotations_and_limits() {
    for dim in [2, 3] {
        let original = fixture(dim, false);
        for (suffix, changed) in [
            ("max_extent", Value::Float(-1.)),
            ("max_drift", Value::Float(-1.)),
            ("pos12/translation", Value::Array(vec![Value::Float(0.)])),
            (
                if dim == 2 { "rot1/re" } else { "rot1/0" },
                Value::Float(2.),
            ),
            (
                if dim == 2 { "rot2/im" } else { "rot2/1" },
                Value::Float(2.),
            ),
            (
                if dim == 2 {
                    "pos12/rotation/re"
                } else {
                    "pos12/rotation/2"
                },
                Value::Float(2.),
            ),
        ] {
            let mut v = original.clone();
            let recycle = format!("{RIGID}/recycle_state");
            assert!(!at(&mut v, &recycle).is_null());
            *at(&mut v, &format!("{recycle}/{suffix}")) = changed;
            assert!(check(&v, dim).is_err(), "{dim}: {suffix}");
        }
    }
}

#[test]
fn contact_cache_accepts_evolving_primitive_shape_matrix_without_mutation() {
    macro_rules! run {
        ($module:ident, $n:literal, $shapes:expr) => {{
            let shapes = $shapes;
            for first in &shapes {
                for second in &shapes {
                    let mut gravity = [0.; $n];
                    gravity[1] = -9.81;
                    let mut world = crate::$module::World::new(gravity, 2).unwrap();
                    let mut p = [0.; $n];
                    p[1] = 0.8;
                    let mut a = body("cache:a", Motion::Dynamic, p);
                    a.shape = first.clone();
                    let mut b = body("cache:b", Motion::Fixed, [0.; $n]);
                    b.shape = second.clone();
                    world
                        .apply(&[Command::Insert(a), Command::Insert(b)])
                        .unwrap();
                    for tick in 0..32 {
                        world.step(tick).unwrap();
                        let saved = world.checkpoint().unwrap();
                        let wire = saved.encode_untrusted().unwrap();
                        UntrustedCheckpoint::read(wire.as_slice())
                            .unwrap()
                            .validate_physical_state()
                            .unwrap();
                        assert_eq!(saved.payload(), world.checkpoint().unwrap().payload());
                    }
                }
            }
        }};
    }
    run!(
        two,
        2,
        vec![
            Shape::Ball { radius: 0.5 },
            Shape::Box {
                half_extents: [0.5; 2]
            }
        ]
    );
    run!(
        three,
        3,
        vec![
            Shape::Ball { radius: 0.5 },
            Shape::Box {
                half_extents: [0.5; 3]
            },
            Shape::Capsule {
                half_height: 0.5,
                radius: 0.5
            }
        ]
    );
}
