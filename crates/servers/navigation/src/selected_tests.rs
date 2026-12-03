use super::*;
fn map(hole: bool) -> Map2d {
    Map2d {
        version: "native-navigation-map2d/1".into(),
        polygons: vec![Polygon2d {
            id: "region:room".into(),
            layer: 1,
            outer: vec![[-8., -8.], [8., -8.], [8., 8.], [-8., 8.]],
            holes: if hole {
                vec![vec![[-1., -3.], [1., -3.], [1., 3.], [-1., 3.]]]
            } else {
                vec![]
            },
        }],
    }
}
fn world(hole: bool, count: usize) -> World {
    let mut w = World::new_2d(
        "nav:xy".into(),
        map(hole),
        Config::default(),
        (0..count).map(|i| format!("agent:{i}")).collect(),
    )
    .unwrap();
    w.select_avoidance(AvoidanceConfig {
        version: 1,
        neighbors: 16,
        distance: 4.,
        horizon: 1.,
    })
    .unwrap();
    w
}
fn ready(w: &mut World, t: &Token) {
    for _ in 0..MAX_ITERATIONS + 2 {
        w.advance(1).unwrap();
        if !matches!(
            w.request_state(t).unwrap().0,
            State::Queued | State::Searching
        ) {
            return;
        }
    }
    panic!("unterminated");
}
fn sample(t: &Token, p: [f32; 2], v: [f32; 2]) -> AvoidanceAgent {
    AvoidanceAgent {
        id: t.agent.clone(),
        token: Some(t.clone()),
        position: p,
        elevation: 0.,
        preferred: v,
        max_speed: 3.,
        layers: 1,
    }
}
#[test]
fn planar_holes_layers_and_dimension_are_real_query_contracts() {
    let mut w = world(true, 1);
    let t = w
        .request_2d("agent:0", [-5., 0.], [5., 0.], Filter::default())
        .unwrap();
    ready(&mut w, &t);
    let o = w.observe_2d(&t).unwrap();
    assert_eq!(o.status, "ready");
    assert!(o.points.len() > 2);
    for pair in o.points.windows(2) {
        for i in 0..=100 {
            let x = glam::Vec2::from(pair[0]).lerp(pair[1].into(), i as f32 / 100.);
            assert!(!(x.x > -1. && x.x < 1. && x.y > -3. && x.y < 3.));
        }
    }
    let excluded = w
        .request_2d(
            "agent:0",
            [-5., 0.],
            [5., 0.],
            Filter {
                include: 2,
                exclude: 0,
            },
        )
        .unwrap();
    ready(&mut w, &excluded);
    assert!(matches!(
        w.request_state(&excluded).unwrap().0,
        State::Outside
    ));
    assert_eq!(
        w.request("agent:0", [-5., 1., 0.], [5., 0., 0.], Filter::default())
            .unwrap_err()
            .code,
        "NAV_DIMENSION"
    );
    assert_eq!(
        w.replace_geometry(&map(false).geometry().unwrap(), Config::default())
            .unwrap_err()
            .code,
        "NAV_MAP2D_IMMUTABLE"
    );
}
#[test]
fn malformed_planar_rings_and_unsupported_connections_fail_admission() {
    let original = map(true);
    for kind in 0..6 {
        let mut m = original.clone();
        match kind {
            0 => m.polygons[0].outer.swap(1, 2),
            1 => m.polygons[0].holes[0][0] = [-8., 0.],
            2 => m.polygons[0].layer = 0,
            3 => m.polygons[0].outer[1] = m.polygons[0].outer[0],
            4 => m.polygons.push(m.polygons[0].clone()),
            _ => m.version = "native-navigation-map2d/2".into(),
        };
        assert!(m.geometry().is_err(), "case {kind}");
    }
    let mut json = serde_json::to_value(original).unwrap();
    json["portals"] = serde_json::json!([]);
    assert!(serde_json::from_value::<Map2d>(json).is_err());
}
#[test]
fn bounded_avoidance_crossing_saturation_and_surface_clamp() {
    let mut w = world(false, 19);
    let a = w
        .request_2d("agent:0", [-1., 0.], [5., 0.], Filter::default())
        .unwrap();
    let b = w
        .request_2d("agent:1", [1., 0.], [-5., 0.], Filter::default())
        .unwrap();
    ready(&mut w, &a);
    ready(&mut w, &b);
    let samples = vec![
        sample(&a, [-1., 0.], [2., 0.]),
        sample(&b, [1., 0.], [-2., 0.]),
    ];
    let batch = w.avoid(1, samples.clone()).unwrap();
    let (v, work) = w.avoidance_motion(&batch, 1, &a).unwrap();
    assert!(v[1].abs() > 0.1);
    assert_eq!(work.candidates, 34);
    assert_eq!(work.neighbors, 1);
    assert!(!work.saturated);
    let next = w.avoid(2, samples).unwrap();
    assert!(w.avoidance_motion(&batch, 2, &a).is_err());
    assert_eq!(w.avoidance_motion(&next, 2, &a).unwrap().0, v);
    let mut samples = vec![sample(&a, [-1., 0.], [2., 0.])];
    for i in 1..19 {
        samples.push(AvoidanceAgent {
            id: format!("agent:{i}"),
            token: None,
            position: [0., i as f32 * 0.02],
            elevation: 0.,
            preferred: [0.; 2],
            max_speed: 2.,
            layers: 1,
        });
    }
    let batch = w.avoid(3, samples).unwrap();
    let (v, work) = w.avoidance_motion(&batch, 3, &a).unwrap();
    assert_eq!(v, [0.; 2]);
    assert!(work.saturated);
    assert_eq!(work.neighbors, 16);
    assert_eq!(work.candidates, 0);
    let batch = w.avoid(4, vec![sample(&a, [7.79, 0.], [3., 0.])]).unwrap();
    let (v, work) = w.avoidance_motion(&batch, 4, &a).unwrap();
    assert!(work.map_limited);
    assert!(v[0] < 3.);
}
#[test]
fn selected_save_and_cancel_retarget_never_accept_previous_batches() {
    let mut w = world(false, 1);
    let a = w
        .request_2d("agent:0", [-3., 0.], [3., 0.], Filter::default())
        .unwrap();
    ready(&mut w, &a);
    w.follow_2d_step(
        &a,
        [-3., 0.],
        FollowSettings {
            speed: 2.,
            arrival_distance: 0.1,
        },
        0,
    )
    .unwrap();
    let batch = w.avoid(0, vec![sample(&a, [-3., 0.], [2., 0.])]).unwrap();
    let bytes = w.save().unwrap();
    let mut restored = World::restore_selected(
        "nav:xy",
        None,
        None,
        Some(map(false)),
        Config::default(),
        vec!["agent:0".into()],
        w.avoidance_config(),
        &bytes,
    )
    .unwrap();
    assert!(restored.avoidance_motion(&batch, 0, &a).is_err());
    assert_eq!(w.observe_2d(&a).unwrap(), restored.observe_2d(&a).unwrap());
    assert_eq!(
        w.follow_2d_step(
            &a,
            [-2.9, 0.],
            FollowSettings {
                speed: 2.,
                arrival_distance: 0.1
            },
            1
        )
        .unwrap(),
        restored
            .follow_2d_step(
                &a,
                [-2.9, 0.],
                FollowSettings {
                    speed: 2.,
                    arrival_distance: 0.1
                },
                1
            )
            .unwrap()
    );
    let mut altered = map(false);
    altered.polygons[0].layer = 2;
    assert!(
        World::restore_selected(
            "nav:xy",
            None,
            None,
            Some(altered),
            Config::default(),
            vec!["agent:0".into()],
            w.avoidance_config(),
            &bytes
        )
        .is_err()
    );
    w.cancel(&a).unwrap();
    assert!(w.avoidance_motion(&batch, 0, &a).is_err());
    let b = w
        .request_2d("agent:0", [-3., 0.], [0., 3.], Filter::default())
        .unwrap();
    assert!(b.version > a.version);
    assert!(w.avoidance_motion(&batch, 0, &a).is_err());
}

