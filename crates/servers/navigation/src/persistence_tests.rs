use super::*;

fn restore(case: &str, bytes: &[u8]) -> Result<World> {
    World::restore(
        "navigation:room",
        &geometry(case),
        Config::default(),
        vec!["actor:a".into(), "actor:b".into()],
        bytes,
    )
}
#[test]
fn save_restores_request_states_and_pending_search_order() {
    for mode in 0..7 {
        let mut case = if mode == 3 { "barrier" } else { "hole" };
        let mut w = world(case);
        let a = request(&mut w);
        let b = w
            .request("actor:b", [1.5, 0., 4.], [10.5, 0., 4.], Filter::default())
            .unwrap();
        match mode {
            0 => {}
            1 => {
                w.advance(3).unwrap();
            }
            2 | 3 => {
                finish(&mut w, &a);
                finish(&mut w, &b);
            }
            4 => {
                let a = w
                    .request("actor:a", [-10., 0., 4.], [10.5, 0., 4.], Filter::default())
                    .unwrap();
                finish(&mut w, &a);
            }
            5 => {
                w.advance(3).unwrap();
                w.cancel(&a).unwrap();
            }
            6 => {
                w.advance(3).unwrap();
                case = "barrier";
                w.replace_geometry(&geometry(case), Config::default())
                    .unwrap();
            }
            _ => unreachable!(),
        }
        let bytes = w.save().unwrap();
        let before = w.work();
        let mut restored = restore(case, &bytes).unwrap();
        assert_eq!(restored.save().unwrap(), bytes);
        assert_eq!(w.work(), before);
        assert_eq!(restored.pending, w.pending);
        for _ in 0..40 {
            assert_eq!(restored.advance(1).unwrap(), w.advance(1).unwrap());
            assert_eq!(restored.save().unwrap(), w.save().unwrap());
        }
    }
}

#[test]
fn obstacle_navigation_and_physics_checkpoint_resume_identical_motion() {
    let mut w = world("open");
    let mut p = physics();
    begin(&mut w, &p, [10.5, 0.1, 4.]);
    let box_ = Obstacle {
        id: "obstacle:wall".into(),
        min: [5., 0., 2.],
        max: [7., 2., 7.],
    };
    let receipt = w
        .update_obstacles(
            w.revision(),
            &[ObstacleChange::Upsert { obstacle: box_ }],
            &[AgentAnchor {
                agent: "actor:a".into(),
                position: anchor(&p),
            }],
        )
        .unwrap();
    let token = &receipt.replanned[0];
    for _ in 0..140 {
        tick(&mut w, &mut p, token);
    }
    let mut restored = restore("open", &w.save().unwrap()).unwrap();
    let mut physical = three::World::restore(&p.checkpoint().unwrap()).unwrap();
    let mut arrived = false;
    for _ in 0..1200 {
        assert_eq!(
            tick(&mut w, &mut p, token),
            tick(&mut restored, &mut physical, token)
        );
        assert_eq!(
            p.read("actor:a").unwrap(),
            physical.read("actor:a").unwrap()
        );
        assert_eq!(w.save().unwrap(), restored.save().unwrap());
        if w.follow(token, anchor(&p), settings()).unwrap().state == FollowState::Arrived {
            arrived = true;
            break;
        }
    }
    assert!(arrived);
}

