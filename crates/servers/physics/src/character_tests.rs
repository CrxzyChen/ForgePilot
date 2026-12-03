use super::tests::body;
use super::*;
fn box3(id: &str, position: [f32; 3], extents: [f32; 3]) -> Body<3> {
    let mut result = body(id, Motion::Fixed, position);
    result.shape = Shape::Box {
        half_extents: extents,
    };
    result
}
fn wall_world() -> three::World {
    let mut world = three::World::new([0.; 3], 3).unwrap();
    world
        .apply(&[
            Command::Insert(box3("fixture:floor", [0., -0.1, 0.], [10., 0.1, 10.])),
            Command::Insert(box3("fixture:wall", [1., 1., 0.], [0.1, 2., 5.])),
        ])
        .unwrap();
    world
}

fn character_body(radius: f32) -> Body<3> {
    let mut capsule = body("fixture:character", Motion::Kinematic, [0., 0.76, 0.]);
    capsule.shape = Shape::Capsule {
        half_height: 0.75 - radius,
        radius,
    };
    capsule
}

#[test]
fn character_commit_updates_body_once_and_restores_continuation() {
    let mut world = wall_world();
    world
        .apply(&[Command::Insert(character_body(0.25))])
        .unwrap();
    let id = "fixture:character";
    let settings = CharacterSettings::default();
    let before = world.read(id).unwrap();
    let desired = [2., -0.1, 1.];
    let planned = world.character_body_motion(id, desired, settings).unwrap();
    let captures = world.work().checkpoint_captures;
    let query_work = world.query_work();
    let moved = world.move_character_body(id, desired, settings).unwrap();
    assert_eq!(moved, planned);
    assert!(moved.grounded);
    assert!(moved.collisions.contains(&"fixture:wall".into()));
    let after = world.read(id).unwrap();
    for i in 0..3 {
        assert!((after.position[i] - before.position[i] - moved.translation[i]).abs() < 0.00001);
    }
    assert!(after.position[0] <= 0.67);
    assert_eq!(after.orientation, before.orientation);
    assert_eq!(after.velocity, [0.; 3]);
    assert_eq!(world.work().checkpoint_captures, captures);
    assert_eq!(
        world.query_work().pose_leaf_updates,
        query_work.pose_leaf_updates + 1
    );
    assert_eq!(world.tick(), 0);
    let mut restored = three::World::restore(&world.checkpoint().unwrap()).unwrap();
    assert_eq!(world.step(0).unwrap(), restored.step(0).unwrap());
    assert_eq!(world.read(id).unwrap(), after);
    for tick in 1..9 {
        let desired = [0.2, -0.1, 0.1];
        let mut stack = Vec::new();
        let mut stages = std::collections::BTreeSet::new();
        let mut observe = |stage: &'static str| {
            if let Some(name) = stage.strip_prefix('+') { stack.push(name); stages.insert(name); }
            if let Some(name) = stage.strip_prefix('-') { assert_eq!(stack.pop(), Some(name)); }
        };
        assert_eq!(
            world.move_character_body_observed(id, desired, settings, &mut observe).unwrap(),
            restored.move_character_body(id, desired, settings).unwrap()
        );
        assert!(stack.is_empty());
        for stage in ["characterGroundQuery", "characterGroundResponse", "characterMotionCast", "characterPoseWriteback"] {
            assert!(stages.contains(stage));
        }
        assert_eq!(world.step(tick).unwrap(), restored.step(tick).unwrap());
        assert_eq!(world.read(id).unwrap(), restored.read(id).unwrap());
        assert!(world.read(id).unwrap().position[0] <= 0.67);
    }
    let y = world.read(id).unwrap().position[1];
    let jump = world
        .move_character_body(id, [0., 1., 0.], settings)
        .unwrap();
    assert!(!jump.grounded);
    assert!(world.read(id).unwrap().position[1] > y + 0.9);
    assert_eq!(world.read(id).unwrap().velocity, [0.; 3]);
    for angle in [0.01_f32, 0.37, 0.79, 1.57, 2.13] {
        let mut world = three::World::new([0.; 3], 1).unwrap();
        world
            .apply(&[
                Command::Insert(character_body(0.25)),
                Command::Pose {
                    id: id.into(),
                    position: [0., 0.76, 0.],
                    orientation: Orientation::Quaternion([
                        0.,
                        (angle / 2.).sin(),
                        0.,
                        (angle / 2.).cos(),
                    ]),
                },
            ])
            .unwrap();
        let orientation = world.read(id).unwrap().orientation;
        for _ in 0..16 {
            world
                .move_character_body(id, [0.1, 0., 0.], settings)
                .unwrap();
            assert_eq!(
                world.read(id).unwrap().orientation,
                orientation,
                "yaw {angle}"
            );
        }
    }
}