#[test]
fn regional_avoidance_release_and_restore_invalidate_derived_query_results() {
    let regions = RegionSource {
        version: "native-navigation-regions/1".into(),
        max_resident: 1,
        regions: (0..2)
            .map(|i| {
                let x = i as f32 * 10. - 4.;
                Region {
                    id: format!("region:{i}"),
                    geometry: Geometry {
                        vertices: vec![
                            [x, 0., -4.],
                            [x, 0., 4.],
                            [x + 12., 0., -4.],
                            [x + 12., 0., 4.],
                        ],
                        triangles: vec![[0, 1, 2], [2, 1, 3]],
                        areas: vec![],
                    },
                }
            })
            .collect(),
        portals: vec![RegionPortal {
            id: "portal:a".into(),
            regions: ["region:0".into(), "region:1".into()],
            position: [7., 0., 0.],
        }],
    };
    let mut w = World::new_regions(
        "nav:regions".into(),
        regions.clone(),
        Config::default(),
        vec!["agent:0".into()],
    )
    .unwrap();
    let config = AvoidanceConfig {
        version: 1,
        neighbors: 16,
        distance: 4.,
        horizon: 1.,
    };
    w.select_avoidance(config).unwrap();
    let t = w
        .request("agent:0", [0., 0., 0.], [15., 0., 0.], Filter::default())
        .unwrap();
    ready(&mut w, &t);
    assert!(matches!(
        w.request_state(&t).unwrap().0,
        State::Ready { .. }
    ));
    let batch = w.avoid(1, vec![sample(&t, [0., 0.], [2., 0.])]).unwrap();
    assert!(w.avoidance_motion(&batch, 1, &t).unwrap().0[0] > 1.9);
    assert_eq!(w.residency_work().unwrap().peak, 1);
    assert_eq!(w.release_idle_regions().unwrap(), 1);
    assert!(w.avoidance_motion(&batch, 1, &t).is_err());
    assert_eq!(w.residency_work().unwrap().resident, 0);
    let next = w.avoid(2, vec![sample(&t, [0., 0.], [2., 0.])]).unwrap();
    let bytes = w.save().unwrap();
    let mut copy = World::restore_selected(
        "nav:regions",
        None,
        Some(regions),
        None,
        Config::default(),
        vec!["agent:0".into()],
        Some(config),
        &bytes,
    )
    .unwrap();
    assert!(copy.avoidance_motion(&next, 2, &t).is_err());
    let resumed = copy.avoid(3, vec![sample(&t, [0., 0.], [2., 0.])]).unwrap();
    assert_eq!(
        w.avoidance_motion(&next, 2, &t).unwrap(),
        copy.avoidance_motion(&resumed, 3, &t).unwrap()
    );
    assert_eq!(copy.residency_work().unwrap().peak, 1);
}

