use super::*;

#[test]
fn interior_obstacles_on_a_large_open_surface_keep_holes_blocked_and_routes_open() {
    let mut geometry = Geometry {
        vertices: vec![],
        triangles: vec![],
        areas: vec![],
    };
    for z in 0..=48 {
        for x in 0..=32 {
            geometry
                .vertices
                .push([x as f32 * 2. - 32., z as f32 * 0.008, z as f32 - 24.]);
        }
    }
    for z in 0..48 {
        for x in 0..32 {
            let a = z * 33 + x;
            geometry
                .triangles
                .extend([[a, a + 33, a + 1], [a + 1, a + 33, a + 34]]);
        }
    }
    let mut w = World::new(
        "navigation:interior-holes".into(),
        &geometry,
        Config {
            radius: 0.6,
            cell_size: 0.6,
            ..Config::default()
        },
        vec!["agent:a".into()],
    )
    .unwrap();
    let obstacles = [[-22., -10.], [3., 4.], [21., -7.]];
    for (i, [x, z]) in obstacles.into_iter().enumerate() {
        let result = w
            .update_obstacles(
                w.revision(),
                &[ObstacleChange::Upsert {
                    obstacle: Obstacle {
                        id: format!("obstacle:{i}"),
                        min: [x - 2.2, -0.1, z - 0.5],
                        max: [x + 2.2, 1., z + 0.5],
                    },
                }],
                &[],
            )
            .unwrap();
        assert!(result.changed);
        let token = w
            .request(
                "agent:a",
                [x, 0.1, z - 5.],
                [x, 0.1, z + 5.],
                Filter::default(),
            )
            .unwrap();
        for _ in 0..MAX_ITERATIONS + 2 {
            w.advance(1).unwrap();
            if !matches!(
                w.observe(&token).unwrap().state,
                State::Queued | State::Searching
            ) {
                break;
            }
        }
        let State::Ready { points } = w.observe(&token).unwrap().state else {
            panic!("route around internal obstacle was lost");
        };
        assert!(
            points.iter().any(|p| (p[0] - x).abs() > 2.2),
            "route crossed the obstacle: {points:?}"
        );
        w.cancel(&token).unwrap();
        let stale = w.revision() - 1;
        assert!(
            w.update_obstacles(
                stale,
                &[ObstacleChange::Remove {
                    id: format!("obstacle:{i}")
                }],
                &[]
            )
            .is_err()
        );
    }
    assert_eq!(w.work().source_rasterizations, 1);
    assert_eq!(w.obstacles().len(), 3);
    for i in 0..3 {
        w.update_obstacles(
            w.revision(),
            &[ObstacleChange::Remove {
                id: format!("obstacle:{i}"),
            }],
            &[],
        )
        .unwrap();
    }
    assert!(w.obstacles().is_empty());
}

#[test]
fn ready_route_does_not_steer_back_to_an_obsolete_query_start() {
    let geometry = Geometry {
        vertices: vec![[0., 0., 0.], [0., 0., 10.], [12., 0., 0.], [12., 0., 10.]],
        triangles: vec![[0, 1, 2], [2, 1, 3]],
        areas: vec![],
    };
    let mut world = World::new(
        "navigation:delayed-start".into(),
        &geometry,
        Config::default(),
        vec!["agent:a".into()],
    )
    .unwrap();
    let token = world
        .request(
            "agent:a",
            [1.5, 0.1, 4.],
            [10.5, 0.1, 4.],
            Filter::default(),
        )
        .unwrap();
    for _ in 0..MAX_ITERATIONS + 2 {
        world.advance(1).unwrap();
        if !matches!(
            world.observe(&token).unwrap().state,
            State::Queued | State::Searching
        ) {
            break;
        }
    }
    // A resident path starts at the captured request anchor; actual physics may
    // have progressed before completion. That start is not a destination.
    let result = world
        .follow(
            &token,
            [1.6, 0.1, 4.],
            FollowSettings {
                speed: 2.,
                arrival_distance: 0.15,
            },
        )
        .unwrap();
    assert_eq!(result.state, FollowState::Moving);
    assert!(
        result.translation[0] > 0.,
        "returned toward old query start: {result:?}"
    );
}

#[test]
fn single_mesh_uses_radius_clearance_without_tiled_region_padding() {
    let mut geometry = Geometry {
        vertices: vec![],
        triangles: vec![],
        areas: vec![],
    };
    for z in 0..=40 {
        for x in 0..=40 {
            geometry.vertices.push([x as f32 - 20., 0., z as f32 - 20.]);
        }
    }
    for z in 0..40 {
        for x in 0..40 {
            let a = z * 41 + x;
            geometry
                .triangles
                .extend([[a, a + 41, a + 1], [a + 1, a + 41, a + 42]]);
        }
    }
    let config = Config {
        radius: 0.4,
        cell_size: 0.4,
        ..Config::default()
    };
    let mut world = World::new(
        "navigation:single-mesh-boundary".into(),
        &geometry,
        config,
        vec!["agent:a".into()],
    )
    .unwrap();
    for target in [
        [19., 0.1, 0.],
        [-19., 0.1, 0.],
        [0., 0.1, 19.],
        [0., 0.1, -19.],
    ] {
        let token = world
            .request("agent:a", [0., 0.1, 0.], target, Filter::default())
            .unwrap();
        for _ in 0..MAX_ITERATIONS + 2 {
            world.advance(1).unwrap();
            if !matches!(
                world.observe(&token).unwrap().state,
                State::Queued | State::Searching
            ) {
                break;
            }
        }
        let observed = world.observe(&token).unwrap();
        let State::Ready { points } = observed.state else {
            panic!("interior target {target:?} rejected: {observed:?}");
        };
        assert!(
            glam::Vec3::from_array(*points.last().unwrap())
                .distance(glam::Vec3::from_array(target))
                < 0.001
        );
    }
    // Radius erosion must remain; removing tile padding does not authorize edge clipping.
    for target in [
        [20., 0.1, 0.],
        [-20., 0.1, 0.],
        [0., 0.1, 20.],
        [0., 0.1, -20.],
    ] {
        let token = world
            .request("agent:a", [0., 0.1, 0.], target, Filter::default())
            .unwrap();
        for _ in 0..MAX_ITERATIONS + 2 {
            world.advance(1).unwrap();
            if !matches!(
                world.observe(&token).unwrap().state,
                State::Queued | State::Searching
            ) {
                break;
            }
        }
        assert_eq!(world.observe(&token).unwrap().state, State::Outside);
    }
}
