use super::*;
pub(super) fn body<const N: usize>(id: &str, motion: Motion, position: [f32; N]) -> Body<N> {
    Body {
        id: id.into(),
        motion,
        position,
        shape: Shape::Ball { radius: 0.5 },
        density: 1.,
        restitution: 0.,
        friction: 0.5,
        sensor: false,
        memberships: 1,
        filter: 1,
    }
}

macro_rules! events_test {
    ($name:ident,$module:ident,$gravity:expr,$floor:expr,$extents:expr,$ball:expr,$sensor:expr,$sensor_extents:expr,$far:expr) => {
        #[test]
        fn $name() {
            let mut world = $module::World::new($gravity, 3).unwrap();
            let mut floor = body("fixture:floor", Motion::Fixed, $floor);
            floor.shape = Shape::Box {
                half_extents: $extents,
            };
            let mut sensor = body("fixture:sensor", Motion::Fixed, $sensor);
            sensor.shape = Shape::Box {
                half_extents: $sensor_extents,
            };
            sensor.sensor = true;
            world
                .apply(&[
                    Command::Insert(floor),
                    Command::Insert(sensor),
                    Command::Insert(body("fixture:ball", Motion::Dynamic, $ball)),
                ])
                .unwrap();
            let mut trace = Vec::new();
            let mut resumed = None;
            for tick in 0..240 {
                let events = world.step(tick).unwrap();
                if let Some(other) = &mut resumed {
                    let other: &mut $module::World = other;
                    assert_eq!(events, other.step(tick).unwrap());
                }
                for event in events {
                    trace.push((tick + 1, event));
                }
                if tick == 29 {
                    resumed = Some($module::World::restore(&world.checkpoint().unwrap()).unwrap());
                }
            }
            assert_eq!(
                trace,
                vec![
                    (
                        27,
                        ContactEvent {
                            a: "fixture:ball".into(),
                            b: "fixture:sensor".into(),
                            started: true,
                            sensor: true,
                            removed: false
                        }
                    ),
                    (
                        41,
                        ContactEvent {
                            a: "fixture:ball".into(),
                            b: "fixture:sensor".into(),
                            started: false,
                            sensor: true,
                            removed: false
                        }
                    ),
                    (
                        44,
                        ContactEvent {
                            a: "fixture:ball".into(),
                            b: "fixture:floor".into(),
                            started: true,
                            sensor: false,
                            removed: false
                        }
                    ),
                ]
            );
            world
                .apply(&[
                    Command::Remove {
                        id: "fixture:ball".into(),
                    },
                    Command::Insert(body("fixture:ball", Motion::Dynamic, $far)),
                ])
                .unwrap();
            let mut restored = $module::World::restore(&world.checkpoint().unwrap()).unwrap();
            let events = world.step(240).unwrap();
            assert_eq!(events, restored.step(240).unwrap());
            assert_eq!(
                events,
                vec![ContactEvent {
                    a: "fixture:ball".into(),
                    b: "fixture:floor".into(),
                    started: false,
                    sensor: false,
                    removed: true,
                }]
            );
            assert_eq!(world.checkpoint().unwrap(), restored.checkpoint().unwrap());
            assert!(world.step(241).unwrap().is_empty());
        }
    };
}
events_test!(
    two_dimensional_semantic_events_restore_and_reuse,
    two,
    [0., -9.81],
    [0., -0.1],
    [10., 0.1],
    [0., 3.],
    [0., 1.5],
    [2., 0.1],
    [100., 100.]
);
events_test!(
    three_dimensional_semantic_events_restore_and_reuse,
    three,
    [0., -9.81, 0.],
    [0., -0.1, 0.],
    [10., 0.1, 10.],
    [0., 3., 0.],
    [0., 1.5, 0.],
    [2., 0.1, 2.],
    [100., 100., 0.]
);