#[test]
fn obstacle_revision_rejects_prior_avoidance_batch_and_preserves_destination_identity() {
    let mut w = world(false, 1);
    let old = w
        .request_2d("agent:0", [-3., 0.], [3., 0.], Filter::default())
        .unwrap();
    ready(&mut w, &old);
    let batch = w.avoid(1, vec![sample(&old, [-3., 0.], [2., 0.])]).unwrap();
    let update = w
        .update_obstacles(
            w.revision(),
            &[ObstacleChange::Upsert {
                obstacle: Obstacle {
                    id: "obstacle:a".into(),
                    min: [0., -1., -1.],
                    max: [1., 1., 1.],
                },
            }],
            &[AgentAnchor {
                agent: "agent:0".into(),
                position: [-3., 0., 0.],
            }],
        )
        .unwrap();
    assert!(update.changed);
    assert_eq!(update.replanned.len(), 1);
    let current = &update.replanned[0];
    assert_eq!(current.version, old.version);
    assert!(current.mesh_revision > old.mesh_revision);
    assert!(w.avoidance_motion(&batch, 1, &old).is_err());
    assert!(w.avoidance_motion(&batch, 1, current).is_err());
    ready(&mut w, current);
    assert!(matches!(
        w.request_state(current).unwrap().0,
        State::Ready { .. }
    ));
}
