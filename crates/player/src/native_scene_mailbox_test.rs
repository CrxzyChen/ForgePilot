use super::*;

#[test]
fn scene_mailbox_player_reports_unsupported_without_storage_or_world_replacement() {
    let (mut program, scene) = crate::application_execution_tests::tests::fixture();
    program["program"]["persistence"] = json!("native-persistence-mailbox/2");
    program["program"]["modules"][0]["code"] = json!(
        r#"exports.movement={onFixedUpdate(ctx){
        if(ctx.tick===0)ctx.setState({id:ctx.requestScene('fixture:second')});
        else {const result=ctx.takePersistenceResult(ctx.getState().id);
          if(result?.outcome.code!=='NATIVE_SCENE_DISPATCH_UNSUPPORTED')throw Error('missing failure');}
    }};"#
    );
    let mut player = ExecutionOwner::open(&program, &scene).unwrap();
    player.step(&[]).unwrap();
    let session = player.session_identity().to_owned();
    let before = player.visual.snapshot(player.source());
    let receipt = player
        .dispatch_persistence(None, "fixture:game", &session, "save:0", &program, &scene)
        .unwrap();
    assert_eq!(receipt["status"], "failed");
    assert_eq!(receipt["code"], "NATIVE_SCENE_DISPATCH_UNSUPPORTED");
    assert_eq!(receipt["scene"], "fixture:second");
    assert!(receipt.get("slot").is_none());
    assert_eq!(player.visual.snapshot(player.source()), before);
    assert_eq!(player.session_identity(), session);
    assert_eq!(
        player
            .dispatch_persistence(None, "fixture:game", &session, "save:0", &program, &scene)
            .unwrap(),
        receipt
    );
    player.step(&[]).unwrap();
    assert!(player.pending_persistence_requests().is_empty());
}
