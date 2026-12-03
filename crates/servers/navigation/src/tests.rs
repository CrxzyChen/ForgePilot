use super::*;
#[path = "follow_tests.rs"]
mod follow_tests;

fn geometry(case: &str) -> Geometry {
    let mut vertices = Vec::new();
    let mut triangles = Vec::new();
    let mut areas = Vec::new();
    for z in 0..=10 {
        for x in 0..=12 {
            vertices.push([
                x as f32,
                if case == "ramp" { x as f32 * 0.25 } else { 0.0 },
                z as f32,
            ]);
        }
    }
    for z in 0..10 {
        for x in 0..12 {
            if (case == "hole" && (5..7).contains(&x) && (2..7).contains(&z))
                || (case == "barrier" && (5..7).contains(&x))
            {
                continue;
            }
            let a = z * 13 + x;
            triangles.extend([[a, a + 13, a + 1], [a + 1, a + 13, a + 14]]);
            areas.extend(
                [if case == "areas" && (5..7).contains(&x) {
                    2
                } else {
                    1
                }; 2],
            );
        }
    }
    Geometry {
        vertices,
        triangles,
        areas,
    }
}
fn world(case: &str) -> World {
    World::new(
        "navigation:room".into(),
        &geometry(case),
        Config::default(),
        vec!["actor:a".into(), "actor:b".into()],
    )
    .unwrap()
}
fn request(world: &mut World) -> Token {
    world
        .request("actor:a", [1.5, 0., 4.], [10.5, 0., 4.], Filter::default())
        .unwrap()
}
fn finish(world: &mut World, token: &Token) -> Observation {
    for _ in 0..MAX_ITERATIONS + 2 {
        let before = world.work();
        let used = world.advance(1).unwrap();
        let after = world.work();
        assert!(used <= 1 && after.iterations - before.iterations <= 1);
        let result = world.observe(token).unwrap();
        if !matches!(result.state, State::Queued | State::Searching) {
            return result;
        }
    }
    panic!("request failed to terminate")
}

#[test]
fn generated_obstacle_route_reuses_resident_mesh_and_is_repeatable() {
    let mut runs = Vec::new();
    for _ in 0..3 {
        let mut w = world("hole");
        let t = request(&mut w);
        let result = finish(&mut w, &t);
        let State::Ready { points } = &result.state else {
            panic!("{result:?}");
        };
        assert!(points.len() > 2 && points.len() <= MAX_PATH);
        for pair in points.windows(2) {
            for i in 0..=100 {
                let p = glam::Vec3::from_array(pair[0])
                    .lerp(glam::Vec3::from_array(pair[1]), i as f32 / 100.0);
                assert!(!(p.x > 5. && p.x < 7. && p.z > 2. && p.z < 7.));
            }
        }
        assert!((points.last().unwrap()[0] - 10.5).abs() < 0.01);
        let idle = w.work();
        for _ in 0..60 {
            assert_eq!(w.advance(MAX_ADVANCE).unwrap(), 0);
            assert_eq!(w.observe(&t).unwrap(), result);
        }
        assert_eq!(w.work(), idle);
        let again = request(&mut w);
        let second = finish(&mut w, &again);
        assert_eq!(second.state, result.state);
        assert_eq!(w.work().cooks, 1);
        assert_eq!(w.work().query_starts, 2);
        runs.push((result, w.work()));
    }
    assert_eq!(runs[0], runs[1]);
    assert_eq!(runs[1], runs[2]);
}

#[test]
fn disconnected_and_outside_have_distinct_terminal_results() {
    let mut w = world("barrier");
    let t = request(&mut w);
    assert_eq!(finish(&mut w, &t).state, State::Unreachable);
    let outside = w
        .request("actor:a", [-10., 0., 4.], [10.5, 0., 4.], Filter::default())
        .unwrap();
    assert_eq!(finish(&mut w, &outside).state, State::Outside);
}

