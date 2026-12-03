use super::*;

fn authoritative_tick(w: &mut World, p: &mut three::World, token: &Token) -> Follow {
    w.advance(8).unwrap();
    let result = w
        .follow_step(token, anchor(p), settings(), p.tick())
        .unwrap();
    if result.translation != [0.; 3] {
        p.move_character_body("actor:a", result.translation, CharacterSettings::default())
            .unwrap();
    }
    p.step(p.tick()).unwrap();
    result
}

#[test]
fn unregistered_physical_obstacle_has_bounded_attributable_failure() {
    let mut w = world("open");
    let mut p = physics();
    let token = begin(&mut w, &p, [10.5, 0.1, 4.]);
    for _ in 0..600 {
        authoritative_tick(&mut w, &mut p, &token);
    }
    assert_eq!(
        w.observe(&token).unwrap().state,
        State::Failed {
            code: "NAV_FOLLOW_BLOCKED".into()
        }
    );
    let pose = anchor(&p);
    assert!(
        pose[0] > 4. && pose[0] < 4.76,
        "physical obstacle was bypassed: {pose:?}"
    );
    for _ in 0..32 {
        let result = authoritative_tick(&mut w, &mut p, &token);
        assert_eq!(result.state, FollowState::Stopped);
        assert_eq!(result.translation, [0.; 3]);
    }
    assert_eq!(anchor(&p), pose);
}

#[test]
fn blocked_progress_complete_restore_retargets_without_obsolete_failure() {
    let mut w = world("open");
    let mut p = physics();
    let token = begin(&mut w, &p, [10.5, 0.1, 4.]);
    for _ in 0..160 {
        authoritative_tick(&mut w, &mut p, &token);
    }
    let bytes = w.save().unwrap();
    let mut restored = World::restore(
        "navigation:room",
        &geometry("open"),
        Config::default(),
        vec!["actor:a".into(), "actor:b".into()],
        &bytes,
    )
    .unwrap();
    assert_eq!(restored.save().unwrap(), bytes);
    let mut physical = three::World::restore(&p.checkpoint().unwrap()).unwrap();
    for _ in 0..440 {
        assert_eq!(
            authoritative_tick(&mut w, &mut p, &token),
            authoritative_tick(&mut restored, &mut physical, &token)
        );
        assert_eq!(
            p.read("actor:a").unwrap(),
            physical.read("actor:a").unwrap()
        );
        assert_eq!(w.save().unwrap(), restored.save().unwrap());
    }
    assert_eq!(
        restored.observe(&token).unwrap().state,
        State::Failed {
            code: "NAV_FOLLOW_BLOCKED".into()
        }
    );
    let terminal = restored.save().unwrap();
    let mut reopened = World::restore(
        "navigation:room",
        &geometry("open"),
        Config::default(),
        vec!["actor:a".into(), "actor:b".into()],
        &terminal,
    )
    .unwrap();
    assert_eq!(reopened.save().unwrap(), terminal);
    let next = begin(&mut reopened, &physical, [1.5, 0.1, 4.]);
    assert_eq!(next.version, 2);
    for _ in 0..200 {
        authoritative_tick(&mut reopened, &mut physical, &next);
    }
    assert_eq!(
        reopened
            .follow(&next, anchor(&physical), settings())
            .unwrap()
            .state,
        FollowState::Arrived
    );
    assert_eq!(
        reopened.observe(&token).unwrap_err().code,
        "NAV_STALE_REQUEST"
    );
}

#[test]
fn follow_progress_tick_and_saved_limits_are_strict_and_duplicate_step_is_idempotent() {
    let mut w = world("open");
    let p = physics();
    let token = begin(&mut w, &p, [10.5, 0.1, 4.]);
    finish(&mut w, &token);
    w.follow_step(&token, anchor(&p), settings(), 4).unwrap();
    let bytes = w.save().unwrap();
    let work = w.work();
    w.follow_step(&token, anchor(&p), settings(), 4).unwrap();
    assert_eq!(w.save().unwrap(), bytes);
    assert_eq!(w.work(), work);
    assert_eq!(
        w.follow_step(&token, anchor(&p), settings(), 3)
            .unwrap_err()
            .code,
        "NAV_FOLLOW_INVALID"
    );
    assert_eq!(w.save().unwrap(), bytes);
    for (field, value) in [
        ("idle_steps", serde_json::json!(180)),
        ("corner", serde_json::json!(128)),
        ("last_tick", serde_json::json!(9_007_199_254_740_992_u64)),
        ("best_distance_bits", serde_json::json!(f32::NAN.to_bits())),
        ("best_distance_bits", serde_json::json!((-1_f32).to_bits())),
    ] {
        let mut forged: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
        forged["payload"]["agents"][0]["task"]["follow_progress"][field] = value;
        let forged = crate::persistence::rehash_for_test(forged);
        assert!(
            World::restore(
                "navigation:room",
                &geometry("open"),
                Config::default(),
                vec!["actor:a".into(), "actor:b".into()],
                &forged
            )
            .is_err()
        );
    }
    let mut old: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
    old["schema"] = "native-navigation-save/1".into();
    assert_eq!(
        World::restore(
            "navigation:room",
            &geometry("open"),
            Config::default(),
            vec!["actor:a".into(), "actor:b".into()],
            &serde_json::to_vec(&old).unwrap()
        )
        .unwrap_err()
        .code,
        "NAV_SAVE_SCHEMA"
    );
}
