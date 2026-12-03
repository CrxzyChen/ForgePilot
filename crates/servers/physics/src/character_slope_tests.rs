use super::tests::body;
use super::*;
use rapier3d::parry::query::{DefaultQueryDispatcher, QueryDispatcher, ShapeCastOptions};
use rapier3d::prelude::{Capsule, Pose, Vector};

fn box3(id: &str, position: [f32; 3], extents: [f32; 3]) -> Body<3> {
    let mut result = body(id, Motion::Fixed, position);
    result.shape = Shape::Box {
        half_extents: extents,
    };
    result
}

#[test]
fn character_climbable_slope_is_invariant_along_surface() {
    let angle = 20_f32.to_radians();
    let mut world = three::World::new([0.; 3], 1).unwrap();
    world
        .apply(&[
            Command::Insert(box3("fixture:slope", [0.; 3], [20., 0.1, 20.])),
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
    let shape = Capsule::new_y(0.5, 0.25);
    let floor = &world.backend.bodies[world.ids["fixture:slope"].0];
    let collider = &world.backend.colliders[floor.colliders()[0]];
    let velocity = Vector::new(1., -0.05, 0.);
    let mut failures = Vec::new();
    for z in [-18.6, -7.8, -6.6, -5.4, 0., 6.6, 18.6]
        .into_iter()
        .chain((0..32).map(|i| (-18.6_f64 + 1.2 * f64::from(i)) as f32))
    {
        let position = [0.5, angle.tan() * 0.5 + 0.5 + 0.36 / angle.cos(), z];
        let pose = Pose::translation(position[0], position[1], position[2]);
        let local_pose = collider.position().inv_mul(&pose);
        let local_velocity = collider.position().rotation.inverse() * velocity;
        for stop_at_penetration in [false, true] {
            let options = ShapeCastOptions {
                target_distance: 0.01,
                max_time_of_impact: 1.,
                stop_at_penetration,
                compute_impact_geometry_on_penetration: true,
            };
            let hit = DefaultQueryDispatcher.cast_shapes(
                &local_pose,
                local_velocity,
                collider.shape(),
                &shape,
                options,
            );
            let hit = hit
                .unwrap()
                .unwrap_or_else(|| panic!("z={z} stop={stop_at_penetration} missed slope"));
            assert!((0. ..=1.).contains(&hit.time_of_impact));
        }
        let moved = world
            .character_motion(
                position,
                velocity.to_array(),
                CharacterConfig::default(),
                &QueryFilter::default(),
            )
            .unwrap();
        if moved.translation[0] < 0.5
            || moved.translation[1] < 0.15
            || !moved.collisions.contains(&"fixture:slope".into())
        {
            failures.push((z, moved));
        }
    }
    assert!(
        failures.is_empty(),
        "climbable surface misses: {failures:?}"
    );
}

#[test]
fn support_cast_retry_preserves_separating_motion_and_finite_horizon() {
    use rapier3d::prelude::{Cuboid, Rotation};
    let angle = 20_f32.to_radians();
    let floor = Cuboid::new(Vector::new(20., 0.1, 20.));
    let shape = Capsule::new_y(0.5, 0.25);
    let rotation = Rotation::from_array([0., 0., (angle / 2.).sin(), (angle / 2.).cos()]);
    let floor_pose = Pose::from_rotation(rotation);
    for index in 0..33 {
        let z = if index == 32 {
            0.
        } else {
            (-18.6_f64 + 1.2 * f64::from(index)) as f32
        };
        let y = angle.tan() * 0.5 + 0.5 + 0.36 / angle.cos();
        let pose = floor_pose.inv_mul(&Pose::translation(0.5, y, z));
        for motion in [Vector::new(0., 1., 0.), Vector::new(-1., 0., 0.)] {
            let hit = DefaultQueryDispatcher
                .cast_shapes(
                    &pose,
                    rotation.inverse() * motion,
                    &floor,
                    &shape,
                    ShapeCastOptions {
                        target_distance: 0.01,
                        max_time_of_impact: 1.,
                        stop_at_penetration: false,
                        compute_impact_geometry_on_penetration: true,
                    },
                )
                .unwrap();
            assert!(hit.is_none(), "z={z} separating={motion:?} hit={hit:?}");
        }
        let far = floor_pose.inv_mul(&Pose::translation(0.5, y + 0.25, z));
        let velocity = rotation.inverse() * Vector::new(1., -0.05, 0.);
        let mut options = ShapeCastOptions {
            target_distance: 0.01,
            max_time_of_impact: 0.01,
            stop_at_penetration: false,
            compute_impact_geometry_on_penetration: true,
        };
        assert!(
            DefaultQueryDispatcher
                .cast_shapes(&far, velocity, &floor, &shape, options)
                .unwrap()
                .is_none(),
            "z={z} beyond horizon"
        );
        options.max_time_of_impact = 1.;
        let hit = DefaultQueryDispatcher
            .cast_shapes(&far, velocity, &floor, &shape, options)
            .unwrap()
            .unwrap();
        assert!(
            (0.1..=1.).contains(&hit.time_of_impact),
            "z={z} hit={hit:?}"
        );
    }
}

#[test]
fn character_sliding_flag_distinguishes_flat_climb_and_steep_descent() {
    use std::io::Write;

    // Each row is an independent real world, with the same authored capsule,
    // slope pose and contact gap used by the existing slope regression above.
    // Collect every actual result before checking the disputed boolean.
    let cases = [
        ("flat-walk", 0_f32, [0.05, -0.05, 0.], false),
        ("climbable-uphill", 20., [1., -0.05, 0.], false),
        ("gentle-gravity-held", 20., [0., -0.05, 0.], false),
        ("steep-downhill-slide", 60., [0., -0.05, 0.], true),
        ("flat-jump-away", 0., [0., 1., 0.], false),
    ];
    let mut rows = Vec::new();
    let mut failures = Vec::new();
    for (index, (id, degrees, desired, expected_sliding)) in cases.into_iter().enumerate() {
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
        let position = [-1., -angle.tan() + 0.5 + 0.36 / angle.cos(), 0.];
        let saved = world.checkpoint().unwrap();
        let work_before = world.work();
        let query_before = world.query_work();
        let moved = world
            .character_motion(
                position,
                desired,
                CharacterConfig::default(),
                &QueryFilter::default(),
            )
            .unwrap();
        let work_after = world.work();
        let query_after = world.query_work();
        let world_unchanged =
            work_before == work_after && world.tick() == 0 && world.checkpoint().unwrap() == saved;
        let restored = three::World::restore(&saved)
            .unwrap()
            .character_motion(
                position,
                desired,
                CharacterConfig::default(),
                &QueryFilter::default(),
            )
            .unwrap();
        let restore_equal = restored == moved;
        let finite = moved.translation.iter().all(|n| n.is_finite());
        let movement_matches = match index {
            0 => {
                moved.grounded
                    && (moved.translation[0] - 0.05).abs() < 0.001
                    && moved.translation[1].abs() < 0.001
                    && moved.collisions == ["fixture:slope"]
            }
            1 => {
                moved.grounded
                    && moved.translation[0] >= 0.5
                    && moved.translation[1] >= 0.15
                    && moved.collisions == ["fixture:slope"]
            }
            2 => {
                moved.grounded
                    && moved.translation[0].abs() < 0.001
                    && moved.translation[1].abs() < 0.001
                    && moved.collisions == ["fixture:slope"]
            }
            3 => {
                moved.grounded
                    && moved.translation[0] < -0.005
                    && moved.translation[1] < -0.005
                    && moved.collisions == ["fixture:slope"]
            }
            4 => !moved.grounded && moved.translation[1] > 0.9 && moved.collisions.is_empty(),
            _ => unreachable!(),
        };
        let flag_matches = moved.sliding_down_slope == expected_sliding;
        let query_matches = query_after.requests == query_before.requests + 1
            && query_after.returned_hits
                == query_before.returned_hits + moved.collisions.len() as u64
            && query_after.pose_leaf_updates == query_before.pose_leaf_updates
            && query_after.insertion_leaf_updates == query_before.insertion_leaf_updates;
        for (name, valid) in [
            ("finite", finite),
            ("movement", movement_matches),
            ("sliding-flag", flag_matches),
            ("world-unchanged", world_unchanged),
            ("restore-equal", restore_equal),
            ("query-budget", query_matches),
        ] {
            if !valid {
                failures.push(format!("{id}:{name}"));
            }
        }
        // All string values here are fixed ASCII fixture identifiers; Debug
        // arrays of finite numbers/these strings are JSON without a new crate.
        rows.push(format!(
            concat!(
                "{{\"id\":{id:?},\"degrees\":{degrees},\"position\":{position:?},",
                "\"desired\":{desired:?},\"translation\":{translation:?},",
                "\"translationBits\":{bits:?},\"grounded\":{grounded},",
                "\"collisions\":{collisions:?},\"slidingDownSlope\":{sliding},",
                "\"expectedSliding\":{expected_sliding},\"flagMatches\":{flag_matches},",
                "\"movementMatches\":{movement_matches},\"finite\":{finite},",
                "\"worldUnchanged\":{world_unchanged},\"restoreEqual\":{restore_equal},",
                "\"queryBudgetMatches\":{query_matches},\"queryRequestsDelta\":{requests},",
                "\"queryReturnedHitsDelta\":{hits},\"poseLeafUpdatesDelta\":{poses},",
                "\"insertionLeafUpdatesDelta\":{insertions}}}"
            ),
            id = id,
            degrees = degrees,
            position = position,
            desired = desired,
            translation = moved.translation,
            bits = moved.translation.map(f32::to_bits),
            grounded = moved.grounded,
            collisions = moved.collisions,
            sliding = moved.sliding_down_slope,
            expected_sliding = expected_sliding,
            flag_matches = flag_matches,
            movement_matches = movement_matches,
            finite = finite,
            world_unchanged = world_unchanged,
            restore_equal = restore_equal,
            query_matches = query_matches,
            requests = query_after.requests - query_before.requests,
            hits = query_after.returned_hits - query_before.returned_hits,
            poses = query_after.pose_leaf_updates - query_before.pose_leaf_updates,
            insertions = query_after.insertion_leaf_updates - query_before.insertion_leaf_updates,
        ));
    }
    let report = format!(
        "{{\"version\":\"character-slide-flag-observation/1\",\"cases\":[{}],\"failures\":{:?}}}\n",
        rows.join(","),
        failures
    );
    println!("{report}");
    if let Some(path) = std::env::var_os("AIGAME_CHARACTER_SLIDE_EVIDENCE") {
        let path = std::path::PathBuf::from(path);
        assert!(
            path.is_absolute(),
            "Evidence path must be explicitly absolute"
        );
        let mut file = std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(path)
            .expect("Create a new character-flag evidence file");
        file.write_all(report.as_bytes()).unwrap();
    }
    assert!(
        failures.is_empty(),
        "Character slope contract: {failures:?}"
    );
}
