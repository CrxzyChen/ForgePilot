use crate::ExecutionOwner;
use ai_game_application::persistence::{
    candidate::Completion,
    jobs::{Options, Origin},
};
use serde_json::{Value, json};

fn fixture() -> (Value, Value) {
    let (mut p, scene) = crate::application_scene_tests::tests::fixture();
    let code = r#"exports.movement={onFixedUpdate(ctx){
      let s=ctx.getGameState();const n=ctx.readInput('input:move')||0;
      if(n===1){s.coins=[{id:"potion",quantity:7}];s.health=[{id:"quest",done:true,goals:[1,2,3]}];ctx.setGameState(s);ctx.requestGameFlow('fixture:second','continue')}
      if(n===2)ctx.requestGameFlow('fixture:second','restart');
      if(n===3)ctx.requestGameFlow('fixture:second','new_game');
      if(n===4)ctx.requestGameFlow('fixture:missing','continue');
      if(n===5)ctx.requestScene('fixture:second');
    }};"#;
    let definition = json!({"version":"native-game-flow/2","schema":"fixture:progress/2","system":"fixture:movement","fields":{
      "coins":{"shape":{"kind":"array","max_items":128,"items":{"kind":"record","fields":{"id":{"kind":"string","max_bytes":64},"quantity":{"kind":"number"}}}},"default":[],"carry_on_restart":true},"health":{"shape":{"kind":"array","max_items":64,"items":{"kind":"record","fields":{"id":{"kind":"string","max_bytes":64},"done":{"kind":"boolean"},"goals":{"kind":"array","max_items":8,"items":{"kind":"number"}}}}},"default":[],"carry_on_restart":false}}});
    p["program"]["game_flow"] = definition.clone();
    p["program"]["modules"][0]["code"] = json!(code);
    for id in ["fixture:entry", "fixture:second"] {
        let target = &mut p["scene_catalog"][id]["native"]["program"];
        target["game_flow"] = definition.clone();
        target["game_flow"]["fields"]["health"]["default"] = json!([]);
        target["modules"][0]["code"] = json!(code);
    }
    (p, scene)
}
fn progress(player: &ExecutionOwner) -> Value {
    json!(
        player
            .session
            .diagnostic_checkpoint()
            .state
            .persistence
            .unwrap()
            .game_flow
            .unwrap()
            .values
    )
}
fn request(player: &mut ExecutionOwner, n: u32) -> Completion {
    player
        .step(&[json!({"action":"input:move","value":n})])
        .unwrap();
    let pending = player
        .pending_persistence_requests()
        .into_iter()
        .find(|r| r.scene.is_some())
        .unwrap();
    let origin = Origin {
        session: player.session_identity().into(),
        revision: player.committed_revision().into(),
        tick: player.tick(),
        id: pending.id,
        slot: pending.slot,
        sdk: true,
    };
    player
        .capture_replacement(origin, None, "fixture:flow", pending.scene)
        .run::<crate::persistence::Context>(&Options::default())
}
#[test]
fn structured_progress_application_shared_candidate_continue_restart_new_and_exit_load() {
    let (program, scene) = fixture();
    let storage = crate::persistence::testing::Storage::new();
    let mut player = ExecutionOwner::open(&program, &scene).unwrap();
    for (n, expected) in [
        (
            1,
            json!({"coins":[{"id":"potion","quantity":7}],"health":[{"id":"quest","done":true,"goals":[1,2,3]}]}),
        ),
        (
            2,
            json!({"coins":[{"id":"potion","quantity":7}],"health":[]}),
        ),
        (3, json!({"coins":[],"health":[]})),
        (
            1,
            json!({"coins":[{"id":"potion","quantity":7}],"health":[{"id":"quest","done":true,"goals":[1,2,3]}]}),
        ),
        (5, json!({"coins":[],"health":[]})),
    ] {
        let completion = request(&mut player, n);
        let old = player.session_identity().to_owned();
        let outcome = player.accept_replacement(completion, false).unwrap();
        assert!(outcome.replaced);
        assert!(!outcome.recovered);
        assert_ne!(old, player.session_identity());
        assert_eq!(player.tick(), 0);
        assert_eq!(progress(&player), expected);
    }
    let completion = request(&mut player, 1);
    player.accept_replacement(completion, false).unwrap();
    player
        .save_persistent(&storage.0, "fixture:flow", "progress", "host:save")
        .unwrap();
    let expected = progress(&player);
    drop(player);
    let mut loaded = ExecutionOwner::open(&program, &scene).unwrap();
    assert_eq!(
        loaded
            .load_persistent(
                &storage.0,
                "fixture:flow",
                "progress",
                "host:load",
                &program,
                &scene
            )
            .unwrap()["status"],
        "loaded"
    );
    assert_eq!(progress(&loaded), expected);
    let mut changed = program.clone();
    changed["program"]["project_revision"] = json!("b".repeat(64));
    let mut different = ExecutionOwner::open(&changed, &scene).unwrap();
    assert!(
        different
            .load_persistent(
                &storage.0,
                "fixture:flow",
                "progress",
                "wrong",
                &changed,
                &scene
            )
            .is_err()
    );
}
#[test]
fn structured_progress_application_stale_duplicate_payload_cancel_and_prepare_failure() {
    for fault in [
        "session",
        "revision",
        "tick",
        "source",
        "payload",
        "duplicate",
        "cancel",
        "prepare",
    ] {
        let (program, scene) = fixture();
        let mut player = ExecutionOwner::open(&program, &scene).unwrap();
        let mut completion = request(&mut player, if fault == "prepare" { 4 } else { 1 });
        let old = player.session_identity().to_owned();
        let before = progress(&player);
        match fault {
            "session" => completion.origin.session = "session:old".into(),
            "revision" => completion.origin.revision = "old".into(),
            "tick" => completion.origin.tick += 1,
            "source" => completion.source.source_revision = "old".into(),
            "payload" => {
                if let Ok(
                    ai_game_application::persistence::candidate::PreparedReplacement::Candidate {
                        game_flow: Some(flow),
                        ..
                    },
                ) = &mut completion.result
                {
                    flow.values.get_mut("coins").unwrap()[0]["quantity"] = json!(999);
                } else {
                    panic!("candidate")
                }
            }
            "duplicate" => {
                let pending = player.pending_persistence_requests()[0].clone();
                let origin = completion.origin.clone();
                let duplicate = player
                    .capture_replacement(origin, None, "fixture:flow", pending.scene)
                    .run::<crate::persistence::Context>(&Options::default());
                assert!(
                    player
                        .accept_replacement(completion, false)
                        .unwrap()
                        .replaced
                );
                assert!(player.accept_replacement(duplicate, false).is_err());
                continue;
            }
            "cancel" => player.cancellation_handle().cancel(),
            _ => {}
        }
        let result = player.accept_replacement(completion, false);
        if ["cancel", "prepare"].contains(&fault) {
            let outcome = result.unwrap();
            assert!(!outcome.replaced);
            assert_eq!(outcome.receipt["status"], "failed");
        } else {
            assert!(result.is_err());
        }
        assert_eq!(player.session_identity(), old);
        assert_eq!(progress(&player), before);
        if fault == "prepare" {
            player
                .step(&[json!({"action":"input:move","value":0})])
                .unwrap();
            let retry = request(&mut player, 1);
            assert!(player.accept_replacement(retry, false).unwrap().replaced);
        }
    }
}
#[test]
fn structured_progress_application_schema_and_candidate_install_failure_do_not_replace() {
    for install_failure in [false, true] {
        let (mut program, scene) = fixture();
        let target = &mut program["scene_catalog"]["fixture:second"]["native"]["program"];
        if install_failure {
            target["modules"][0]["code"] = json!("invalid javascript {{{");
        } else {
            target["game_flow"]["schema"] = json!("fixture:incompatible");
        }
        let mut player = ExecutionOwner::open(&program, &scene).unwrap();
        let completion = request(&mut player, 1);
        let old = player.session_identity().to_owned();
        let before = progress(&player);
        let outcome = player.accept_replacement(completion, false).unwrap();
        assert!(!outcome.replaced);
        assert_eq!(outcome.receipt["status"], "failed");
        assert_eq!(player.session_identity(), old);
        assert_eq!(progress(&player), before);
    }
}
