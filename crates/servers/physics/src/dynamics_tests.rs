use super::*;
use crate::tests::body;

macro_rules! suite {
    ($name:ident, $dimension:ident, $n:literal) => {
        #[test]
        fn $name() {
            let mut gravity = [0.; $n];
            gravity[1] = -9.81;
            let mut world = $dimension::World::new(gravity, 7).unwrap();
            for (i, (id, scale, damping)) in [
                ("fixture:zero", 0., 0.),
                ("fixture:normal", 1., 0.),
                ("fixture:double", 2., 0.),
                ("fixture:reverse", -1., 0.),
                ("fixture:damped", 0., 2.),
            ]
            .into_iter()
            .enumerate()
            {
                let mut position = [0.; $n];
                position[0] = i as f32 * 20.;
                let mut velocity = [0.; $n];
                velocity[0] = 4.;
                world
                    .apply(&[
                        Command::Insert(body(id, Motion::Dynamic, position)),
                        Command::Dynamics {
                            id: id.into(),
                            gravity_scale: scale,
                            linear_damping: damping,
                        },
                        Command::Velocity {
                            id: id.into(),
                            value: velocity,
                        },
                    ])
                    .unwrap();
            }
            assert_eq!(world.work().dynamics_updates, 4);
            for tick in 0..60 {
                world.step(tick).unwrap();
            }
            let normal = world.read("fixture:normal").unwrap();
            let double = world.read("fixture:double").unwrap();
            let reverse = world.read("fixture:reverse").unwrap();
            let zero = world.read("fixture:zero").unwrap();
            assert!(normal.velocity[1] < -9.);
            assert!((double.velocity[1] - 2. * normal.velocity[1]).abs() < 0.0001);
            assert!((reverse.velocity[1] + normal.velocity[1]).abs() < 0.0001);
            assert_eq!(zero.velocity[1], 0.);
            assert_eq!(zero.position[1], 0.);
            assert_eq!(zero.velocity[0], 4.);
            assert!(world.read("fixture:damped").unwrap().velocity[0] < 1.);
            assert_eq!(world.work().checkpoint_captures, 0);
            assert_eq!(world.work().insertions, 5);
            let saved = world.checkpoint().unwrap();
            let mut restored = $dimension::World::restore(&saved).unwrap();
            for tick in 60..180 {
                assert_eq!(world.step(tick).unwrap(), restored.step(tick).unwrap());
                for id in ["zero", "normal", "double", "reverse", "damped"] {
                    let id = format!("fixture:{id}");
                    assert_eq!(world.read(&id).unwrap(), restored.read(&id).unwrap());
                }
            }
            // Reapplying identical values must not mutate activation or solver state.
            let before = world.checkpoint().unwrap().fingerprint();
            world
                .apply(&[Command::Dynamics {
                    id: "fixture:damped".into(),
                    gravity_scale: 0.,
                    linear_damping: 2.,
                }])
                .unwrap();
            assert_eq!(world.work().dynamics_updates, 4);
            assert_eq!(world.checkpoint().unwrap().fingerprint(), before);

            for (id, motion) in [
                ("fixture:fixed", Motion::Fixed),
                ("fixture:kinematic", Motion::Kinematic),
            ] {
                world
                    .apply(&[Command::Insert(body(id, motion, [0.; $n]))])
                    .unwrap();
            }
            let good = Command::Dynamics {
                id: "fixture:zero".into(),
                gravity_scale: 3.,
                linear_damping: 1.,
            };
            let mut invalid = Vec::new();
            for (scale, damping) in [
                (f32::NAN, 0.),
                (f32::INFINITY, 0.),
                (1001., 0.),
                (-1001., 0.),
                (0., -1.),
                (0., 1001.),
                (0., f32::NAN),
                (0., f32::INFINITY),
            ] {
                invalid.push(Command::Dynamics {
                    id: "fixture:zero".into(),
                    gravity_scale: scale,
                    linear_damping: damping,
                });
            }
            for id in ["fixture:missing", "fixture:fixed", "fixture:kinematic"] {
                invalid.push(Command::Dynamics {
                    id: id.into(),
                    gravity_scale: 0.,
                    linear_damping: 0.,
                });
            }
            for bad in invalid {
                let before = world.checkpoint().unwrap().fingerprint();
                let counters = world.work();
                assert!(world.apply(&[good.clone(), bad]).is_err());
                assert_eq!(world.work(), counters);
                assert_eq!(world.checkpoint().unwrap().fingerprint(), before);
            }
            let before = world.checkpoint().unwrap().fingerprint();
            assert_eq!(
                world.apply(&vec![good.clone(); 257]).unwrap_err().code,
                "PHYSICS_COMMAND_LIMIT"
            );
            assert_eq!(world.checkpoint().unwrap().fingerprint(), before);
            assert!(
                world
                    .apply(&[
                        Command::Remove {
                            id: "fixture:zero".into()
                        },
                        good.clone(),
                    ])
                    .is_err()
            );
            assert_eq!(world.checkpoint().unwrap().fingerprint(), before);
            world
                .apply(&[
                    Command::Remove {
                        id: "fixture:zero".into(),
                    },
                    Command::Insert(body("fixture:zero", Motion::Dynamic, [0.; $n])),
                    good,
                ])
                .unwrap();
            assert_eq!(world.work().dynamics_updates, 5);
            world.step(180).unwrap();
            assert!(world.read("fixture:zero").unwrap().velocity[1] < 0.);
        }
    };
}
suite!(dynamics_two_semantics_atomicity_and_restore, two, 2);
suite!(dynamics_three_semantics_atomicity_and_restore, three, 3);