#[test]
fn character_commit_rejections_preserve_world() {
    let mut world = three::World::new([0.; 3], 1).unwrap();
    let mut capsule = character_body(0.25);
    capsule.position = [9999.9, 0., 0.];
    world.apply(&[Command::Insert(capsule)]).unwrap();
    for (id, desired, settings, code) in [
        (
            "fixture:missing",
            [0.; 3],
            CharacterSettings::default(),
            "PHYSICS_BODY_UNKNOWN",
        ),
        (
            "fixture:character",
            [f32::NAN, 0., 0.],
            CharacterSettings::default(),
            "PHYSICS_CHARACTER_CONFIG_INVALID",
        ),
        (
            "fixture:character",
            [11., 0., 0.],
            CharacterSettings::default(),
            "PHYSICS_CHARACTER_CONFIG_INVALID",
        ),
        (
            "fixture:character",
            [0.; 3],
            CharacterSettings {
                offset: 1.,
                ..CharacterSettings::default()
            },
            "PHYSICS_CHARACTER_CONFIG_INVALID",
        ),
        (
            "fixture:character",
            [1., 0., 0.],
            CharacterSettings::default(),
            "PHYSICS_POSE_INVALID",
        ),
    ] {
        let saved = world.checkpoint().unwrap();
        let work = world.work();
        assert_eq!(
            world
                .move_character_body(id, desired, settings)
                .unwrap_err()
                .code,
            code
        );
        assert_eq!(world.work(), work);
        assert_eq!(world.tick(), 0);
        assert_eq!(world.checkpoint().unwrap(), saved);
    }
    world
        .apply(&[Command::Velocity {
            id: "fixture:character".into(),
            value: [1., 0., 0.],
        }])
        .unwrap();
    let saved = world.checkpoint().unwrap();
    assert_eq!(
        world
            .move_character_body("fixture:character", [0.; 3], CharacterSettings::default())
            .unwrap_err()
            .code,
        "PHYSICS_CHARACTER_BODY_UNSUPPORTED"
    );
    assert_eq!(world.checkpoint().unwrap(), saved);
}

#[test]
fn character_body_uses_resident_geometry_groups_and_excludes_self() {
    let mut world = wall_world();
    let desired = [2., -0.1, 1.];
    let expected = world
        .character_motion(
            [0., 0.76, 0.],
            desired,
            CharacterConfig::default(),
            &QueryFilter::default(),
        )
        .unwrap();
    world
        .apply(&[Command::Insert(character_body(0.25))])
        .unwrap();
    let saved = world.checkpoint().unwrap();
    let work = world.work();
    let query_work = world.query_work();
    world
        .validate_character_body_motion("fixture:character", desired, CharacterSettings::default())
        .unwrap();
    assert_eq!(world.query_work(), query_work);
    assert_eq!(world.work(), work);
    let moved = world
        .character_body_motion("fixture:character", desired, CharacterSettings::default())
        .unwrap();
    assert_eq!(moved, expected);
    assert!((0.0..=0.67).contains(&moved.translation[0]));
    assert!((0.8..=1.01).contains(&moved.translation[2]));
    assert!(moved.grounded);
    assert!(moved.collisions.contains(&"fixture:wall".into()));
    assert!(!moved.collisions.contains(&"fixture:character".into()));
    assert_eq!(world.work(), work);
    assert_eq!(world.tick(), 0);
    assert_eq!(world.checkpoint().unwrap(), saved);
    let restored = three::World::restore(&saved).unwrap();
    assert_eq!(
        restored
            .character_body_motion("fixture:character", desired, CharacterSettings::default())
            .unwrap(),
        moved
    );
    assert!(
        !world
            .character_body_motion(
                "fixture:character",
                [0., 1., 0.],
                CharacterSettings::default()
            )
            .unwrap()
            .grounded
    );
    world
        .apply(&[
            Command::Remove {
                id: "fixture:character".into(),
            },
            Command::Insert(character_body(0.5)),
        ])
        .unwrap();
    let wider = world
        .character_body_motion("fixture:character", desired, CharacterSettings::default())
        .unwrap();
    assert!(wider.translation[0] < moved.translation[0] - 0.2);
    let mut unfiltered = character_body(0.25);
    unfiltered.filter = 0;
    world
        .apply(&[
            Command::Remove {
                id: "fixture:character".into(),
            },
            Command::Insert(unfiltered),
        ])
        .unwrap();
    let free = world
        .character_body_motion("fixture:character", desired, CharacterSettings::default())
        .unwrap();
    assert_eq!(free.translation, desired);
    assert!(!free.grounded);
    assert!(free.collisions.is_empty());
}

