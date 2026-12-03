use super::*;

fn source() -> RegionSource {
    RegionSource {
        version: "native-navigation-regions/1".into(),
        max_resident: 1,
        regions: (0..3)
            .map(|i| {
                let x = i as f32 * 10.;
                Region {
                    id: format!("region:{i}"),
                    geometry: Geometry {
                        vertices: vec![
                            [x, 0., -3.],
                            [x, 0., 3.],
                            [x + 12., 0., -3.],
                            [x + 12., 0., 3.],
                        ],
                        triangles: vec![[0, 1, 2], [2, 1, 3]],
                        areas: vec![],
                    },
                }
            })
            .collect(),
        portals: (0..2)
            .map(|i| RegionPortal {
                id: format!("portal:{i}"),
                regions: [format!("region:{i}"), format!("region:{}", i + 1)],
                position: [11. + 10. * i as f32, 0.1, 0.],
            })
            .collect(),
    }
}
fn world() -> World {
    World::new_regions(
        "nav:regions".into(),
        source(),
        Config::default(),
        vec!["agent:a".into(), "agent:b".into()],
    )
    .unwrap()
}
fn request(world: &mut World) -> Token {
    world
        .request("agent:a", [2., 0.1, 0.], [30., 0.1, 0.], Filter::default())
        .unwrap()
}
fn complete(world: &mut World, token: &Token) {
    for _ in 0..100 {
        world.advance(MAX_ADVANCE).unwrap();
        if !matches!(
            world.observe(token).unwrap().state,
            State::Queued | State::Searching
        ) {
            return;
        }
    }
    panic!("bounded route did not complete");
}
#[test]
fn cross_region_path_respects_one_mesh_limit_releases_and_follows_without_meshes() {
    let mut world = world();
    let token = request(&mut world);
    assert_eq!(world.residency_work().unwrap().loads, 0);
    for expected in 1..=3 {
        world.advance(MAX_ADVANCE).unwrap();
        let work = world.residency_work().unwrap();
        assert_eq!(work.loads, expected);
        assert_eq!(work.resident, 1);
        assert_eq!(work.peak, 1);
    }
    let State::Ready { points } = world.observe(&token).unwrap().state else {
        panic!("missing route")
    };
    assert_eq!(points.last(), Some(&[30., 0.1, 0.]));
    assert!(points.contains(&[11., 0.1, 0.]));
    assert!(points.contains(&[21., 0.1, 0.]));
    assert_eq!(world.release_idle_regions().unwrap(), 1);
    let mut position = [2., 0.1, 0.];
    let settings = FollowSettings {
        speed: 10.,
        arrival_distance: 0.01,
    };
    let mut arrived = false;
    for tick in 0..240 {
        let f = world.follow_step(&token, position, settings, tick).unwrap();
        if f.state == FollowState::Arrived {
            arrived = true;
            break;
        }
        for i in 0..3 {
            position[i] += f.translation[i];
        }
    }
    assert!(arrived);
    assert_eq!(world.residency_work().unwrap().resident, 0);
}
#[test]
fn cache_hit_cancel_fifo_and_retarget_never_evict_a_live_query() {
    let mut world = world();
    let old = request(&mut world);
    world.advance(1).unwrap();
    assert_eq!(
        world.release_idle_regions().unwrap_err().code,
        "NAV_REGION_BUSY"
    );
    let other = world
        .request("agent:b", [2., 0.1, 1.], [5., 0.1, 1.], Filter::default())
        .unwrap();
    assert_eq!(world.observe(&other).unwrap().state, State::Queued);
    world.cancel(&old).unwrap();
    assert_eq!(world.observe(&old).unwrap().state, State::Cancelled);
    complete(&mut world, &other);
    assert!(matches!(
        world.observe(&other).unwrap().state,
        State::Ready { .. }
    ));
    assert_eq!(world.residency_work().unwrap().loads, 1);
    assert!(world.residency_work().unwrap().hits > 0);
    let new = request(&mut world);
    assert_eq!(world.observe(&old).unwrap_err().code, "NAV_STALE_REQUEST");
    complete(&mut world, &new);
    assert!(matches!(
        world.observe(&new).unwrap().state,
        State::Ready { .. }
    ));
    let back = world
        .request("agent:a", [30., 0.1, 0.], [2., 0.1, 0.], Filter::default())
        .unwrap();
    complete(&mut world, &back);
    assert!(matches!(
        world.observe(&back).unwrap().state,
        State::Ready { .. }
    ));
    assert_eq!(world.residency_work().unwrap().peak, 1);
}
#[test]
fn absent_route_invalid_portal_and_cold_local_failure_are_not_empty_success() {
    let mut missing = source();
    missing.portals.clear();
    let mut world = World::new_regions(
        "nav:regions".into(),
        missing,
        Config::default(),
        vec!["agent:a".into()],
    )
    .unwrap();
    let token = request(&mut world);
    complete(&mut world, &token);
    assert_eq!(world.observe(&token).unwrap().state, unavailable());
    assert_eq!(world.residency_work().unwrap().loads, 0);
    let mut bad = source();
    bad.portals[0].position = [15., 0.1, 0.];
    assert_eq!(
        World::new_regions("nav:regions".into(), bad, Config::default(), vec![])
            .unwrap_err()
            .code,
        "NAV_REGION_PORTAL_INVALID"
    );
    let mut narrow = source();
    narrow.portals[0].position[2] = 2.99;
    let mut world = World::new_regions(
        "nav:regions".into(),
        narrow,
        Config::default(),
        vec!["agent:a".into()],
    )
    .unwrap();
    let token = request(&mut world);
    complete(&mut world, &token);
    assert_eq!(world.observe(&token).unwrap().state, unavailable());
    let outside = world
        .request("agent:a", [2., 0.1, 0.], [100., 0.1, 0.], Filter::default())
        .unwrap();
    complete(&mut world, &outside);
    assert_eq!(world.observe(&outside).unwrap().state, State::Outside);
    assert_eq!(
        world.validate_obstacle_changes(1, &[]).unwrap_err().code,
        "NAV_REGION_UPDATE_UNSUPPORTED"
    );
}
#[test]
fn region_admission_limits_ids_references_geometry_and_iterations_stay_bounded() {
    for capacity in [0, 9] {
        let mut s = source();
        s.max_resident = capacity;
        assert_eq!(
            World::new_regions("nav:r".into(), s, Config::default(), vec![])
                .unwrap_err()
                .code,
            "NAV_REGION_SOURCE_LIMIT"
        );
    }
    let mut s = source();
    s.regions[1].id = s.regions[0].id.clone();
    assert_eq!(
        World::new_regions("nav:r".into(), s, Config::default(), vec![])
            .unwrap_err()
            .code,
        "NAV_REGION_ID_INVALID"
    );
    let mut s = source();
    s.portals[0].regions[0] = "region:missing".into();
    assert_eq!(
        World::new_regions("nav:r".into(), s, Config::default(), vec![])
            .unwrap_err()
            .code,
        "NAV_REGION_REFERENCE_INVALID"
    );
    let mut s = source();
    s.regions[0].geometry.triangles[0][0] = 999;
    assert_eq!(
        World::new_regions("nav:r".into(), s, Config::default(), vec![])
            .unwrap_err()
            .code,
        "NAV_SOURCE_INDEX"
    );
    let mut world = world();
    assert_eq!(
        world.advance(MAX_ADVANCE + 1).unwrap_err().code,
        "NAV_ADVANCE_BUDGET"
    );
}
#[test]
fn region_save_replays_search_and_ready_paths_rejects_tampered_source_path_and_queue() {
    let mut world = world();
    let token = request(&mut world);
    world.advance(1).unwrap();
    let other = world
        .request("agent:b", [30., 0.1, 1.], [2., 0.1, 1.], Filter::default())
        .unwrap();
    let restore = |bytes: &[u8]| {
        World::restore_regions(
            "nav:regions",
            source(),
            Config::default(),
            vec!["agent:a".into(), "agent:b".into()],
            bytes,
        )
    };
    let bytes = world.save().unwrap();
    let mut copy = restore(&bytes).unwrap();
    assert_eq!(
        world.observe(&token).unwrap(),
        copy.observe(&token).unwrap()
    );
    for _ in 0..6 {
        world.advance(64).unwrap();
        copy.advance(64).unwrap();
        assert_eq!(
            world.observe(&token).unwrap(),
            copy.observe(&token).unwrap()
        );
        assert_eq!(
            world.observe(&other).unwrap(),
            copy.observe(&other).unwrap()
        );
    }
    world
        .follow_step(
            &token,
            [3., 0.1, 0.],
            FollowSettings {
                speed: 3.,
                arrival_distance: 0.1,
            },
            19,
        )
        .unwrap();
    let bytes = world.save().unwrap();
    let copy = restore(&bytes).unwrap();
    assert_eq!(bytes, copy.save().unwrap());
    let bad = checkpoint::forge(&bytes, |v| {
        v["payload"]["agents"][0]["task"]["state"]["Ready"]["points"][1][0] = 99.into();
    });
    assert_eq!(restore(&bad).unwrap_err().code, "NAV_SAVE_INVALID");
    let bad = checkpoint::forge(&bytes, |v| {
        v["payload"]["pending"] = serde_json::json!(["agent:a"]);
    });
    assert_eq!(restore(&bad).unwrap_err().code, "NAV_SAVE_INVALID");
    let mut changed = source();
    changed.portals[0].position[2] = 0.1;
    assert_eq!(
        World::restore_regions(
            "nav:regions",
            changed,
            Config::default(),
            vec!["agent:a".into(), "agent:b".into()],
            &bytes
        )
        .unwrap_err()
        .code,
        "NAV_SAVE_SOURCE"
    );
    world.cancel(&token).unwrap();
    let cancelled = world.save().unwrap();
    assert_eq!(restore(&cancelled).unwrap().save().unwrap(), cancelled);
}