#[test]
fn source_areas_filter_the_actual_corridor() {
    let mut w = world("areas");
    let t = request(&mut w);
    assert!(matches!(finish(&mut w, &t).state, State::Ready { .. }));
    let blocked = w
        .request(
            "actor:a",
            [1.5, 0., 4.],
            [10.5, 0., 4.],
            Filter {
                include: 1,
                exclude: 0,
            },
        )
        .unwrap();
    assert_eq!(finish(&mut w, &blocked).state, State::Unreachable);
}

#[test]
fn ramp_paths_retain_generated_height() {
    let mut w = world("ramp");
    let t = w
        .request(
            "actor:a",
            [1.5, 0.375, 4.],
            [10.5, 2.625, 4.],
            Filter::default(),
        )
        .unwrap();
    let State::Ready { points } = finish(&mut w, &t).state else {
        panic!("ramp must be reachable");
    };
    assert!(points.last().unwrap()[1] > 2.);
    assert!(points.iter().all(|[x, y, _]| (y - x * 0.25).abs() <= 0.25));
}

#[test]
fn retarget_and_cancel_drop_obsolete_in_progress_queries() {
    let mut w = world("hole");
    let old = request(&mut w);
    w.advance(1).unwrap();
    assert_eq!(w.observe(&old).unwrap().state, State::Searching);
    let new = w
        .request("actor:a", [1.5, 0., 4.], [2., 0., 4.], Filter::default())
        .unwrap();
    assert_eq!(w.observe(&old).unwrap_err().code, "NAV_STALE_REQUEST");
    assert_eq!(w.cancel(&old).unwrap_err().code, "NAV_STALE_REQUEST");
    let State::Ready { points } = finish(&mut w, &new).state else {
        panic!("new target must finish");
    };
    assert!((points.last().unwrap()[0] - 2.).abs() < 0.01);
    let cancel = request(&mut w);
    w.advance(1).unwrap();
    w.cancel(&cancel).unwrap();
    let work = w.work();
    assert_eq!(w.advance(MAX_ADVANCE).unwrap(), 0);
    assert_eq!(w.observe(&cancel).unwrap().state, State::Cancelled);
    assert_eq!(w.work(), work);
    for _ in 0..1000 {
        request(&mut w);
    }
    assert_eq!(w.pending.len(), 1);
}

#[test]
fn replacement_invalidates_requests_and_failure_preserves_live_state() {
    let mut w = world("hole");
    let t = request(&mut w);
    w.advance(2).unwrap();
    let old = w.observe(&t).unwrap();
    let work = w.work();
    let mut bad = geometry("open");
    bad.vertices[0][0] = f32::NAN;
    assert!(w.replace_geometry(&bad, Config::default()).is_err());
    assert_eq!(w.observe(&t).unwrap(), old);
    assert_eq!(w.work(), work);
    assert!(
        !w.replace_geometry(&geometry("hole"), Config::default())
            .unwrap()
    );
    assert_eq!(w.observe(&t).unwrap(), old);
    assert_eq!(w.work(), work);
    assert!(
        w.replace_geometry(&geometry("barrier"), Config::default())
            .unwrap()
    );
    assert_eq!(w.observe(&t).unwrap_err().code, "NAV_STALE_REQUEST");
    assert_eq!(w.advance(MAX_ADVANCE).unwrap(), 0);
    let next = request(&mut w);
    assert_eq!(finish(&mut w, &next).state, State::Unreachable);
    assert_eq!(w.work().cooks, 2);
}