#[test]
fn character_body_rejects_unsupported_configuration_without_query() {
    for mode in [
        "dynamic", "fixed", "ball", "sensor", "offset", "tilted", "velocity",
    ] {
        let mut world = three::World::new([0.; 3], 1).unwrap();
        let mut capsule = character_body(0.25);
        match mode {
            "dynamic" => capsule.motion = Motion::Dynamic,
            "fixed" => capsule.motion = Motion::Fixed,
            "ball" => capsule.shape = Shape::Ball { radius: 0.25 },
            "sensor" => capsule.sensor = true,
            _ => {}
        }
        world.apply(&[Command::Insert(capsule)]).unwrap();
        let change = match mode {
            "offset" => Some(Command::ColliderConfig {
                id: "fixture:character".into(),
                offset: [0.1, 0., 0.],
                mass: None,
            }),
            "tilted" => Some(Command::Pose {
                id: "fixture:character".into(),
                position: [0., 0.76, 0.],
                orientation: Orientation::Quaternion([
                    0.,
                    0.,
                    std::f32::consts::FRAC_1_SQRT_2,
                    std::f32::consts::FRAC_1_SQRT_2,
                ]),
            }),
            "velocity" => Some(Command::Velocity {
                id: "fixture:character".into(),
                value: [1., 0., 0.],
            }),
            _ => None,
        };
        if let Some(change) = change {
            world.apply(&[change]).unwrap();
        }
        let checkpoint = world.checkpoint().unwrap();
        let work = world.work();
        let query = world.query_work();
        assert_eq!(
            world
                .character_body_motion(
                    "fixture:character",
                    [1., 0., 0.],
                    CharacterSettings::default()
                )
                .unwrap_err()
                .code,
            "PHYSICS_CHARACTER_BODY_UNSUPPORTED",
            "{mode}"
        );
        assert_eq!(world.work(), work);
        assert_eq!(world.query_work(), query);
        assert_eq!(world.checkpoint().unwrap(), checkpoint);
    }
    let mut world = three::World::new([0.; 3], 1).unwrap();
    assert_eq!(
        world
            .character_body_motion("fixture:missing", [0.; 3], CharacterSettings::default())
            .unwrap_err()
            .code,
        "PHYSICS_BODY_UNKNOWN"
    );
    world
        .apply(&[Command::Insert(character_body(0.25))])
        .unwrap();
    let work = world.query_work();
    assert_eq!(
        world
            .character_body_motion(
                "fixture:character",
                [0.; 3],
                CharacterSettings {
                    offset: 1.,
                    ..CharacterSettings::default()
                }
            )
            .unwrap_err()
            .code,
        "PHYSICS_CHARACTER_CONFIG_INVALID"
    );
    assert_eq!(world.query_work(), work);
}
#[test]
fn character_wall_slide_ground_departure_filters_and_restore() {
    let mut world = wall_world();
    let config = CharacterConfig::default();
    let filter = QueryFilter::default();
    let position = [0., 0.76, 0.];
    let desired = [2., -0.1, 1.];
    let saved = world.checkpoint().unwrap();
    let moved = world
        .character_motion(position, desired, config, &filter)
        .unwrap();
    assert!((0.0..=0.67).contains(&moved.translation[0]));
    assert!((0.8..=1.01).contains(&moved.translation[2]));
    assert!(moved.grounded);
    assert!(moved.collisions.contains(&"fixture:wall".to_owned()));
    assert!(moved.collisions.windows(2).all(|pair| pair[0] < pair[1]));
    for _ in 0..30 {
        assert_eq!(
            world
                .character_motion(position, desired, config, &filter)
                .unwrap(),
            moved
        );
    }
    assert_eq!(world.checkpoint().unwrap(), saved);
    let restored = three::World::restore(&saved).unwrap();
    assert_eq!(
        restored
            .character_motion(position, desired, config, &filter)
            .unwrap(),
        moved
    );
    let jump = world
        .character_motion(position, [0., 1., 0.], config, &filter)
        .unwrap();
    assert!(!jump.grounded);
    assert!(jump.translation[1] > 0.9);
    let excluded = QueryFilter {
        mask: 0,
        ..filter.clone()
    };
    let free = world
        .character_motion(position, desired, config, &excluded)
        .unwrap();
    assert_eq!(free.translation, desired);
    assert!(!free.grounded);
    assert!(free.collisions.is_empty());
    let small = QueryFilter {
        max_hits: 1,
        ..filter.clone()
    };
    assert_eq!(
        world
            .character_motion(position, desired, config, &small)
            .unwrap_err()
            .code,
        "PHYSICS_QUERY_HIT_LIMIT"
    );
    assert_eq!(world.checkpoint().unwrap(), saved);
    world
        .apply(&[Command::Insert(body(
            "fixture:self",
            Motion::Kinematic,
            position,
        ))])
        .unwrap();
    let own = QueryFilter {
        exclude: Some("fixture:self".into()),
        ..filter
    };
    assert_eq!(
        world
            .character_motion(position, desired, config, &own)
            .unwrap(),
        moved
    );
}
#[test]
fn character_climbable_and_blocked_slopes_through_pose_commands() {
    for degrees in [20_f32, 60.] {
        let angle = degrees.to_radians();
        let mut world = three::World::new([0.; 3], 1).unwrap();
        world
            .apply(&[
                Command::Insert(box3("fixture:slope", [0.; 3], [5., 0.1, 5.])),
                Command::Pose {
                    id: "fixture:slope".into(),
                    position: [0.; 3],
                    orientation: Orientation::Quaternion([
                        0.,
                        0.,
                        (angle / 2.).sin(),
                        (angle / 2.).cos(),
                    ]),
                },
            ])
            .unwrap();
        let position = [
            -1.,
            -angle.tan() + 0.5 + (0.25 + 0.01 + 0.1) / angle.cos(),
            0.,
        ];
        let saved = world.checkpoint().unwrap();
        let moved = world
            .character_motion(
                position,
                [1., -0.05, 0.],
                CharacterConfig::default(),
                &QueryFilter::default(),
            )
            .unwrap();
        if degrees == 20. {
            assert!(
                moved.translation[0] >= 0.5 && moved.translation[1] >= 0.15,
                "{moved:?}"
            );
        } else {
            assert!(moved.translation[0] <= 0.05, "{moved:?}");
        }
        assert_eq!(world.checkpoint().unwrap(), saved);
        assert_eq!(
            three::World::restore(&saved)
                .unwrap()
                .character_motion(
                    position,
                    [1., -0.05, 0.],
                    CharacterConfig::default(),
                    &QueryFilter::default()
                )
                .unwrap(),
            moved
        );
        assert_eq!(world.query_work().pose_leaf_updates, 1);
        assert_eq!(world.tick(), 0);
    }
}
#[test]
fn character_rejects_unsupported_configuration_without_mutation() {
    let world = wall_world();
    let saved = world.checkpoint().unwrap();
    let config = CharacterConfig::default();
    let filter = QueryFilter::default();
    for bad in [
        CharacterConfig {
            radius: 0.,
            ..config
        },
        CharacterConfig {
            half_height: f32::NAN,
            ..config
        },
        CharacterConfig {
            offset: 0.,
            ..config
        },
        CharacterConfig {
            offset: 1.,
            ..config
        },
        CharacterConfig {
            max_slope_angle: std::f32::consts::FRAC_PI_2,
            ..config
        },
        CharacterConfig {
            snap_to_ground: 2.,
            ..config
        },
    ] {
        assert_eq!(
            world
                .character_motion([0.; 3], [0.; 3], bad, &filter)
                .unwrap_err()
                .code,
            "PHYSICS_CHARACTER_CONFIG_INVALID"
        );
    }
    assert!(
        world
            .character_motion([f32::NAN, 0., 0.], [0.; 3], config, &filter)
            .is_err()
    );
    assert!(
        world
            .character_motion([0.; 3], [11., 0., 0.], config, &filter)
            .is_err()
    );
    assert!(
        world
            .character_motion(
                [0.; 3],
                [0.; 3],
                config,
                &QueryFilter {
                    include_sensors: true,
                    ..filter
                }
            )
            .is_err()
    );
    assert_eq!(world.checkpoint().unwrap(), saved);
    assert_eq!(world.query_work().requests, 0);
}
macro_rules! pose_test {
    ($name:ident,$module:ident,$n:literal,$rotation:expr,$invalid:expr) => {
        #[test]
        fn $name() {
            let mut world = $module::World::new([0.; $n], 1).unwrap();
            let mut extents = [0.1; $n];
            extents[0] = 1.5;
            let mut slab = body("fixture:slab", Motion::Fixed, [0.; $n]);
            slab.shape = Shape::Box {
                half_extents: extents,
            };
            world.apply(&[Command::Insert(slab)]).unwrap();
            let mut old = [0.; $n];
            old[0] = 1.4;
            let filter = QueryFilter::default();
            assert_eq!(
                world
                    .overlap(old, Shape::Ball { radius: 0.05 }, &filter)
                    .unwrap(),
                vec!["fixture:slab"]
            );
            let mut position = [0.; $n];
            position[0] = 2.;
            world
                .apply(&[Command::Pose {
                    id: "fixture:slab".into(),
                    position,
                    orientation: $rotation,
                }])
                .unwrap();
            let mut tip = position;
            tip[1] = 1.4;
            assert!(
                world
                    .overlap(old, Shape::Ball { radius: 0.05 }, &filter)
                    .unwrap()
                    .is_empty()
            );
            assert_eq!(
                world
                    .overlap(tip, Shape::Ball { radius: 0.05 }, &filter)
                    .unwrap(),
                vec!["fixture:slab"]
            );
            assert_eq!(world.query_work().pose_leaf_updates, 1);
            let saved = world.checkpoint().unwrap();
            for _ in 0..100 {
                world
                    .apply(&[Command::Pose {
                        id: "fixture:slab".into(),
                        position,
                        orientation: $rotation,
                    }])
                    .unwrap();
            }
            assert_eq!(world.query_work().pose_leaf_updates, 1);
            assert_eq!(world.checkpoint().unwrap(), saved);
            assert!(
                world
                    .apply(&[Command::Pose {
                        id: "fixture:slab".into(),
                        position: [f32::NAN; $n],
                        orientation: $rotation
                    }])
                    .is_err()
            );
            assert!(
                world
                    .apply(&[
                        Command::Pose {
                            id: "fixture:slab".into(),
                            position: [0.; $n],
                            orientation: $rotation
                        },
                        Command::Pose {
                            id: "fixture:slab".into(),
                            position,
                            orientation: $invalid
                        },
                    ])
                    .is_err()
            );
            assert_eq!(world.checkpoint().unwrap(), saved);
            assert_eq!(world.query_work().pose_leaf_updates, 1);
            let restored = $module::World::restore(&saved).unwrap();
            assert_eq!(restored.read("fixture:slab"), world.read("fixture:slab"));
            assert_eq!(
                restored
                    .overlap(tip, Shape::Ball { radius: 0.05 }, &filter)
                    .unwrap(),
                vec!["fixture:slab"]
            );
            world.step(0).unwrap();
            assert_eq!(
                world
                    .overlap(tip, Shape::Ball { radius: 0.05 }, &filter)
                    .unwrap(),
                vec!["fixture:slab"]
            );
        }
    };
}
pose_test!(
    two_dimensional_pose_atomicity_and_query_visibility,
    two,
    2,
    Orientation::Angle(std::f32::consts::FRAC_PI_2),
    Orientation::Quaternion([0., 0., 0., 1.])
);
pose_test!(
    three_dimensional_pose_atomicity_and_query_visibility,
    three,
    3,
    Orientation::Quaternion([
        0.,
        0.,
        std::f32::consts::FRAC_1_SQRT_2,
        std::f32::consts::FRAC_1_SQRT_2
    ]),
    Orientation::Quaternion([0.; 4])
);
