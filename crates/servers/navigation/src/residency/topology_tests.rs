use super::*;
fn source(n: usize) -> RegionSource {
    RegionSource {
        version: "native-navigation-regions/2".into(),
        max_resident: 1,
        regions: (0..n)
            .map(|i| {
                let x = i as f32 * 10.;
                Region {
                    id: format!("region:{i:03}"),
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
        portals: (0..n - 1)
            .map(|i| RegionPortal {
                id: format!("portal:{i:03}"),
                regions: [format!("region:{i:03}"), format!("region:{:03}", i + 1)],
                position: [11. + 10. * i as f32, 0.1, 0.],
            })
            .collect(),
    }
}
fn world(n: usize) -> World {
    World::new_region_graph(
        "nav:graph".into(),
        source(n),
        Config::default(),
        vec!["agent:a".into()],
    )
    .unwrap()
}
fn complete(w: &mut World, t: &Token) {
    for _ in 0..300 {
        w.advance(MAX_ADVANCE).unwrap();
        if !matches!(
            w.observe(t).unwrap().state,
            State::Queued | State::Searching
        ) {
            return;
        }
    }
    panic!("bounded query did not finish")
}
fn anchor() -> Vec<AgentAnchor> {
    vec![AgentAnchor {
        agent: "agent:a".into(),
        position: [2., 0.1, 0.],
    }]
}
#[test]
fn graph_long_route_exceeds_old_region_bound_and_retires_only_derived_meshes() {
    let mut w = world(96);
    let t = w
        .request("agent:a", [2., 0.1, 0.], [960., 0.1, 0.], Filter::default())
        .unwrap();
    complete(&mut w, &t);
    let State::Ready { points } = w.observe(&t).unwrap().state else {
        panic!("route")
    };
    assert_eq!(points.last(), Some(&[960., 0.1, 0.]));
    assert!(points.len() > 64);
    let work = w.residency_work().unwrap();
    assert_eq!(work.loads, 96);
    assert_eq!(work.peak, 1);
    assert_eq!(work.resident, 1);
    assert_eq!(w.release_idle_regions().unwrap(), 1);
    assert!(matches!(w.observe(&t).unwrap().state, State::Ready { .. }));
    assert!(World::new_regions("nav:old".into(), source(96), Config::default(), vec![]).is_err());
    let mut old = source(96);
    old.version = "native-navigation-regions/1".into();
    assert!(World::new_regions("nav:old".into(), old, Config::default(), vec![]).is_err());
    assert!(
        World::new_region_graph("nav:over".into(), source(257), Config::default(), vec![]).is_err()
    );
}
#[test]
fn graph_atomic_versions_queries_before_eviction_unavailable_and_cancel() {
    let mut w = world(3);
    let old = w
        .request("agent:a", [2., 0.1, 0.], [30., 0.1, 0.], Filter::default())
        .unwrap();
    w.advance(1).unwrap();
    assert_eq!(w.residency_work().unwrap().resident, 1);
    let snapshot = w.save().unwrap();
    let changes = vec![
        RegionChange::Availability {
            id: "region:000".into(),
            available: false,
        },
        RegionChange::MovePortal {
            id: "portal:absent".into(),
            position: [11., 0.1, 0.],
        },
    ];
    assert!(w.update_regions(1, &changes, &anchor()).is_err());
    assert_eq!(w.save().unwrap(), snapshot);
    let update = w.update_regions(1, &changes[..1], &anchor()).unwrap();
    assert_eq!(update.revision, 2);
    assert_eq!(w.residency_work().unwrap().resident, 0);
    assert_eq!(w.observe(&old).unwrap_err().code, "NAV_STALE_REQUEST");
    let t = update.replanned[0].clone();
    complete(&mut w, &t);
    assert_eq!(
        w.observe(&t).unwrap().state,
        State::Failed {
            code: "NAV_REGION_UNAVAILABLE".into()
        }
    );
    assert!(w.update_regions(1, &changes[..1], &anchor()).is_err());
    let t = w
        .update_regions(
            2,
            &[RegionChange::Availability {
                id: "region:000".into(),
                available: true,
            }],
            &anchor(),
        )
        .unwrap()
        .replanned[0]
        .clone();
    w.advance(1).unwrap();
    w.cancel(&t).unwrap();
    assert_eq!(w.observe(&t).unwrap().state, State::Cancelled);
    let moved = RegionChange::MovePortal {
        id: "portal:000".into(),
        position: [11., 0.1, 1.],
    };
    assert!(
        w.update_regions(3, &[moved.clone()], &[])
            .unwrap()
            .replanned
            .is_empty()
    );
    let no = w.update_regions(4, &[moved], &[]).unwrap();
    assert!(!no.changed);
    assert_eq!(no.revision, 4);
    let restored = World::restore_region_graph(
        "nav:graph",
        source(3),
        Config::default(),
        vec!["agent:a".into()],
        &w.save().unwrap(),
    )
    .unwrap();
    assert_eq!(w.save().unwrap(), restored.save().unwrap());
    assert_eq!(
        restored.checkpoint_requests().next().unwrap().1,
        &State::Cancelled
    );
}
#[test]
fn graph_move_remove_and_complete_checkpoint_keep_current_query_and_lru() {
    let mut w = world(8);
    w.request("agent:a", [2., 0.1, 0.], [80., 0.1, 0.], Filter::default())
        .unwrap();
    w.advance(1).unwrap();
    let t = w
        .update_regions(
            1,
            &[RegionChange::MovePortal {
                id: "portal:003".into(),
                position: [41., 0.1, 1.],
            }],
            &anchor(),
        )
        .unwrap()
        .replanned[0]
        .clone();
    for _ in 0..4 {
        w.advance(MAX_ADVANCE).unwrap();
    }
    let bytes = w.save().unwrap();
    let mut restored = World::restore_region_graph(
        "nav:graph",
        source(8),
        Config::default(),
        vec!["agent:a".into()],
        &bytes,
    )
    .unwrap();
    assert_eq!(restored.save().unwrap(), bytes);
    for _ in 0..10 {
        w.advance(3).unwrap();
        restored.advance(3).unwrap();
        assert_eq!(w.observe(&t).unwrap(), restored.observe(&t).unwrap());
        assert_eq!(w.save().unwrap(), restored.save().unwrap());
    }
    let t = w
        .update_regions(
            2,
            &[RegionChange::RemovePortal {
                id: "portal:003".into(),
            }],
            &anchor(),
        )
        .unwrap()
        .replanned[0]
        .clone();
    complete(&mut w, &t);
    assert_eq!(
        w.observe(&t).unwrap().state,
        State::Failed {
            code: "NAV_ROUTE_UNAVAILABLE".into()
        }
    );
    assert!(
        w.update_regions(
            3,
            &[RegionChange::MovePortal {
                id: "portal:003".into(),
                position: [41., 0.1, 0.]
            }],
            &anchor()
        )
        .is_err()
    );
}
#[test]
fn graph_restore_rejects_old_version_foreign_topology_and_oversized_changes() {
    let mut w = world(3);
    w.request("agent:a", [2., 0.1, 0.], [30., 0.1, 0.], Filter::default())
        .unwrap();
    w.advance(1).unwrap();
    let original = w.save().unwrap();
    let restore = |bytes: &[u8]| {
        World::restore_region_graph(
            "nav:graph",
            source(3),
            Config::default(),
            vec!["agent:a".into()],
            bytes,
        )
    };
    for edit in [0, 1, 2, 3] {
        let bad = checkpoint::forge(&original, |v| match edit {
            0 => v["payload"]["graph"]["revision"] = serde_json::json!(0),
            1 => {
                v["payload"]["graph"]["topology"]["disabled"] =
                    serde_json::json!(["region:foreign"])
            }
            2 => {
                v["payload"]["graph"]["topology"]["portals"]["portal:000"]["position"] =
                    serde_json::json!([999., 0.1, 0.])
            }
            _ => v["version"] = serde_json::json!("native-navigation-regions-save/1"),
        });
        assert!(restore(&bad).is_err());
    }
    let c = RegionChange::Availability {
        id: "region:000".into(),
        available: false,
    };
    assert!(
        w.update_regions(1, &vec![c.clone(); 65], &anchor())
            .is_err()
    );
    assert!(w.update_regions(1, &[c.clone(), c], &anchor()).is_err());
    assert_eq!(w.save().unwrap(), original);
    assert!(
        World::restore_regions(
            "nav:graph",
            source(3),
            Config::default(),
            vec!["agent:a".into()],
            &original
        )
        .is_err()
    );
}
