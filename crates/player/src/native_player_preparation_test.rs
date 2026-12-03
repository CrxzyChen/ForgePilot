use super::*;
use crate::ExecutionOwner;
use ai_game_application::persistence::jobs::{Options, Origin};
fn origin(player: &ExecutionOwner, id: &str) -> Origin {
    Origin {
        session: player.session_identity().into(),
        revision: player.committed_revision().into(),
        tick: player.tick(),
        id: id.into(),
        slot: "slot".into(),
        sdk: false,
    }
}
#[test]
fn same_source_background_loads_reuse_admission_and_release_the_last_holder() {
    let (program, scene) = crate::application_execution_tests::tests::fixture();
    let storage = crate::persistence::testing::Storage::new();
    let mut player = ExecutionOwner::open(&program, &scene).unwrap();
    player
        .save_persistent(&storage.0, "fixture:retained", "slot", "save")
        .unwrap();
    let retained = player.admitted_for_test().clone();
    let weak = Arc::downgrade(&retained.0);
    admission_work::reset();
    for id in ["load:0", "load:1"] {
        player.step(&[]).unwrap();
        let old_session = player.session_identity().to_owned();
        let completed = player
            .capture_replacement(
                origin(&player, id),
                Some(&storage.0),
                "fixture:retained",
                None,
            )
            .run::<crate::persistence::Context>(&Options::default());
        assert_eq!(admission_work::calls(), 0);
        let outcome = player.accept_replacement(completed, false).unwrap();
        assert!(outcome.replaced);
        assert_eq!(player.tick(), 0);
        assert_ne!(player.session_identity(), old_session);
        assert!(Arc::ptr_eq(&retained.0, &player.admitted_for_test().0));
        assert_eq!(player.admitted_for_test().revision(), retained.revision());
    }
    drop(player);
    assert!(weak.upgrade().is_some());
    drop(retained);
    assert!(weak.upgrade().is_none());
}
#[test]
fn external_source_and_policy_edits_are_not_certified_by_the_retained_token() {
    let (program, scene) = crate::application_execution_tests::tests::fixture();
    let storage = crate::persistence::testing::Storage::new();
    let mut player = ExecutionOwner::open(&program, &scene).unwrap();
    player
        .save_persistent(&storage.0, "fixture:retained", "slot", "save")
        .unwrap();
    let before = player.visual.snapshot(player.source());
    let identity = player.session_identity().to_owned();
    for change in ["seed", "permissions", "scene"] {
        let (mut raw, mut selected) = player.active_source();
        match change {
            "seed" => Arc::make_mut(&mut raw)["program"]["seed"] = json!(13),
            "permissions" => {
                Arc::make_mut(&mut raw)["program"]["systems"][0]["writable"] = json!([])
            }
            _ => Arc::make_mut(&mut selected)["objects"][0]["order"] = json!(123),
        }
        admission_work::reset();
        assert_eq!(
            player
                .load_persistent(
                    &storage.0,
                    "fixture:retained",
                    "slot",
                    change,
                    &raw,
                    &selected
                )
                .unwrap_err(),
            "NATIVE_SAVE_REVISION_CONFLICT"
        );
        assert_eq!(admission_work::calls(), 1);
        assert_eq!(player.session_identity(), identity);
        assert_eq!(player.visual.snapshot(player.source()), before);
        assert_eq!(player.admitted_for_test().value(), &program);
        assert_eq!(player.admitted_for_test().scene(), &scene);
    }
    admission_work::reset();
    player
        .load_persistent(
            &storage.0,
            "fixture:retained",
            "slot",
            "valid",
            &program,
            &scene,
        )
        .unwrap();
    assert_eq!(admission_work::calls(), 1);
    assert_ne!(player.session_identity(), identity);
}
#[test]
fn scene_selection_rebinds_once_and_late_jobs_release_old_source_without_installing() {
    let (program, scene) = crate::application_scene_tests::tests::fixture();
    let storage = crate::persistence::testing::Storage::new();
    let mut player = ExecutionOwner::open(&program, &scene).unwrap();
    player
        .save_persistent(&storage.0, "fixture:retained", "slot", "save")
        .unwrap();
    let catalog = player.admitted_for_test().catalog().unwrap().clone();
    let weak = Arc::downgrade(&player.admitted_for_test().0);
    let job = player.capture_replacement(
        origin(&player, "old-load"),
        Some(&storage.0),
        "fixture:retained",
        None,
    );
    admission_work::reset();
    player.replace_scene("fixture:second", "travel").unwrap();
    assert_eq!(admission_work::calls(), 1);
    assert!(weak.upgrade().is_some());
    assert!(Arc::ptr_eq(
        &catalog,
        player.admitted_for_test().catalog().unwrap()
    ));
    let before = player.visual.snapshot(player.source());
    let session = player.session_identity().to_owned();
    let completed = job.run::<crate::persistence::Context>(&Options::default());
    assert_eq!(admission_work::calls(), 1);
    assert!(
        matches!(player.accept_replacement(completed,false),Err(e) if e=="NATIVE_REPLACEMENT_ORIGIN_CONFLICT")
    );
    assert_eq!(player.session_identity(), session);
    assert_eq!(player.visual.snapshot(player.source()), before);
    assert!(weak.upgrade().is_none());
}
#[test]
fn cross_scene_load_admits_target_once_then_reuses_its_bound_catalog_revision() {
    let (program, scene) = crate::application_scene_tests::tests::fixture();
    let storage = crate::persistence::testing::Storage::new();
    let mut player = ExecutionOwner::open(&program, &scene).unwrap();
    player
        .save_persistent(&storage.0, "fixture:retained", "slot", "save")
        .unwrap();
    let revision = player.admitted_for_test().revision().to_owned();
    let catalog = player.admitted_for_test().catalog().unwrap().clone();
    player.replace_scene("fixture:second", "travel").unwrap();
    for (id, expected_admissions) in [("load:cross", 1), ("load:same", 0)] {
        admission_work::reset();
        let completed = player
            .capture_replacement(
                origin(&player, id),
                Some(&storage.0),
                "fixture:retained",
                None,
            )
            .run::<crate::persistence::Context>(&Options::default());
        assert_eq!(admission_work::calls(), expected_admissions);
        assert!(
            player
                .accept_replacement(completed, false)
                .unwrap()
                .replaced
        );
        assert_eq!(player.admitted_for_test().revision(), revision);
        assert_eq!(player.admitted_for_test().scene_id(), &scene["id"]);
        assert!(player.source_scene_key_for_test().is_none());
        assert!(Arc::ptr_eq(
            &catalog,
            player.admitted_for_test().catalog().unwrap()
        ));
    }
}