// Rehash using the actual typed payload to distinguish tamper admission from
// merely rejecting a checksum mismatch. No altered backend state is imported.
fn rehash(bytes: &[u8], edit: impl FnOnce(&mut serde_json::Value)) -> Vec<u8> {
    let mut value: serde_json::Value = serde_json::from_slice(bytes).unwrap();
    edit(&mut value);
    crate::persistence::rehash_for_test(value)
}
#[test]
fn corrupted_and_validly_rehashed_invalid_saves_reject_without_touching_live_world() {
    let mut w = world("hole");
    let token = request(&mut w);
    finish(&mut w, &token);
    let bytes = w.save().unwrap();
    let snapshot = w.observe(&token).unwrap();
    assert!(restore("hole", &bytes[..bytes.len() / 2]).is_err());
    assert_eq!(
        restore("hole", &vec![0; 524289]).unwrap_err().code,
        "NAV_SAVE_LIMIT"
    );
    assert_eq!(restore("open", &bytes).unwrap_err().code, "NAV_SAVE_SOURCE");
    assert!(
        World::restore(
            "navigation:wrong",
            &geometry("hole"),
            Config::default(),
            vec!["actor:a".into(), "actor:b".into()],
            &bytes
        )
        .is_err()
    );
    assert!(
        World::restore(
            "navigation:room",
            &geometry("hole"),
            Config::default(),
            vec!["actor:a".into()],
            &bytes
        )
        .is_err()
    );
    let mut corrupt: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
    corrupt["digest"] = "wrong".into();
    assert_eq!(
        restore("hole", &serde_json::to_vec(&corrupt).unwrap())
            .unwrap_err()
            .code,
        "NAV_SAVE_CORRUPT"
    );
    let edits: Vec<Box<dyn FnOnce(&mut serde_json::Value)>> = vec![
        Box::new(|v| v["schema"] = "native-navigation-save/99".into()),
        Box::new(|v| v["payload"]["agents"][0]["task"]["corner"] = 128.into()),
        Box::new(|v| v["payload"]["agents"][0]["task"]["token"]["agent"] = "actor:other".into()),
        Box::new(|v| v["payload"]["agents"][0]["task"]["iterations"] = 4097.into()),
        Box::new(|v| {
            v["payload"]["agents"][0]["task"]["state"]["Ready"]["points"][1][0] = 8.into()
        }),
        Box::new(|v| v["payload"]["pending"] = serde_json::json!(["actor:a"])),
        Box::new(|v| v["payload"]["agents"][0]["task"]["filter"]["include"] = 0.into()),
    ];
    for edit in edits {
        assert!(restore("hole", &rehash(&bytes, edit)).is_err());
        assert_eq!(w.observe(&token).unwrap(), snapshot);
    }
    let good = restore("hole", &bytes).unwrap();
    assert_eq!(good.observe(&token).unwrap(), snapshot);
}

#[test]
fn actual_backend_budget_failure_round_trips_without_turning_into_a_route() {
    let mut g = Geometry {
        vertices: vec![],
        triangles: vec![],
        areas: vec![],
    };
    for z in 0..=60 {
        for x in 0..=60 {
            g.vertices.push([x as f32, 0., z as f32]);
        }
    }
    for z in 0..60 {
        for x in 0..60 {
            if x % 3 == 1 && z % 3 == 1 {
                continue;
            }
            let a = z * 61 + x;
            g.triangles
                .extend([[a, a + 61, a + 1], [a + 1, a + 61, a + 62]]);
        }
    }
    let mut w = World::new(
        "navigation:budget".into(),
        &g,
        Config::default(),
        vec!["actor:a".into()],
    )
    .unwrap();
    let t = w
        .request("actor:a", [3., 0., 3.], [57., 0., 57.], Filter::default())
        .unwrap();
    let failed = finish(&mut w, &t);
    assert_eq!(
        failed.state,
        State::Failed {
            code: "NAV_NODE_BUDGET".into()
        }
    );
    let bytes = w.save().unwrap();
    let mut restored = World::restore(
        "navigation:budget",
        &g,
        Config::default(),
        vec!["actor:a".into()],
        &bytes,
    )
    .unwrap();
    assert_eq!(restored.observe(&t).unwrap(), failed);
    assert_eq!(restored.advance(MAX_ADVANCE).unwrap(), 0);
    assert_eq!(
        restored.follow(&t, [3., 0., 3.], settings()).unwrap().state,
        FollowState::Stopped
    );
}
