use super::tests::body;
use super::*;
fn at<const N: usize>(x: f32, y: f32) -> [f32; N] {
    let mut value = [0.; N];
    value[0] = x;
    value[1] = y;
    value
}
macro_rules! query_tests {
    ($name:ident, $invalid:ident, $module:ident, $n:literal) => {
        #[test]
        fn $name() {
            let mut world = $module::World::new([0.; $n], 5).unwrap();
            let mut sensor = body("fixture:sensor", Motion::Fixed, at(1., 0.));
            sensor.sensor = true;
            let mut masked = body("fixture:masked", Motion::Fixed, at(8., 0.));
            masked.memberships = 2;
            masked.filter = 2;
            let commands = vec![
                Command::Insert(body("fixture:z", Motion::Fixed, at(3., 0.))),
                Command::Insert(body("fixture:far", Motion::Fixed, at(6., 0.))),
                Command::Insert(body("fixture:a", Motion::Fixed, at(3., 0.))),
                Command::Insert(sensor),
                Command::Insert(masked),
            ];
            world.apply(&commands).unwrap();
            let filter = QueryFilter {
                memberships: 1,
                mask: 1,
                ..QueryFilter::default()
            };
            let ray = |world: &$module::World, filter: &QueryFilter| {
                world.ray_cast(at(0., 0.), at(2., 0.), 20., filter)
            };
            let hits = ray(&world, &filter).unwrap();
            assert_eq!(
                hits.iter()
                    .map(|h| (h.id.as_str(), h.distance))
                    .collect::<Vec<_>>(),
                vec![("fixture:a", 2.5), ("fixture:z", 2.5), ("fixture:far", 5.5)]
            );
            assert_eq!(hits[0].normal, at(-1., 0.));
            assert_eq!(hits[0].point, at(2.5, 0.));
            assert_eq!(world.tick(), 0);
            let mut other = $module::World::new([0.; $n], 5).unwrap();
            other
                .apply(&commands.into_iter().rev().collect::<Vec<_>>())
                .unwrap();
            assert_eq!(ray(&other, &filter).unwrap(), hits);
            assert!(
                world
                    .ray_cast(at(0., 0.), at(1., 0.), 2., &filter)
                    .unwrap()
                    .is_empty()
            );
            assert_eq!(
                world
                    .ray_cast(at(3., 0.), at(1., 0.), 0., &filter)
                    .unwrap()
                    .iter()
                    .map(|h| h.distance)
                    .collect::<Vec<_>>(),
                vec![0., 0.]
            );
            let sensors = QueryFilter {
                include_sensors: true,
                ..filter.clone()
            };
            assert_eq!(ray(&world, &sensors).unwrap()[0].id, "fixture:sensor");
            let layer = QueryFilter {
                memberships: 2,
                mask: 2,
                ..filter.clone()
            };
            assert_eq!(
                ray(&world, &layer)
                    .unwrap()
                    .iter()
                    .map(|h| h.id.as_str())
                    .collect::<Vec<_>>(),
                vec!["fixture:masked"]
            );
            let asymmetric = QueryFilter {
                memberships: 1,
                mask: 2,
                ..filter.clone()
            };
            assert!(ray(&world, &asymmetric).unwrap().is_empty());
            assert_eq!(
                world
                    .overlap(at(3., 0.), Shape::Ball { radius: 0.6 }, &filter)
                    .unwrap(),
                vec!["fixture:a", "fixture:z"]
            );
            let exclusion = QueryFilter {
                exclude: Some("fixture:a".into()),
                ..filter.clone()
            };
            assert_eq!(
                world
                    .overlap(at(3., 0.), Shape::Ball { radius: 0.6 }, &exclusion)
                    .unwrap(),
                vec!["fixture:z"]
            );
            assert!(
                world
                    .overlap(at(3.9, 0.9), Shape::Ball { radius: 0.5 }, &filter)
                    .unwrap()
                    .is_empty()
            );
            assert_eq!(
                world
                    .overlap(
                        at(3.9, 0.9),
                        Shape::Box {
                            half_extents: [0.6; $n]
                        },
                        &filter
                    )
                    .unwrap(),
                vec!["fixture:a", "fixture:z"]
            );
            let saved = world.checkpoint().unwrap();
            let before = world.query_work();
            for _ in 0..100 {
                assert_eq!(ray(&world, &filter).unwrap(), hits);
            }
            let work = world.query_work();
            assert_eq!(work.requests - before.requests, 100);
            assert_eq!(work.returned_hits - before.returned_hits, 300);
            assert_eq!(work.insertion_leaf_updates, 5);
            assert_eq!(world.checkpoint().unwrap(), saved);
            let resumed = $module::World::restore(&saved).unwrap();
            assert_eq!(resumed.query_work(), QueryWork::default());
            assert_eq!(ray(&resumed, &filter).unwrap(), hits);
            let small = QueryFilter {
                max_hits: 1,
                ..filter.clone()
            };
            assert_eq!(
                ray(&world, &small).unwrap_err().code,
                "PHYSICS_QUERY_HIT_LIMIT"
            );
            assert_eq!(
                world
                    .overlap(at(3., 0.), Shape::Ball { radius: 1. }, &small)
                    .unwrap_err()
                    .code,
                "PHYSICS_QUERY_HIT_LIMIT"
            );
            assert_eq!(world.checkpoint().unwrap(), saved);
            assert!(world.read("fixture:a").is_ok());
            world
                .apply(&[Command::Remove {
                    id: "fixture:z".into(),
                }])
                .unwrap();
            assert_eq!(
                world
                    .overlap(at(3., 0.), Shape::Ball { radius: 0.6 }, &filter)
                    .unwrap(),
                vec!["fixture:a"]
            );
            world
                .apply(&[Command::Insert(body(
                    "fixture:z",
                    Motion::Kinematic,
                    at(9., 0.),
                ))])
                .unwrap();
            assert_eq!(ray(&world, &filter).unwrap().last().unwrap().distance, 8.5);
            world
                .apply(&[Command::Velocity {
                    id: "fixture:z".into(),
                    value: at(60., 0.),
                }])
                .unwrap();
            world.step(0).unwrap();
            let moved = ray(&world, &filter).unwrap();
            assert!((moved.last().unwrap().distance - 9.5).abs() < 1e-5);
            assert_eq!(world.query_work().insertion_leaf_updates, 6);
        }
        #[test]
        fn $invalid() {
            let world = $module::World::new([0.; $n], 1).unwrap();
            let filter = QueryFilter::default();
            let saved = world.checkpoint().unwrap();
            for (origin, direction, distance) in [
                (at(f32::NAN, 0.), at(1., 0.), 1.),
                (at(10001., 0.), at(1., 0.), 1.),
                (at(0., 0.), at(0., 0.), 1.),
                (at(0., 0.), at(f32::INFINITY, 0.), 1.),
                (at(0., 0.), at(1., 0.), -1.),
                (at(0., 0.), at(1., 0.), 10001.),
            ] {
                assert_eq!(
                    world
                        .ray_cast(origin, direction, distance, &filter)
                        .unwrap_err()
                        .code,
                    "PHYSICS_QUERY_INVALID"
                );
            }
            for radius in [0., -1., 1001., f32::NAN] {
                assert_eq!(
                    world
                        .overlap(at(0., 0.), Shape::Ball { radius }, &filter)
                        .unwrap_err()
                        .code,
                    "PHYSICS_QUERY_INVALID"
                );
            }
            assert!(
                world
                    .overlap(at(f32::INFINITY, 0.), Shape::Ball { radius: 1. }, &filter)
                    .is_err()
            );
            assert!(
                world
                    .overlap(
                        at(0., 0.),
                        Shape::Box {
                            half_extents: [0.; $n]
                        },
                        &filter
                    )
                    .is_err()
            );
            for max_hits in [0, 257] {
                let filter = QueryFilter {
                    max_hits,
                    ..filter.clone()
                };
                assert_eq!(
                    world
                        .ray_cast(at(0., 0.), at(1., 0.), 1., &filter)
                        .unwrap_err()
                        .code,
                    "PHYSICS_QUERY_LIMIT_INVALID"
                );
            }
            let filter = QueryFilter {
                exclude: Some("fixture:missing".into()),
                ..filter
            };
            assert_eq!(
                world
                    .overlap(at(0., 0.), Shape::Ball { radius: 1. }, &filter)
                    .unwrap_err()
                    .code,
                "PHYSICS_BODY_UNKNOWN"
            );
            assert_eq!(world.checkpoint().unwrap(), saved);
            assert_eq!(world.query_work(), QueryWork::default());
        }
    };
}
query_tests!(
    two_dimensional_query_visibility_filtering_and_recovery,
    two_dimensional_query_rejections,
    two,
    2
);
query_tests!(
    three_dimensional_query_visibility_filtering_and_recovery,
    three_dimensional_query_rejections,
    three,
    3
);