#[test]
fn event_overflow_quarantines_world_until_replaced() {
    let mut world = two::World::new([0., 0.], 100).unwrap();
    let commands: Vec<_> = (0..92)
        .map(|i| {
            let mut candidate = body(&format!("fixture:body{i}"), Motion::Dynamic, [0., 0.]);
            candidate.sensor = true;
            Command::Insert(candidate)
        })
        .collect();
    world.apply(&commands).unwrap();
    let saved = world.checkpoint().unwrap();
    assert_eq!(world.step(0).unwrap_err().code, "PHYSICS_EVENT_LIMIT");
    assert_eq!(world.tick(), 0);
    assert_eq!(world.step(0).unwrap_err().code, "PHYSICS_WORLD_FAILED");
    assert_eq!(
        world.read("fixture:body0").unwrap_err().code,
        "PHYSICS_WORLD_FAILED"
    );
    assert_eq!(world.apply(&[]).unwrap_err().code, "PHYSICS_WORLD_FAILED");
    assert_eq!(world.checkpoint().unwrap_err().code, "PHYSICS_WORLD_FAILED");
    assert_eq!(
        world
            .ray_cast([0., 0.], [1., 0.], 1., &QueryFilter::default())
            .unwrap_err()
            .code,
        "PHYSICS_WORLD_FAILED"
    );
    assert_eq!(
        world
            .overlap(
                [0., 0.],
                Shape::Ball { radius: 1. },
                &QueryFilter::default()
            )
            .unwrap_err()
            .code,
        "PHYSICS_WORLD_FAILED"
    );
    let mut restored = two::World::restore(&saved).unwrap();
    restored
        .apply(&[Command::Remove {
            id: "fixture:body91".into(),
        }])
        .unwrap();
    let events = restored.step(0).unwrap();
    assert_eq!(events.len(), 4095);
    assert!(events.windows(2).all(|pair| pair[0] <= pair[1]));
}

#[test]
fn retired_identity_budget_is_atomic_and_reclaimed_after_step() {
    let mut world = two::World::new([0., 0.], 1).unwrap();
    let candidate = body("fixture:body", Motion::Dynamic, [0., 0.]);
    world.apply(&[Command::Insert(candidate.clone())]).unwrap();
    let commands = [
        Command::Remove {
            id: candidate.id.clone(),
        },
        Command::Insert(candidate),
    ];
    for _ in 0..MAX_BODIES {
        world.apply(&commands).unwrap();
    }
    let before = world.checkpoint().unwrap();
    assert_eq!(
        world.apply(&commands).unwrap_err().code,
        "PHYSICS_RETIRED_LIMIT"
    );
    assert_eq!(world.checkpoint().unwrap(), before);
    assert!(world.step(0).unwrap().is_empty());
    world.apply(&commands).unwrap();
}

macro_rules! checkpoint_test {
    ($name:ident,$module:ident,$gravity:expr,$floor_position:expr,$extents:expr,$ball_position:expr,$impulse:expr) => {
        #[test]
        fn $name() {
            let mut world = $module::World::new($gravity, 2).unwrap();
            let mut floor = body("fixture:floor", Motion::Fixed, $floor_position);
            floor.shape = Shape::Box {
                half_extents: $extents,
            };
            world
                .apply(&[
                    Command::Insert(floor),
                    Command::Insert(body("fixture:ball", Motion::Dynamic, $ball_position)),
                ])
                .unwrap();
            for tick in 0..60 {
                world.step(tick).unwrap();
            }
            let before = world.read("fixture:ball").unwrap();
            let mut counters = world.work();
            let saved = world.checkpoint().unwrap();
            counters.checkpoint_captures += 1;
            assert!(saved.encoded_len() > 100);
            let external = saved.encode_untrusted().unwrap();
            let container = UntrustedCheckpoint::read(external.as_slice()).unwrap();
            container.validate_body_storage().unwrap();
            container.validate_physical_state().unwrap();
            assert_eq!(container.encoded_len(), saved.encoded_len());
            assert_eq!(container.dimension() as usize, $gravity.len());
            assert_eq!(world.read("fixture:ball").unwrap(), before);
            assert_eq!(world.work(), counters);
            let mut resumed = $module::World::restore(&saved).unwrap();
            assert_eq!(resumed.tick(), 60);
            assert_eq!(resumed.work(), Work::default());
            for tick in 60..240 {
                if tick == 90 {
                    let command = Command::Impulse {
                        id: "fixture:ball".into(),
                        value: $impulse,
                    };
                    world.apply(&[command.clone()]).unwrap();
                    resumed.apply(&[command]).unwrap();
                }
                world.step(tick).unwrap();
                resumed.step(tick).unwrap();
                assert_eq!(world.read("fixture:ball"), resumed.read("fixture:ball"));
            }
            assert_eq!(world.checkpoint().unwrap(), resumed.checkpoint().unwrap());
            resumed
                .apply(&[Command::Remove {
                    id: "fixture:ball".into(),
                }])
                .unwrap();
            assert!(resumed.read("fixture:ball").is_err());
            assert!(world.read("fixture:ball").is_ok());
            assert_eq!(
                $module::World::restore(&saved)
                    .unwrap()
                    .read("fixture:ball")
                    .unwrap(),
                before
            );
        }
    };
}
checkpoint_test!(
    two_dimensional_checkpoint_preserves_solver_continuation,
    two,
    [0., -9.81],
    [0., -0.1],
    [10., 0.1],
    [0., 3.],
    [0., 1.]
);
checkpoint_test!(
    three_dimensional_checkpoint_preserves_solver_continuation,
    three,
    [0., -9.81, 0.],
    [0., -0.1, 0.],
    [10., 0.1, 10.],
    [0., 3., 0.],
    [0., 1., 0.]
);

