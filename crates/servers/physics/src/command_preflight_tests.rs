use super::*;
use crate::tests::body;

macro_rules! suite {
    ($name:ident, $dimension:ident, $n:literal) => {
        #[test]
        fn $name() {
            let mut world = $dimension::World::new([0.; $n], 2).unwrap();
            world
                .apply(&[
                    Command::Insert(body("fixture:moving", Motion::Dynamic, [0.; $n])),
                    Command::Insert(body("fixture:fixed", Motion::Fixed, [20.; $n])),
                ])
                .unwrap();
            let before = world.checkpoint().unwrap();
            let work = world.work();
            let queries = world.query_work();
            let velocity = Command::Velocity {
                id: "fixture:moving".into(),
                value: [1.; $n],
            };
            let ordered = vec![
                Command::Remove {
                    id: "fixture:moving".into(),
                },
                Command::Insert(body("fixture:new", Motion::Dynamic, [3.; $n])),
                Command::Velocity {
                    id: "fixture:new".into(),
                    value: [2.; $n],
                },
                Command::Remove {
                    id: "fixture:new".into(),
                },
            ];
            for commands in [
                vec![],
                vec![velocity.clone()],
                vec![velocity.clone(); MAX_COMMANDS],
                ordered,
            ] {
                let read_only = &world;
                read_only.validate_commands(&commands).unwrap();
            }
            assert_eq!(world.work(), work);
            assert_eq!(world.query_work(), queries);
            assert_eq!(world.tick(), 0);
            assert_eq!(world.checkpoint().unwrap(), before);
            let failures = [
                (
                    vec![velocity.clone(); MAX_COMMANDS + 1],
                    "PHYSICS_COMMAND_LIMIT",
                ),
                (
                    vec![Command::Insert(body(
                        "fixture:overflow",
                        Motion::Dynamic,
                        [0.; $n],
                    ))],
                    "PHYSICS_BODY_LIMIT",
                ),
                (
                    vec![
                        velocity.clone(),
                        Command::Velocity {
                            id: "fixture:missing".into(),
                            value: [0.; $n],
                        },
                    ],
                    "PHYSICS_BODY_UNKNOWN",
                ),
                (
                    vec![
                        Command::Remove {
                            id: "fixture:moving".into(),
                        },
                        velocity.clone(),
                    ],
                    "PHYSICS_BODY_UNKNOWN",
                ),
                (
                    vec![
                        velocity.clone(),
                        Command::Impulse {
                            id: "fixture:fixed".into(),
                            value: [1.; $n],
                        },
                    ],
                    "PHYSICS_MOTION_INVALID",
                ),
                (
                    vec![
                        velocity.clone(),
                        Command::Velocity {
                            id: "fixture:moving".into(),
                            value: [f32::NAN; $n],
                        },
                    ],
                    "PHYSICS_VECTOR_INVALID",
                ),
            ];
            for (commands, code) in failures {
                let work = world.work();
                let error = world.validate_commands(&commands).unwrap_err();
                assert_eq!(error.code, code);
                assert_eq!(world.apply(&commands).unwrap_err(), error);
                assert_eq!(world.work(), work);
                assert_eq!(world.query_work(), queries);
                assert_eq!(world.checkpoint().unwrap(), before);
            }
            // A validated command is not a capability to mutate a later revision.
            world.validate_commands(&[velocity.clone()]).unwrap();
            world
                .apply(&[Command::Remove {
                    id: "fixture:moving".into(),
                }])
                .unwrap();
            assert_eq!(
                world.apply(&[velocity]).unwrap_err().code,
                "PHYSICS_BODY_UNKNOWN"
            );
            assert_eq!(world.len(), 1);
            assert_eq!(world.work().removals, 1);
        }
    };
}
suite!(two_command_preflight_is_read_only_and_revalidated, two, 2);
suite!(
    three_command_preflight_is_read_only_and_revalidated,
    three,
    3
);
