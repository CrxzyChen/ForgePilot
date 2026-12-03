use ai_game_application::output::*;
use ai_game_presentation::frame::*;
use ai_game_presentation::budget;
use serde_json::json;
#[test]
fn failed_snapshot_materialization_cannot_be_admitted_as_a_small_refresh() {
    let (program, scene) = crate::application_execution_tests::tests::fixture();
    let mut player = crate::ExecutionOwner::open(&program, &scene).unwrap();
    player
        .source
        .metadata
        .insert("oversize".into(), json!({"order":0}));
    player.visual.scene.parts.insert(
        "oversize".into(),
        crate::projection_packet::Part::new((
            vec![],
            vec![json!({"id":"oversize","payload":"x".repeat(budget::OUTPUT_BYTES)})],
        )),
    );
    let mut snapshot = player.visual.snapshot(player.source());
    assert_eq!(snapshot["status"], "failed");
    assert_eq!(snapshot["code"], "NATIVE_DELIVERY_MESSAGE_BYTES");
    assert!(budget::value_bytes(&snapshot, budget::OUTPUT_BYTES).unwrap() < 1024);
    let mut publisher = Publisher::new(
        player.session_identity(),
        player.committed_revision(),
        player.tick(),
    )
    .unwrap();
    let identity = publisher.identity().clone();
    stamp(&mut snapshot, &identity);
    let r = ProjectionRefresh {
        request: 1,
        identity: identity.clone(),
        snapshot,
        controller: None,
        pending_scene: None,
    };
    assert_eq!(
        budget::refresh_bytes(&r, budget::OUTPUT_BYTES).unwrap_err(),
        "NATIVE_DELIVERY_MESSAGE_BYTES"
    );
    let rejection = budget::rejection(
        &publisher
            .admit_refresh(&r, budget::OUTPUT_BYTES)
            .unwrap_err(),
    )
    .unwrap();
    assert_eq!(rejection["identity"], json!(identity));
    assert_eq!(rejection["operation"], "refresh");
    assert_eq!(rejection["code"], "NATIVE_DELIVERY_MESSAGE_BYTES");
    assert_eq!(
        publisher.ensure_open().unwrap_err(),
        "NATIVE_DELIVERY_REOPEN_REQUIRED"
    );
}