#[test]
fn dimension_mismatch_does_not_mutate_live_world() {
    let world = two::World::new([0., 0.], 2).unwrap();
    let saved = world.checkpoint().unwrap();
    assert_eq!(
        three::World::restore(&saved).unwrap_err().code,
        "PHYSICS_CHECKPOINT_DIMENSION"
    );
    assert_eq!(world.tick(), 0);
    assert!(world.is_empty());
}
macro_rules! collision_test {
    ($name:ident,$module:ident,$gravity:expr,$floor_position:expr,$extents:expr,$ball_position:expr) => {
        #[test]
        fn $name() {
            let mut ground = body("fixture:floor", Motion::Fixed, $floor_position);
            ground.shape = Shape::Box {
                half_extents: $extents,
            };
            let ball = body("fixture:ball", Motion::Dynamic, $ball_position);
            let commands = [
                Command::Insert(ground.clone()),
                Command::Insert(ball.clone()),
            ];
            let mut world = $module::World::new($gravity, 2).unwrap();
            let mut replay = $module::World::new($gravity, 2).unwrap();
            world.apply(&commands).unwrap();
            replay.apply(&commands).unwrap();
            for tick in 0..240 {
                world.step(tick).unwrap();
                replay.step(tick).unwrap();
                assert_eq!(world.read("fixture:ball"), replay.read("fixture:ball"));
            }
            let state = world.read("fixture:ball").unwrap();
            assert!((0.48..=0.52).contains(&state.position[1]));
            assert_eq!(
                world.work(),
                Work {
                    dynamics_updates: 0,
                    collider_updates: 0,
                    mass_recomputations: 0,
                    checkpoint_captures: 0,
                    insertions: 2,
                    configured_insertions: 0,
                    removals: 0,
                    batches: 1,
                    steps: 240
                }
            );
            let work = world.work();
            assert_eq!(world.step(0).unwrap_err().code, "PHYSICS_TICK_CONFLICT");
            assert_eq!(world.read("fixture:ball").unwrap(), state);
            assert_eq!(world.work(), work);
            let mut ball = ball;
            ball.memberships = 2;
            ball.filter = 2;
            let mut filtered = $module::World::new($gravity, 2).unwrap();
            filtered
                .apply(&[Command::Insert(ground), Command::Insert(ball)])
                .unwrap();
            for tick in 0..120 {
                filtered.step(tick).unwrap();
            }
            assert!(filtered.read("fixture:ball").unwrap().position[1] < -5.);
        }
    };
}
collision_test!(
    two_dimensional_contact_layers_and_replay,
    two,
    [0., -9.81],
    [0., -0.1],
    [10., 0.1],
    [0., 3.]
);
collision_test!(
    three_dimensional_contact_layers_and_replay,
    three,
    [0., -9.81, 0.],
    [0., -0.1, 0.],
    [10., 0.1, 10.],
    [0., 3., 0.]
);