#[test]
fn restore_preserves_lru_cold_preparation_boundaries_for_reverse_agent_completion_order() {
    let mut live = world();
    let b = live
        .request("agent:b", [2., 0.1, 0.], [30., 0.1, 0.], Filter::default())
        .unwrap();
    complete(&mut live, &b);
    let a = live
        .request("agent:a", [30., 0.1, 1.], [2., 0.1, 1.], Filter::default())
        .unwrap();
    complete(&mut live, &a);
    let saved = live.save().unwrap();
    let mut copy = World::restore_regions(
        "nav:regions",
        source(),
        Config::default(),
        vec!["agent:a".into(), "agent:b".into()],
        &saved,
    )
    .unwrap();
    assert_eq!(saved, copy.save().unwrap());
    let a = request(&mut live);
    let b = request(&mut copy);
    for _ in 0..4 {
        assert_eq!(live.advance(64).unwrap(), copy.advance(64).unwrap());
        assert_eq!(live.observe(&a).unwrap(), copy.observe(&b).unwrap());
    }
}

#[test]
fn searching_native_query_restores_on_its_owned_mesh_and_forged_concurrent_queries_reject() {
    let mut geometry = Geometry {
        vertices: vec![],
        triangles: vec![],
        areas: vec![],
    };
    for z in 0..=10 {
        for x in 0..=12 {
            geometry.vertices.push([x as f32, 0., z as f32]);
        }
    }
    for z in 0..10 {
        for x in 0..12 {
            if (5..7).contains(&x) && (2..7).contains(&z) {
                continue;
            }
            let a = z * 13 + x;
            geometry
                .triangles
                .extend([[a, a + 13, a + 1], [a + 1, a + 13, a + 14]]);
        }
    }
    let source = RegionSource {
        version: "native-navigation-regions/1".into(),
        max_resident: 1,
        regions: vec![Region {
            id: "region:hole".into(),
            geometry,
        }],
        portals: vec![],
    };
    let mut live = World::new_regions(
        "nav:hole".into(),
        source.clone(),
        Config::default(),
        vec!["agent:a".into(), "agent:b".into()],
    )
    .unwrap();
    let token = live
        .request(
            "agent:a",
            [1.5, 0.1, 4.],
            [10.5, 0.1, 4.],
            Filter::default(),
        )
        .unwrap();
    live.advance(1).unwrap();
    assert!(
        live.task(&token)
            .unwrap()
            .route
            .as_ref()
            .unwrap()
            .local
            .query
            .is_some()
    );
    let saved = live.save().unwrap();
    let restore = |bytes: &[u8]| {
        World::restore_regions(
            "nav:hole",
            source.clone(),
            Config::default(),
            vec!["agent:a".into(), "agent:b".into()],
            bytes,
        )
    };
    let mut copy = restore(&saved).unwrap();
    for _ in 0..100 {
        assert_eq!(live.advance(1).unwrap(), copy.advance(1).unwrap());
        assert_eq!(live.observe(&token).unwrap(), copy.observe(&token).unwrap());
    }
    assert!(matches!(
        copy.observe(&token).unwrap().state,
        State::Ready { .. }
    ));
    let forged = checkpoint::forge(&saved, |v| {
        let mut agent = v["payload"]["agents"][0].clone();
        agent["id"] = "agent:b".into();
        agent["task"]["token"]["agent"] = "agent:b".into();
        v["payload"]["agents"][1] = agent;
        v["payload"]["pending"] = serde_json::json!(["agent:a", "agent:b"]);
    });
    assert_eq!(restore(&forged).unwrap_err().code, "NAV_SAVE_INVALID");
}
