use crate::checkpoint_solver_bucket_tests::{at, check, fixture};
use crate::{Command, Motion, Shape, tests::body};
use ciborium::Value;
const BODY: &str = "3/bodies/bodies/items/0/Occupied/value";

#[test]
fn body_policy_rejects_resealed_ccd_sleep_and_unexposed_settings() {
    for dim in [2, 3] {
        let original = fixture(dim, false);
        check(&original, dim).unwrap();
        for (suffix, value) in [
            ("ccd/ccd_thickness", Value::Float(99.)),
            ("ccd/ccd_enabled", Value::Bool(true)),
            ("ccd/allow_fast_rotation", Value::Bool(true)),
            ("ccd/soft_ccd_prediction", Value::Float(1.)),
            ("ccd/ccd_active", Value::from(1)),
            ("enabled", Value::Bool(false)),
            ("dominance", Value::from(1)),
            ("user_data", Value::from(1)),
            ("activation/normalized_linear_threshold", Value::Float(-1.)),
            ("activation/time_until_sleep", Value::Float(0.)),
            ("activation/time_since_can_sleep", Value::Float(-1.)),
            (
                if dim == 2 {
                    "activation/sleep_prev_pose/rotation/re"
                } else {
                    "activation/sleep_prev_pose/rotation/0"
                },
                Value::Float(2.),
            ),
        ] {
            let mut v = original.clone();
            *at(&mut v, &format!("{BODY}/{suffix}")) = value;
            assert!(check(&v, dim).is_err(), "{dim}: {suffix}");
        }
        let mut v = fixture(dim, true);
        *at(
            &mut v,
            "3/bodies/bodies/items/1/Occupied/value/ccd/ccd_active",
        ) = Value::Bool(true);
        assert!(check(&v, dim).is_err(), "fixed-body CCD cannot be active");
        let mut v = original.clone();
        at(&mut v, "3")
            .as_map_mut()
            .unwrap()
            .push((Value::Text("ccd_solver".into()), Value::Map(vec![])));
        assert!(check(&v, dim).is_err(), "injected skipped workspace");
    }
}

#[test]
fn body_policy_rejects_coherently_erased_live_bvh() {
    for dim in [2, 3] {
        let mut v = fixture(dim, false);
        for path in ["nodes", "parents", "free_wide_nodes", "leaf_node_indices/v"] {
            *at(&mut v, &format!("3/broad_phase/tree/{path}")) = Value::Array(vec![]);
        }
        *at(&mut v, "3/broad_phase/tree/leaf_node_indices/n") = Value::from(0);
        assert_eq!(
            check(&v, dim).unwrap_err().code,
            "PHYSICS_SAVE_BROAD_PHASE_INVALID"
        );
    }
}

#[test]
fn body_policy_fast_ccd_checkpoint_preserves_internal_continuation() {
    macro_rules! run {
        ($module:ident, $n:literal) => {{
            let mut world = crate::$module::World::new([0.; $n], 2).unwrap();
            let mut extents = [3.; $n];
            extents[0] = 0.05;
            let mut wall = body("ccd:wall", Motion::Fixed, [0.; $n]);
            wall.shape = Shape::Box {
                half_extents: extents,
            };
            let mut p = [0.; $n];
            p[0] = -2.;
            let mut ball = body("ccd:ball", Motion::Dynamic, p);
            ball.shape = Shape::Ball { radius: 0.2 };
            let mut velocity = [0.; $n];
            velocity[0] = 400.;
            world
                .apply(&[
                    Command::Insert(ball),
                    Command::Insert(wall),
                    Command::Velocity {
                        id: "ccd:ball".into(),
                        value: velocity,
                    },
                ])
                .unwrap();
            check(
                &ciborium::from_reader(world.checkpoint().unwrap().payload()).unwrap(),
                $n,
            )
            .unwrap();
            world.step(0).unwrap();
            assert!(world.read("ccd:ball").unwrap().position[0] <= -0.19);
            let saved = world.checkpoint().unwrap();
            let mut value: Value = ciborium::from_reader(saved.payload()).unwrap();
            check(&value, $n).unwrap();
            assert_eq!(
                at(&mut value, &format!("{BODY}/ccd/ccd_active")).as_bool(),
                Some(true)
            );
            let mut restored = crate::$module::World::restore(&saved).unwrap();
            for tick in 1..33 {
                assert_eq!(world.step(tick).unwrap(), restored.step(tick).unwrap());
                assert_eq!(
                    world.read("ccd:ball").unwrap(),
                    restored.read("ccd:ball").unwrap()
                );
                check(
                    &ciborium::from_reader(world.checkpoint().unwrap().payload()).unwrap(),
                    $n,
                )
                .unwrap();
            }
            assert_eq!(world.checkpoint().unwrap(), restored.checkpoint().unwrap());
        }};
    }
    run!(two, 2);
    run!(three, 3);
}