#[test]
fn command_batches_validate_before_mutating_and_reuse_ids_safely() {
    let mut world = two::World::new([0., 0.], 2).unwrap();
    let first = body("fixture:first", Motion::Dynamic, [0., 0.]);
    world.apply(&[Command::Insert(first.clone())]).unwrap();
    let old = world.read(&first.id).unwrap();
    let work = world.work();
    for invalid in [
        vec![
            Command::Velocity {
                id: first.id.clone(),
                value: [1., 2.],
            },
            Command::Remove {
                id: "fixture:missing".into(),
            },
        ],
        vec![
            Command::Remove {
                id: first.id.clone(),
            },
            Command::Insert(body("invalid", Motion::Dynamic, [1., 2.])),
        ],
        vec![
            Command::Insert(body("fixture:second", Motion::Dynamic, [0., 0.])),
            Command::Insert(body("fixture:third", Motion::Dynamic, [0., 0.])),
        ],
        vec![Command::Velocity {
            id: first.id.clone(),
            value: [f32::NAN, 0.],
        }],
        vec![Command::Insert(first.clone())],
    ] {
        assert!(world.apply(&invalid).is_err());
        assert_eq!(world.read(&first.id).unwrap(), old);
        assert_eq!(world.work(), work);
        assert_eq!(world.len(), 1);
    }
    assert_eq!(
        world
            .apply(&vec![
                Command::Velocity {
                    id: first.id.clone(),
                    value: [0., 0.]
                };
                257
            ])
            .unwrap_err()
            .code,
        "PHYSICS_COMMAND_LIMIT"
    );
    world
        .apply(&[Command::Velocity {
            id: first.id.clone(),
            value: [1., 0.],
        }])
        .unwrap();
    world.step(0).unwrap();
    assert!(world.read(&first.id).unwrap().position[0] > 0.);
    world
        .apply(&[
            Command::Remove {
                id: first.id.clone(),
            },
            Command::Insert(first.clone()),
            Command::Impulse {
                id: first.id.clone(),
                value: [1., 0.],
            },
        ])
        .unwrap();
    assert_eq!(world.read(&first.id).unwrap().position, [0., 0.]);
    assert!(world.read(&first.id).unwrap().velocity[0] > 0.);
    world
        .apply(&[Command::Remove {
            id: first.id.clone(),
        }])
        .unwrap();
    assert_eq!(
        world.read(&first.id).unwrap_err().code,
        "PHYSICS_BODY_UNKNOWN"
    );
    assert!(world.is_empty());
}

#[test]
fn invalid_configuration_shapes_and_motion_have_no_side_effects() {
    assert!(three::World::new([0., 0., f32::INFINITY], 1).is_err());
    assert!(two::World::new([0., 0.], 0).is_err());
    assert!(two::World::new([0., 0.], MAX_BODIES + 1).is_err());
    let mut world = three::World::new([0., 0., 0.], 2).unwrap();
    for radius in [0., -1., f32::NAN, f32::INFINITY] {
        let mut candidate = body("fixture:bad", Motion::Dynamic, [0., 0., 0.]);
        candidate.shape = Shape::Ball { radius };
        assert!(world.apply(&[Command::Insert(candidate)]).is_err());
        assert!(world.is_empty());
    }
    world
        .apply(&[
            Command::Insert(body("fixture:fixed", Motion::Fixed, [0., 0., 0.])),
            Command::Insert(body("fixture:kinematic", Motion::Kinematic, [3., 0., 0.])),
        ])
        .unwrap();
    let work = world.work();
    assert!(
        world
            .apply(&[
                Command::Velocity {
                    id: "fixture:kinematic".into(),
                    value: [1., 0., 0.]
                },
                Command::Impulse {
                    id: "fixture:fixed".into(),
                    value: [1., 0., 0.]
                }
            ])
            .is_err()
    );
    assert_eq!(
        world.read("fixture:kinematic").unwrap().velocity,
        [0., 0., 0.]
    );
    assert_eq!(world.work(), work);
    assert!(
        world
            .apply(&[Command::Impulse {
                id: "fixture:kinematic".into(),
                value: [1., 0., 0.]
            }])
            .is_err()
    );
    world
        .apply(&[Command::Velocity {
            id: "fixture:kinematic".into(),
            value: [1., 0., 0.],
        }])
        .unwrap();
    world.step(0).unwrap();
    assert!(world.read("fixture:kinematic").unwrap().position[0] > 3.);
}
