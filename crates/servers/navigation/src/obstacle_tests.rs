use super::*;

fn obstacle(z: [f32; 2]) -> Obstacle {
    Obstacle {
        id: "obstacle:wall".into(),
        min: [5., 0., z[0]],
        max: [7., 2., z[1]],
    }
}
fn upsert(box_: Obstacle) -> [ObstacleChange; 1] {
    [ObstacleChange::Upsert { obstacle: box_ }]
}
fn anchors(position: [f32; 3]) -> [AgentAnchor; 1] {
    [AgentAnchor {
        agent: "actor:a".into(),
        position,
    }]
}
fn update(w: &mut World, box_: Obstacle) -> Token {
    w.update_obstacles(w.revision(), &upsert(box_), &anchors([1.5, 0.1, 4.]))
        .unwrap()
        .replanned
        .remove(0)
}

#[test]
fn obstacle_change_replans_moving_physical_character_deterministically() {
    let mut runs = Vec::new();
    for _ in 0..3 {
        let mut w = world("open");
        let mut p = physics();
        p.apply(&[Command::Remove {
            id: "fixture:wall".into(),
        }])
        .unwrap();
        let old = begin(&mut w, &p, [10.5, 0.1, 4.]);
        for _ in 0..30 {
            tick(&mut w, &mut p, &old);
        }
        p.apply(&[Command::Insert(body(
            "fixture:wall",
            [6., 1., 4.5],
            Shape::Box {
                half_extents: [1., 1., 2.5],
            },
            Motion::Fixed,
        ))])
        .unwrap();
        let receipt = w
            .update_obstacles(
                w.revision(),
                &upsert(obstacle([2., 7.])),
                &anchors(anchor(&p)),
            )
            .unwrap();
        assert!(receipt.changed);
        assert_eq!(receipt.replanned.len(), 1);
        let token = &receipt.replanned[0];
        assert_eq!(token.version, old.version);
        assert_eq!(token.mesh_revision, old.mesh_revision + 1);
        assert_eq!(
            w.follow(&old, anchor(&p), settings()).unwrap_err().code,
            "NAV_STALE_REQUEST"
        );
        let mut trace = Vec::new();
        let mut arrived = false;
        for _ in 0..1200 {
            let result = tick(&mut w, &mut p, token);
            trace.push((anchor(&p), result.state.clone()));
            if result.state == FollowState::Arrived {
                arrived = true;
                break;
            }
        }
        assert!(arrived, "obstacle replan stalled at {:?}", anchor(&p));
        assert!(glam::Vec3::from_array(anchor(&p)).distance(glam::vec3(10.5, 0.1, 4.)) <= 0.15);
        assert_eq!(w.work().source_rasterizations, 1);
        assert_eq!(w.work().cooks, 2);
        assert_eq!(w.work().obstacle_updates, 1);
        let before = w.observe(token).unwrap();
        let counters = w.work();
        assert!(
            !w.update_obstacles(
                w.revision(),
                &upsert(obstacle([2., 7.])),
                &anchors(anchor(&p))
            )
            .unwrap()
            .changed
        );
        assert_eq!(w.observe(token).unwrap(), before);
        assert_eq!(w.work(), counters);
        runs.push((trace, w.work()));
    }
    assert_eq!(runs[0], runs[1]);
    assert_eq!(runs[1], runs[2]);
}

