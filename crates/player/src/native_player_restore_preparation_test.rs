use super::*;
use crate::ExecutionOwner;
use ai_game_application::persistence::{
    candidate::PreparedReplacement,
    jobs::{Options, Origin},
};
fn fixture() -> (Value, Value) {
    let program: Value = serde_json::from_str(include_str!(
        "../../../fixtures/engine/runtime/physics-source.json"
    ))
    .unwrap();
    let objects:Vec<_>=program["objects"].as_array().unwrap().iter().map(|id|{
        let state=&program["object_states"][id.as_str().unwrap()];
        let components:Vec<_>=program["components"].as_array().unwrap().iter().filter(|row|row[0]["object"]==*id)
            .map(|row|json!({"id":row[0]["component"],"type":row[1]["component_type"],"enabled":true,"data":row[1]["value"]})).collect();
        json!({"id":id,"name":state["name"],"parentId":state["parent"],"enabled":state["enabled"],"visible":state["visible"],"order":state["order"],"components":components})
    }).collect();
    (
        json!({"version":"native-player/3","program":program,"resources":[]}),
        json!({"schemaVersion":"2.0.0-alpha.1","id":"fixture:scene","name":"Restore host source","space":"2d","objects":objects}),
    )
}
fn checkpoint(player: &ExecutionOwner) -> RestorePoint {
    let ai_game_runtime::persistence::SaveCapture::Physics(saved) =
        player.capture_save(None).unwrap().checkpoint
    else {
        panic!("physical fixture")
    };
    let bytes = saved.encode_untrusted().unwrap();
    RestorePoint::Physics(
        ai_game_runtime::native_execution::UntrustedNativePhysicsCheckpoint::read(&bytes[..])
            .unwrap(),
    )
}
#[test]
fn same_source_physical_restore_skips_typed_and_metadata_admission_with_owned_outputs() {
    let (program, scene) = fixture();
    let storage = crate::persistence::testing::Storage::new();
    let mut player = ExecutionOwner::open(&program, &scene).unwrap();
    player.step(&[]).unwrap();
    player
        .save_persistent(&storage.0, "fixture:host-definition", "slot", "save")
        .unwrap();
    let view = player.visual.snapshot(player.source())["payload"].clone();
    let source = player.admitted_for_test().clone();
    let weak = Arc::downgrade(&source.0);
    let retained = source.0.restored.get().unwrap().as_ref().unwrap();
    assert!(retained.charge > 0 && retained.charge <= LIMIT);
    for id in ["restore:one", "restore:two"] {
        player.step(&[]).unwrap();
        let old = player.session_identity().to_owned();
        let origin = Origin {
            session: old.clone(),
            revision: player.committed_revision().into(),
            tick: player.tick(),
            id: id.into(),
            slot: "slot".into(),
            sdk: false,
        };
        let job =
            player.capture_replacement(origin, Some(&storage.0), "fixture:host-definition", None);
        let (completed, counters) = std::thread::spawn(move || {
            admission_work::reset_preparation();
            let c = job.run::<crate::persistence::Context>(&Options::default());
            (c, admission_work::preparation())
        })
        .join()
        .unwrap();
        assert_eq!(counters, (0, 0));
        let PreparedReplacement::Candidate { prepared, .. } = completed.result.as_ref().unwrap()
        else {
            panic!("candidate")
        };
        assert!(prepared.program.is_none());
        assert!(prepared.controller.is_none());
        assert!(prepared.admitted.same_owner(&source));
        let outcome = player.accept_replacement(completed, false).unwrap();
        assert!(outcome.replaced);
        assert_ne!(player.session_identity(), old);
        assert_eq!(player.tick(), 1);
        assert_eq!(player.visual.snapshot(player.source())["payload"], view);
    }
    let mut prepared = prepare_restore(source.clone(), true).unwrap();
    prepared.metadata.values_mut().next().unwrap()["order"] = json!(999);
    let next = prepare_restore(source.clone(), true).unwrap();
    assert_ne!(prepared.metadata, next.metadata);
    assert_eq!(next.metadata, retained.metadata);
    drop(prepared);
    drop(next);
    drop(player);
    assert!(weak.upgrade().is_some());
    drop(source);
    assert!(weak.upgrade().is_none());
}
#[test]
fn retained_preparation_requires_exact_active_source_and_external_edits_still_validate() {
    let (program, scene) = fixture();
    let live = ExecutionOwner::open(&program, &scene).unwrap();
    let foreign = ExecutionOwner::open(&program, &scene).unwrap();
    let before = live.visual.snapshot(live.source());
    let identity = live.session_identity().to_owned();
    for source in [None, Some(&foreign)] {
        let prepared = prepare_restore(live.admitted_for_test().clone(), true).unwrap();
        assert!(prepared.program.is_none());
        assert_eq!(
            ExecutionOwner::open_prepared_from_session(prepared, Some(checkpoint(&live)), source)
                .err()
                .unwrap(),
            "NATIVE_PLAYER_RESTORE_SOURCE_REQUIRED"
        );
        assert_eq!(live.session_identity(), identity);
        assert_eq!(live.visual.snapshot(live.source()), before);
    }
    let mut changed = scene.clone();
    changed["objects"][0]["components"][0]["data"]["scale"]["x"] = json!(2);
    admission_work::reset_preparation();
    assert_eq!(
        prepare_open(&program, &changed).err().unwrap(),
        "NATIVE_PLAYER_SCENE_PROGRAM_CONFLICT"
    );
    assert_eq!(admission_work::preparation(), (1, 1));
    let external = prepare_open(&program, &scene).unwrap();
    assert!(external.program.is_some());
    assert!(!external.admitted.same_owner(&live.admitted_for_test()));
    let candidate =
        ExecutionOwner::open_prepared_from_session(external, Some(checkpoint(&live)), Some(&live))
            .unwrap();
    assert!(
        !candidate
            .admitted_for_test()
            .same_owner(&live.admitted_for_test())
    );
    assert_eq!(candidate.visual.snapshot(candidate.source())["payload"], before["payload"]);
    assert_eq!(live.session_identity(), identity);
}
#[test]
fn retention_capacity_boundary_does_not_reject_otherwise_valid_cold_source() {
    let mut bytes = LIMIT - 1;
    add(&mut bytes, 1).unwrap();
    assert_eq!(bytes, LIMIT);
    assert_eq!(
        add(&mut bytes, 1).unwrap_err(),
        "NATIVE_RESTORE_SOURCE_BYTES"
    );
    let (program, mut scene) = fixture();
    scene["objects"][0]["editorMetadata"] = json!("x".repeat(LIMIT));
    let prepared = prepare_open(&program, &scene).unwrap();
    assert!(prepared.admitted.0.restored.get().unwrap().is_none());
    assert!(prepared.program.is_some());
    let source = prepared.admitted.clone();
    let mut live = ExecutionOwner::open_prepared(prepared, None).unwrap();
    live.step(&[]).unwrap();
    admission_work::reset_preparation();
    let again = prepare_restore(source.clone(), true).unwrap();
    assert_eq!(admission_work::preparation(), (1, 1));
    assert!(again.program.is_some());
    let mut restored =
        ExecutionOwner::open_prepared_from_session(again, Some(checkpoint(&live)), Some(&live))
            .unwrap();
    restored.step(&[]).unwrap();
    live.step(&[]).unwrap();
    assert_eq!(restored.visual.snapshot(restored.source())["payload"], live.visual.snapshot(live.source())["payload"]);
    let weak = Arc::downgrade(&source.0);
    drop(live);
    drop(restored);
    drop(source);
    assert!(weak.upgrade().is_none());
}
