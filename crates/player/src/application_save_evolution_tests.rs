use crate::ExecutionOwner;
use ai_game_application::persistence::{
    evolution::identity_report,
    jobs::{Options, Origin},
};
use serde_json::{Value, json};
const GAME: &str = "fixture:evolution";
#[test]
fn save_evolution_portable_progress_cannot_replace_checkpoint_integrity_or_identity() {
    for fault in [
        "values",
        "schema",
        "runtime-identity",
        "wrapper",
        "missing-selection",
    ] {
        let storage = crate::persistence::testing::Storage::new();
        let (p, s, _) = save_old(&storage);
        let next = upgrade(&p, &s);
        let request = json!({"requestId":"read","operation":"read","slot":"old","tick":0});
        let mut loaded = ai_game_storage::container::execute::<crate::persistence::Context>(
            Some(&storage.0),
            GAME,
            &[request],
        )
        .unwrap()
        .remove(0);
        let data = &mut loaded["data"];
        match fault {
            "values" => {
                data["compatibility"]["progress"]["values"]["inventory"][0]["count"] = 999.into()
            }
            "schema" => {
                data["compatibility"]["progress"]["definition"]["schema"] = "schema:forged".into()
            }
            "runtime-identity" => data["runtimeSave"]["sourceRevision"] = "f".repeat(64).into(),
            "missing-selection" => {
                let fields = data["runtimeSave"].as_object_mut().unwrap();
                assert_eq!(fields.remove("sceneKey"), Some(Value::Null));
                fields.insert("unknownSelection".into(), Value::Null);
            }
            _ => data["extra"] = true.into(),
        };
        let request = json!({"requestId":"write","operation":"write","slot":"tampered","tick":0,"dataVersion":7,"data":data});
        let written = ai_game_storage::container::execute::<crate::persistence::Context>(
            Some(&storage.0),
            GAME,
            &[request],
        )
        .unwrap()
        .remove(0);
        if fault == "wrapper" {
            assert_eq!(written["status"], "failed");
            continue;
        }
        assert_eq!(written["status"], "saved");
        let mut player = ExecutionOwner::open(&next, &s).unwrap();
        let id = player.session_identity().to_owned();
        let error = player
            .load_persistent(&storage.0, GAME, "tampered", "load", &next, &s)
            .unwrap_err();
        assert_eq!(
            error,
            if fault == "schema" {
                "NATIVE_SAVE_EVOLUTION_SCHEMA"
            } else {
                "NATIVE_SAVE_PROGRESS_CONFLICT"
            }
        );
        assert_eq!(player.session_identity(), id);
    }
}
fn selection(release: &str) -> Value {
    json!({"version":"native-save-evolution/1","release":release,"mode":"progress-resume/1","accepts":[]})
}
fn configure(p: &mut Value, policy: &Value, flow: &Value, code: &str) {
    p["save_evolution"] = policy.clone();
    p["program"]["game_flow"] = flow.clone();
    p["program"]["modules"][0]["code"] = code.into();
    if let Some(catalog) = p.get_mut("scene_catalog").and_then(Value::as_object_mut) {
        for entry in catalog.values_mut() {
            configure(&mut entry["native"], policy, flow, code);
        }
    }
}
fn fixture() -> (Value, Value) {
    let (mut p, scene) = crate::application_scene_tests::tests::fixture();
    let flow = json!({"version":"native-game-flow/2","schema":"fixture:progress/1","system":"fixture:movement","fields":{
        "inventory":{"shape":{"kind":"array","max_items":128,"items":{"kind":"record","fields":{"id":{"kind":"string","max_bytes":64},"count":{"kind":"number"}}}},"default":[],"carry_on_restart":true},
        "quests":{"shape":{"kind":"array","max_items":64,"items":{"kind":"string","max_bytes":64}},"default":[],"carry_on_restart":true}}});
    configure(
        &mut p,
        &selection("release:one"),
        &flow,
        r#"exports.movement={onFixedUpdate(ctx){if(ctx.readInput('input:move')===1){ctx.setGameState({inventory:[{id:'item:potion',count:7}],quests:['quest:escape']});ctx.writeField('fixture:actor','instance:transform','/position/x',123);}}};"#,
    );
    (p, scene)
}
fn progress(p: &ExecutionOwner) -> Value {
    json!(
        p.session
            .diagnostic_checkpoint()
            .state
            .persistence
            .unwrap()
            .game_flow
            .unwrap()
            .values
    )
}
fn upgrade(old: &Value, scene: &Value) -> Value {
    let mut p = old.clone();
    let mut policy = selection("release:two");
    policy["accepts"] = json!([{"from":identity_report(old,scene).unwrap()["identities"][0],"target_scene":"fixture:second","value":{
      "op":"record","fields":{"bag":{"op":"array","from":["inventory"],"item":{"op":"record","fields":{"id":{"op":"item","path":["id"]},"quantity":{"op":"item","path":["count"]},"equipped":{"op":"literal","value":false}}}},"quests":{"op":"old","path":["quests"]},"chapter":{"op":"literal","value":2}}}}]);
    let mut flow = old["program"]["game_flow"].clone();
    flow["schema"] = "fixture:progress/2".into();
    let mut bag = flow["fields"]
        .as_object_mut()
        .unwrap()
        .remove("inventory")
        .unwrap();
    bag["shape"]["items"]["fields"]
        .as_object_mut()
        .unwrap()
        .remove("count");
    bag["shape"]["items"]["fields"]["quantity"] = json!({"kind":"number"});
    bag["shape"]["items"]["fields"]["equipped"] = json!({"kind":"boolean"});
    flow["fields"]["bag"] = bag;
    flow["fields"]["chapter"] =
        json!({"shape":{"kind":"number"},"default":0,"carry_on_restart":true});
    configure(
        &mut p,
        &policy,
        &flow,
        "exports.movement={onFixedUpdate(ctx){}};",
    );
    p
}
fn save_old(storage: &crate::persistence::testing::Storage) -> (Value, Value, Vec<u8>) {
    let (p, s) = fixture();
    let mut player = ExecutionOwner::open(&p, &s).unwrap();
    player
        .step(&[json!({"action":"input:move","value":1})])
        .unwrap();
    assert_eq!(
        player
            .save_persistent(&storage.0, GAME, "old", "save")
            .unwrap()["status"],
        "saved"
    );
    let bytes = std::fs::read(storage.0.join("old.json")).unwrap();
    (p, s, bytes)
}
#[test]
fn save_evolution_known_upgrade_new_world_new_schema_original_slot_and_exact_resave() {
    let storage = crate::persistence::testing::Storage::new();
    let (p, s, bytes) = save_old(&storage);
    let next = upgrade(&p, &s);
    let mut player = ExecutionOwner::open(&next, &s).unwrap();
    let original = player.session_identity().to_owned();
    let receipt = player
        .load_persistent(&storage.0, GAME, "old", "load", &next, &s)
        .unwrap();
    assert_eq!(receipt["status"], "loaded");
    assert_eq!(receipt["saveEvolution"]["world"], "target-scene-defaults");
    assert_ne!(player.session_identity(), original);
    assert_eq!(player.tick(), 0);
    assert_eq!(player.source_scene_key.as_deref(), Some("fixture:second"));
    assert_eq!(
        progress(&player),
        json!({"bag":[{"id":"item:potion","quantity":7,"equipped":false}],"quests":["quest:escape"],"chapter":2})
    );
    let target = ExecutionOwner::open(
        &next["scene_catalog"]["fixture:second"]["native"],
        &next["scene_catalog"]["fixture:second"]["scene"],
    )
    .unwrap();
    assert_eq!(
        player.session.diagnostic_checkpoint().components,
        target.session.diagnostic_checkpoint().components
    );
    player.step(&[]).unwrap();
    let tick = player.tick();
    let expected = progress(&player);
    assert_eq!(
        player
            .save_persistent(&storage.0, GAME, "new", "save:new")
            .unwrap()["status"],
        "saved"
    );
    drop(player);
    let mut reopened = ExecutionOwner::open(&next, &s).unwrap();
    let receipt = reopened
        .load_persistent(&storage.0, GAME, "new", "load:new", &next, &s)
        .unwrap();
    assert!(receipt.get("saveEvolution").is_none());
    assert_eq!(reopened.tick(), tick);
    assert_eq!(progress(&reopened), expected);
    assert_eq!(std::fs::read(storage.0.join("old.json")).unwrap(), bytes);
}
#[test]
fn save_evolution_unknown_revision_resources_migration_failure_preserve_live_and_allow_retry() {
    for fault in [
        "unknown",
        "same-release-revision",
        "resource",
        "path",
        "schema",
        "budget",
    ] {
        let storage = crate::persistence::testing::Storage::new();
        let (p, s, bytes) = save_old(&storage);
        let good = upgrade(&p, &s);
        let mut next = good.clone();
        let mut policy = next["save_evolution"].clone();
        match fault {
            "unknown" => policy["accepts"] = json!([]),
            "same-release-revision" => {
                policy = selection("release:one");
            }
            "resource" => {
                next["scene_catalog"]["fixture:second"]["native"]["resources"] = json!([]);
            }
            "path" => {
                policy["accepts"][0]["value"]["fields"]["quests"]["path"] = json!(["missing"])
            }
            "schema" => policy["accepts"][0]["value"]["fields"]["chapter"]["value"] = json!(true),
            "budget" => {
                for i in 0..9 {
                    policy["accepts"][0]["value"]["fields"][format!("extra{i}")] =
                        json!({"op":"literal","value":"x".repeat(8192)});
                }
            }
            _ => unreachable!(),
        }
        next["save_evolution"] = policy.clone();
        for entry in next["scene_catalog"].as_object_mut().unwrap().values_mut() {
            entry["native"]["save_evolution"] = policy.clone();
        }
        let mut player = ExecutionOwner::open(&next, &s).unwrap();
        let id = player.session_identity().to_owned();
        let before = progress(&player);
        let error = player
            .load_persistent(&storage.0, GAME, "old", "load", &next, &s)
            .unwrap_err();
        let expected = match fault {
            "unknown" => "NATIVE_SAVE_VERSION_UNSUPPORTED",
            "same-release-revision" => "NATIVE_SAVE_REVISION_CONFLICT",
            "resource" => "NATIVE_SAVE_RESOURCE_CONFLICT",
            "path" => "NATIVE_SAVE_MIGRATION_PATH",
            "budget" => "NATIVE_SAVE_EVOLUTION_LIMIT",
            _ => "SDK_GAME_FLOW",
        };
        assert!(error.contains(expected), "{fault}: {error}");
        assert_eq!(player.session_identity(), id);
        assert_eq!(progress(&player), before);
        assert_eq!(player.tick(), 0);
        assert_eq!(std::fs::read(storage.0.join("old.json")).unwrap(), bytes);
        let mut retry = ExecutionOwner::open(&good, &s).unwrap();
        assert_eq!(
            retry
                .load_persistent(&storage.0, GAME, "old", "retry", &good, &s)
                .unwrap()["status"],
            "loaded"
        );
    }
}
#[test]
fn save_evolution_candidate_origin_cancellation_and_duplicate_are_still_enforced() {
    for fault in ["stale", "cancel", "duplicate"] {
        let storage = crate::persistence::testing::Storage::new();
        let (p, s, bytes) = save_old(&storage);
        let next = upgrade(&p, &s);
        let mut player = ExecutionOwner::open(&next, &s).unwrap();
        let origin = Origin {
            session: player.session_identity().into(),
            revision: player.committed_revision().into(),
            tick: player.tick(),
            id: "load".into(),
            slot: "old".into(),
            sdk: false,
        };
        let mut completion = player
            .capture_replacement(origin.clone(), Some(&storage.0), GAME, None)
            .run::<crate::persistence::Context>(&Options::default());
        assert!(completion.result.is_ok());
        let id = player.session_identity().to_owned();
        match fault {
            "stale" => {
                completion.origin.tick += 1;
                assert!(player.accept_replacement(completion, false).is_err());
            }
            "cancel" => {
                player.cancellation_handle().cancel();
                let result = player.accept_replacement(completion, false).unwrap();
                assert!(!result.replaced);
                assert_eq!(result.receipt["status"], "failed");
            }
            _ => {
                let duplicate = player
                    .capture_replacement(origin, Some(&storage.0), GAME, None)
                    .run::<crate::persistence::Context>(&Options::default());
                assert!(
                    player
                        .accept_replacement(completion, false)
                        .unwrap()
                        .replaced
                );
                assert!(player.accept_replacement(duplicate, false).is_err());
            }
        }
        if fault != "duplicate" {
            assert_eq!(id, player.session_identity());
        }
        assert_eq!(std::fs::read(storage.0.join("old.json")).unwrap(), bytes);
    }
}