#[test]
fn barrier_removal_recovers_current_destination_without_reviving_cancelled_agent() {
    let mut w = world("open");
    let initial = request(&mut w);
    let b = w
        .request("actor:b", [1.5, 0., 4.], [10.5, 0., 4.], Filter::default())
        .unwrap();
    w.cancel(&b).unwrap();
    let obsolete = w
        .request("actor:a", [1.5, 0., 4.], [2., 0., 4.], Filter::default())
        .unwrap();
    let current = request(&mut w);
    assert!(w.observe(&initial).is_err() && w.observe(&obsolete).is_err());
    let blocked = update(&mut w, obstacle([0., 10.]));
    assert_eq!(blocked.version, current.version);
    assert_eq!(finish(&mut w, &blocked).state, State::Unreachable);
    assert_eq!(w.active_agents(), vec!["actor:a"]);
    assert!(matches!(
        w.agents["actor:b"].task.as_ref().unwrap().state,
        State::Cancelled
    ));
    let receipt = w
        .update_obstacles(
            w.revision(),
            &[ObstacleChange::Remove {
                id: "obstacle:wall".into(),
            }],
            &anchors([1.5, 0.1, 4.]),
        )
        .unwrap();
    assert_eq!(receipt.replanned.len(), 1);
    let State::Ready { points } = finish(&mut w, &receipt.replanned[0]).state else {
        panic!("route must recover");
    };
    assert_eq!(points.len(), 2);
    assert!((points.last().unwrap()[0] - 10.5).abs() < 0.01);
    assert_eq!(w.work().source_rasterizations, 1);
    assert_eq!(w.work().obstacle_updates, 2);
}

#[test]
fn invalid_obstacle_batches_and_failed_build_preserve_live_state() {
    let mut w = world("open");
    let token = request(&mut w);
    let before = finish(&mut w, &token);
    let counters = w.work();
    let good = obstacle([2., 7.]);
    assert_eq!(
        w.update_obstacles(99, &upsert(good.clone()), &[])
            .unwrap_err()
            .code,
        "NAV_STALE_MESH"
    );
    for positions in [
        vec![],
        anchors([f32::NAN; 3]).to_vec(),
        vec![AgentAnchor {
            agent: "actor:unknown".into(),
            position: [1.5, 0.1, 4.],
        }],
        vec![anchors([1.5, 0.1, 4.])[0].clone(); 2],
    ] {
        assert_eq!(
            w.update_obstacles(w.revision(), &upsert(good.clone()), &positions)
                .unwrap_err()
                .code,
            "NAV_OBSTACLE_ANCHORS"
        );
    }
    let positions = anchors([1.5, 0.1, 4.]);
    assert!(
        w.update_obstacles(
            w.revision(),
            &[ObstacleChange::Remove {
                id: "obstacle:missing".into()
            }],
            &positions
        )
        .is_err()
    );
    assert!(
        w.update_obstacles(
            w.revision(),
            &vec![upsert(good.clone())[0].clone(); 2],
            &positions
        )
        .is_err()
    );
    let too_many = vec![upsert(good.clone())[0].clone(); 17];
    assert_eq!(
        w.update_obstacles(w.revision(), &too_many, &positions)
            .unwrap_err()
            .code,
        "NAV_OBSTACLE_BUDGET"
    );
    for bad in [
        Obstacle {
            min: [8., 0., 2.],
            ..good.clone()
        },
        Obstacle {
            min: [-1., 0., 2.],
            ..good.clone()
        },
        Obstacle {
            max: [7., f32::INFINITY, 7.],
            ..good.clone()
        },
        Obstacle {
            id: "invalid".into(),
            ..good.clone()
        },
        Obstacle {
            min: [0., 0., 0.],
            max: [12., 2., 10.],
            ..good.clone()
        },
    ] {
        assert!(
            w.update_obstacles(w.revision(), &upsert(bad), &positions)
                .is_err()
        );
        assert_eq!(w.observe(&token).unwrap(), before);
        assert_eq!(w.work(), counters);
        assert!(w.obstacles().is_empty());
    }
    assert_eq!(w.observe(&token).unwrap(), before);
    assert_eq!(w.work(), counters);
}