#[test]
fn replacement_invalidates_queued_searching_and_ready_requests() {
    for phase in 0..3 {
        let mut w = world("hole");
        let token = request(&mut w);
        if phase == 1 {
            w.advance(1).unwrap();
            assert_eq!(w.observe(&token).unwrap().state, State::Searching);
        } else if phase == 2 {
            assert!(matches!(finish(&mut w, &token).state, State::Ready { .. }));
        } else {
            assert_eq!(w.observe(&token).unwrap().state, State::Queued);
        }
        w.replace_geometry(&geometry("barrier"), Config::default())
            .unwrap();
        assert_eq!(w.observe(&token).unwrap_err().code, "NAV_STALE_REQUEST");
        assert_eq!(w.cancel(&token).unwrap_err().code, "NAV_STALE_REQUEST");
        let work = w.work();
        assert_eq!(w.advance(MAX_ADVANCE).unwrap(), 0);
        assert_eq!(w.work(), work);
        let next = request(&mut w);
        assert_eq!(finish(&mut w, &next).state, State::Unreachable);
    }
}

#[test]
fn shared_budget_is_fair_and_rejects_excess_before_mutation() {
    let mut w = world("hole");
    let a = request(&mut w);
    let b = w
        .request("actor:b", [1.5, 0., 4.], [10.5, 0., 4.], Filter::default())
        .unwrap();
    assert_eq!(w.advance(2).unwrap(), 2);
    assert_eq!(w.observe(&a).unwrap().state, State::Searching);
    assert_eq!(w.observe(&b).unwrap().state, State::Searching);
    w.advance(2).unwrap();
    assert_eq!(w.observe(&a).unwrap().iterations, 1);
    assert_eq!(w.observe(&b).unwrap().iterations, 1);
    let before = w.work();
    assert_eq!(
        w.advance(MAX_ADVANCE + 1).unwrap_err().code,
        "NAV_ADVANCE_BUDGET"
    );
    assert_eq!(w.work(), before);
    let a = finish(&mut w, &a);
    let b = finish(&mut w, &b);
    assert_eq!(a.state, b.state);
}

#[test]
fn invalid_admission_never_enters_backend() {
    let good = geometry("open");
    let try_new =
        |g: &Geometry, c: Config, ids: Vec<String>| World::new("navigation:room".into(), g, c, ids);
    assert_eq!(
        try_new(&good, Config::default(), vec!["actor:a".into(); 2])
            .unwrap_err()
            .code,
        "NAV_ID_DUPLICATE"
    );
    let mut bad = good.clone();
    bad.triangles[0][1] = u32::MAX;
    assert_eq!(
        try_new(&bad, Config::default(), vec![]).unwrap_err().code,
        "NAV_SOURCE_INDEX"
    );
    bad = good.clone();
    bad.triangles[0] = [0; 3];
    assert_eq!(
        try_new(&bad, Config::default(), vec![]).unwrap_err().code,
        "NAV_SOURCE_DEGENERATE"
    );
    bad = good.clone();
    bad.vertices.resize(4097, [0.; 3]);
    assert_eq!(
        try_new(&bad, Config::default(), vec![]).unwrap_err().code,
        "NAV_SOURCE_LIMIT"
    );
    bad = good.clone();
    bad.areas[0] = 16;
    assert_eq!(
        try_new(&bad, Config::default(), vec![]).unwrap_err().code,
        "NAV_SOURCE_INVALID"
    );
    assert_eq!(
        try_new(
            &good,
            Config {
                cell_size: 0.,
                ..Config::default()
            },
            vec![]
        )
        .unwrap_err()
        .code,
        "NAV_CONFIG_INVALID"
    );
    bad = good.clone();
    for p in &mut bad.vertices {
        p[1] = p[0] * 2.;
    }
    assert_eq!(
        try_new(&bad, Config::default(), vec![]).unwrap_err().code,
        "NAV_NO_WALKABLE_SURFACE"
    );
    let mut w = world("open");
    let before = w.work();
    assert_eq!(
        w.request("actor:unknown", [0.; 3], [1.; 3], Filter::default())
            .unwrap_err()
            .code,
        "NAV_AGENT_UNKNOWN"
    );
    assert_eq!(
        w.request("actor:a", [f32::INFINITY; 3], [1.; 3], Filter::default())
            .unwrap_err()
            .code,
        "NAV_REQUEST_INVALID"
    );
    assert_eq!(w.work(), before);
}

