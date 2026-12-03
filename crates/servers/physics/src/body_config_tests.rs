use super::*;
use crate::tests::body;

macro_rules! suite {
    ($name:ident, $dimension:ident, $n:literal, $rotation:expr) => {
        #[test]
        fn $name() {
            let mut world = $dimension::World::new([0.; $n], 3).unwrap();
            let mut offset = [0.; $n];
            offset[0] = 0.3;
            let mut impulse = [0.; $n];
            impulse[0] = 2.;
            world
                .apply(&[
                    Command::Insert(body("fixture:body", Motion::Dynamic, [0.; $n])),
                    Command::ColliderConfig {
                        id: "fixture:body".into(),
                        offset,
                        mass: Some(2.),
                    },
                    Command::Impulse {
                        id: "fixture:body".into(),
                        value: impulse,
                    },
                ])
                .unwrap();
            assert!((world.read("fixture:body").unwrap().velocity[0] - 1.).abs() < 0.00001);
            assert_eq!(world.read("fixture:body").unwrap().position, [0.; $n]);
            impulse[0] = 4.;
            world
                .apply(&[
                    Command::ColliderConfig {
                        id: "fixture:body".into(),
                        offset,
                        mass: Some(4.),
                    },
                    Command::Impulse {
                        id: "fixture:body".into(),
                        value: impulse,
                    },
                ])
                .unwrap();
            assert!((world.read("fixture:body").unwrap().velocity[0] - 2.).abs() < 0.00001);
            assert_eq!(world.work().collider_updates, 2);
            assert_eq!(world.work().mass_recomputations, 2);
            assert_eq!(world.query_work().pose_leaf_updates, 1);
            assert_eq!(world.work().insertions, 1);
            assert_eq!(world.work().checkpoint_captures, 0);
            let before = world.checkpoint().unwrap().fingerprint();
            world
                .apply(&[Command::ColliderConfig {
                    id: "fixture:body".into(),
                    offset,
                    mass: Some(4.),
                }])
                .unwrap();
            assert_eq!(world.checkpoint().unwrap().fingerprint(), before);
            assert_eq!(world.work().collider_updates, 2);
            assert_eq!(world.query_work().pose_leaf_updates, 1);
            for (id, motion) in [
                ("fixture:fixed", Motion::Fixed),
                ("fixture:kinematic", Motion::Kinematic),
            ] {
                let mut position = [0.; $n];
                position[0] = 20.;
                world
                    .apply(&[Command::Insert(body(id, motion, position))])
                    .unwrap();
                world
                    .apply(&[Command::ColliderConfig {
                        id: id.into(),
                        offset,
                        mass: None,
                    }])
                    .unwrap();
            }
            let good = Command::ColliderConfig {
                id: "fixture:body".into(),
                offset: [0.; $n],
                mass: Some(3.),
            };
            let mut invalid = Vec::new();
            for mass in [0., -1., 1001., f32::NAN, f32::INFINITY] {
                invalid.push(Command::ColliderConfig {
                    id: "fixture:body".into(),
                    offset,
                    mass: Some(mass),
                });
            }
            for value in [1001., -1001., f32::NAN, f32::INFINITY] {
                let mut bad_offset = offset;
                bad_offset[$n - 1] = value;
                invalid.push(Command::ColliderConfig {
                    id: "fixture:body".into(),
                    offset: bad_offset,
                    mass: None,
                });
            }
            for id in ["fixture:missing", "fixture:fixed", "fixture:kinematic"] {
                invalid.push(Command::ColliderConfig {
                    id: id.into(),
                    offset,
                    mass: Some(1.),
                });
            }
            for bad in invalid {
                let before = world.checkpoint().unwrap().fingerprint();
                let work = world.work();
                let queries = world.query_work();
                assert!(world.apply(&[good.clone(), bad]).is_err());
                assert_eq!(world.work(), work);
                assert_eq!(world.query_work(), queries);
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
                            id: "fixture:body".into()
                        },
                        good.clone()
                    ])
                    .is_err()
            );
            assert_eq!(world.checkpoint().unwrap().fingerprint(), before);
            world
                .apply(&[
                    Command::Remove {
                        id: "fixture:body".into(),
                    },
                    Command::Insert(body("fixture:body", Motion::Dynamic, [0.; $n])),
                    good,
                ])
                .unwrap();
            assert_eq!(world.read("fixture:body").unwrap().velocity, [0.; $n]);

            // Local X offset follows the body's quarter-turn, not world X.
            let mut query = $dimension::World::new([0.; $n], 2).unwrap();
            let mut position = [0.; $n];
            position[0] = 3.;
            position[1] = 2.;
            let mut local = [0.; $n];
            local[0] = 2.;
            let mut slab = body("fixture:slab", Motion::Fixed, position);
            slab.shape = Shape::Box {
                half_extents: [0.25; $n],
            };
            query
                .apply(&[
                    Command::Insert(slab),
                    Command::Pose {
                        id: "fixture:slab".into(),
                        position,
                        orientation: $rotation,
                    },
                    Command::ColliderConfig {
                        id: "fixture:slab".into(),
                        offset: local,
                        mass: None,
                    },
                ])
                .unwrap();
            assert_eq!(query.read("fixture:slab").unwrap().position, position);
            let mut origin = [0.; $n];
            origin[0] = 3.;
            let mut direction = [0.; $n];
            direction[1] = 1.;
            let hits = query
                .ray_cast(origin, direction, 10., &QueryFilter::default())
                .unwrap();
            assert_eq!(hits.len(), 1);
            assert_eq!(hits[0].id, "fixture:slab");
            assert!((hits[0].distance - 3.75).abs() < 0.0001);
            let mut sensor_position = position;
            sensor_position[1] = 4.;
            let mut sensor = body("fixture:sensor", Motion::Dynamic, sensor_position);
            sensor.sensor = true;
            query
                .apply(&[
                    Command::Insert(sensor),
                    Command::ColliderConfig {
                        id: "fixture:sensor".into(),
                        offset: [0.; $n],
                        mass: Some(2.),
                    },
                ])
                .unwrap();
            let events = query.step(0).unwrap();
            assert_eq!(events.len(), 1);
            assert!(events[0].started && events[0].sensor);
            assert_eq!(events[0].a, "fixture:sensor");
            assert_eq!(events[0].b, "fixture:slab");
            let saved = query.checkpoint().unwrap();
            let mut resumed = $dimension::World::restore(&saved).unwrap();
            for tick in 1..121 {
                assert_eq!(query.step(tick).unwrap(), resumed.step(tick).unwrap());
                for id in ["fixture:slab", "fixture:sensor"] {
                    assert_eq!(query.read(id).unwrap(), resumed.read(id).unwrap());
                }
            }
        }
    };
}
suite!(
    collider_config_two_mass_offset_queries_and_restore,
    two,
    2,
    Orientation::Angle(std::f32::consts::FRAC_PI_2)
);
suite!(
    collider_config_three_mass_offset_queries_and_restore,
    three,
    3,
    Orientation::Quaternion([
        0.,
        0.,
        std::f32::consts::FRAC_1_SQRT_2,
        std::f32::consts::FRAC_1_SQRT_2
    ])
);