#[test]
fn unsupported_dynamic_grid_rejects_and_source_change_preserves_obstacles() {
    let mut large = geometry("open");
    for p in &mut large.vertices {
        p[0] *= 3.;
        p[2] *= 3.;
    }
    let mut w = World::new("navigation:large".into(), &large, Config::default(), vec![]).unwrap();
    let before = w.work();
    assert_eq!(
        w.update_obstacles(1, &upsert(obstacle([2., 7.])), &[])
            .unwrap_err()
            .code,
        "NAV_OBSTACLE_GRID_BUDGET"
    );
    assert_eq!(w.work(), before);
    let mut w = world("open");
    request(&mut w);
    let t = update(&mut w, obstacle([2., 7.]));
    let old = finish(&mut w, &t);
    let before = w.work();
    let mut small = geometry("open");
    for p in &mut small.vertices {
        p[0] *= 0.5;
    }
    assert_eq!(
        w.replace_geometry(&small, Config::default())
            .unwrap_err()
            .code,
        "NAV_OBSTACLE_BOUNDS"
    );
    assert_eq!(w.observe(&t).unwrap(), old);
    assert_eq!(w.work(), before);
    let config = Config {
        climb: 0.15,
        ..Config::default()
    };
    w.replace_geometry(&geometry("open"), config).unwrap();
    assert_eq!(w.obstacles(), vec![obstacle([2., 7.])]);
    let next = request(&mut w);
    let State::Ready { points } = finish(&mut w, &next).state else {
        panic!("detour expected");
    };
    assert!(points.len() > 2);
}

#[test]
fn obstacle_vertical_overlap_respects_agent_height() {
    let mut w = world("open");
    request(&mut w);
    let mut box_ = obstacle([0., 10.]);
    box_.min[1] = 0.5;
    let blocked = update(&mut w, box_.clone());
    assert_eq!(finish(&mut w, &blocked).state, State::Unreachable);
    box_.min[1] = 3.;
    box_.max[1] = 4.;
    let next = update(&mut w, box_);
    let State::Ready { points } = finish(&mut w, &next).state else {
        panic!("high obstacle should not block");
    };
    assert_eq!(points.len(), 2);
}

#[test]
fn obstacle_catalog_capacity_and_multi_agent_receipt_are_bounded_and_ordered() {
    let mut w = world("open");
    let changes: Vec<_> = (0..16)
        .map(|i| {
            let mut box_ = obstacle([2., 7.]);
            box_.id = format!("obstacle:wall-{i}");
            ObstacleChange::Upsert { obstacle: box_ }
        })
        .collect();
    w.update_obstacles(1, &changes, &[]).unwrap();
    assert_eq!(w.obstacles().len(), 16);
    let before = w.work();
    assert_eq!(
        w.update_obstacles(w.revision(), &upsert(obstacle([2., 7.])), &[])
            .unwrap_err()
            .code,
        "NAV_OBSTACLE_BUDGET"
    );
    assert_eq!(w.obstacles().len(), 16);
    assert_eq!(w.work(), before);
    let a = request(&mut w);
    let b = w
        .request(
            "actor:b",
            [1.5, 0.1, 4.],
            [10.5, 0.1, 4.],
            Filter::default(),
        )
        .unwrap();
    assert_eq!(
        w.update_obstacles(w.revision(), &changes, &[])
            .unwrap_err()
            .code,
        "NAV_OBSTACLE_ANCHORS"
    );
    let positions = [
        AgentAnchor {
            agent: "actor:b".into(),
            position: [1.5, 0.1, 4.],
        },
        anchors([1.5, 0.1, 4.])[0].clone(),
    ];
    let receipt = w
        .update_obstacles(
            w.revision(),
            &[ObstacleChange::Remove {
                id: "obstacle:wall-0".into(),
            }],
            &positions,
        )
        .unwrap();
    assert_eq!(
        receipt
            .replanned
            .iter()
            .map(|t| t.agent.as_str())
            .collect::<Vec<_>>(),
        vec!["actor:a", "actor:b"]
    );
    assert!(w.observe(&a).is_err() && w.observe(&b).is_err());
    assert_eq!(w.pending.len(), 2);
    for token in &receipt.replanned {
        assert_eq!(w.observe(token).unwrap().state, State::Queued);
    }
    for token in &receipt.replanned {
        assert!(matches!(finish(&mut w, token).state, State::Ready { .. }));
    }
    assert_eq!(w.work().source_rasterizations, 1);
}