#[test]
fn node_exhaustion_flags_survive_success_and_tiny_pools_reject() {
    use recastnavigation_rs::{XError, detour::*};
    let w = world("hole");
    assert!(matches!(
        DtNavMeshQuery::with_mesh(w.mesh.single().unwrap().1, 1),
        Err(XError::InvalidParam)
    ));
    let query = DtNavMeshQuery::with_mesh(w.mesh.single().unwrap().1, 4).unwrap();
    let filter = DtQueryFilter::default();
    let (a, ap) = query
        .find_nearest_poly_1(&[1.5, 0., 4.], &[0.1, 0.3, 0.1], &filter)
        .unwrap();
    let (b, bp) = query
        .find_nearest_poly_1(&[10.5, 0., 4.], &[0.1, 0.3, 0.1], &filter)
        .unwrap();
    let mut corridor = [DtPolyRef::default(); 128];
    let (status, n) = query.find_path_status(a, b, &ap, &bp, &filter, &mut corridor);
    assert!(status.out_of_nodes());
    assert_ne!(corridor[..n].last(), Some(&b));
    let full = DtNavMeshQuery::with_mesh(w.mesh.single().unwrap().1, 128).unwrap();
    let (status, n) = full.find_path_status(a, b, &ap, &bp, &filter, &mut corridor);
    assert!(status.succeeded() && !status.partial() && !status.out_of_nodes());
    let mut short = [[0.0; 3]; 1];
    let (status, count) =
        full.find_straight_path_status(&ap, &bp, &corridor[..n], &mut short, None, None, 0);
    assert!(status.buffer_too_small());
    assert_eq!(count, 1);
    assert!(dt_overlap_bounds(&[0; 3], &[1; 3], &[1; 3], &[2; 3]));
    assert!(!dt_overlap_bounds(&[0; 3], &[1; 3], &[0, 0, 2], &[1, 1, 3]));
}

#[test]
fn terrain_replan_preserves_destinations_and_failed_or_same_geometry() {
    let mut w = world("flat");
    let old = request(&mut w);
    finish(&mut w, &old);
    let cancelled = w
        .request("actor:b", [1.5, 0., 7.], [10.5, 0., 7.], Filter::default())
        .unwrap();
    w.cancel(&cancelled).unwrap();
    let anchors = [AgentAnchor {
        agent: "actor:a".into(),
        position: [3., 0., 4.],
    }];
    let targets = [AgentAnchor {
        agent: "actor:a".into(),
        position: [10.5, 0., 4.],
    }];
    let before = w.work();
    assert!(
        w.replace_geometry_replan(&geometry("flat"), Config::default(), &anchors, &targets)
            .unwrap()
            .is_empty()
    );
    assert_eq!(w.work().cooks, before.cooks);
    let mut g = geometry("flat");
    for v in &mut g.vertices {
        v[1] = -0.6 * (1. - ((v[0] - 6.) / 3.).powi(2)).max(0.);
    }
    let mut broken = g.clone();
    broken.triangles[0] = [0, 0, 0];
    assert!(
        w.replace_geometry_replan(&broken, Config::default(), &anchors, &targets)
            .is_err()
    );
    assert!(w.observe(&old).is_ok());
    let next = w
        .replace_geometry_replan(&g, Config::default(), &anchors, &targets)
        .unwrap();
    assert_eq!(next.len(), 1);
    assert_eq!(next[0].version, old.version);
    assert_eq!(next[0].mesh_revision, old.mesh_revision + 1);
    assert_eq!(w.observe(&old).unwrap_err().code, "NAV_STALE_REQUEST");
    assert!(matches!(
        finish(&mut w, &next[0]).state,
        State::Ready { .. }
    ));
    assert_eq!(w.active_agents(), vec!["actor:a"]);
}
