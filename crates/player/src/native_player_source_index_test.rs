use super::*;
use crate::ExecutionOwner;

fn row(selection: Value, scene: &Value, path: &str, hash: char) -> Value {
    json!({"selection":selection,"sceneId":scene["id"],"path":path,"sourceSha256":hash.to_string().repeat(64)})
}
fn single() -> (Value, Value) {
    let (mut program, scene) = crate::application_execution_tests::tests::fixture();
    program["source_index"] = json!({"format":"native-scene-source-index/1","entries":[row(Value::Null,&scene,"scenes/main.game.json",'a')]});
    (program, scene)
}
fn catalog() -> (Value, Value) {
    let (mut program, scene) = crate::application_scene_tests::tests::fixture();
    program["scene_catalog"]["fixture:second"]["scene"]["id"] = scene["id"].clone();
    program["source_index"] = json!({"format":"native-scene-source-index/1","entries":[
        row(Value::Null,&scene,"scenes/main.game.json",'a'),
        row(json!("fixture:entry"),&scene,"scenes/main.game.json",'a'),
        row(json!("fixture:second"),&scene,"scenes/second.game.json",'b')]});
    (program, scene)
}

#[test]
fn source_index_default_off_selected_and_missing_before_ticks() {
    let (program, scene) = single();
    let player = ExecutionOwner::open(&program, &scene).unwrap();
    let address = player.source_address().unwrap();
    assert_eq!(address["selection"], Value::Null);
    assert_eq!(address["path"], "scenes/main.game.json");
    assert_eq!(address["sceneId"], scene["id"]);
    assert_eq!(address.as_object().unwrap().len(), 6);
    assert!(
        crate::diagnostics::execution::observe(&program, &scene, Some(&json!({"ticks":0})))
            .unwrap()
            .get("source_address")
            .is_none()
    );
    let observed = crate::diagnostics::execution::observe(
        &program,
        &scene,
        Some(&json!({"ticks":0,"observeSource":"native-scene-source-address/1"})),
    )
    .unwrap();
    assert_eq!(observed["source_address"], address);
    let (mut missing, _) = single();
    missing.as_object_mut().unwrap().remove("source_index");
    missing["program"]["modules"][0]["code"] =
        json!("exports.movement={onFixedUpdate(){throw Error('tick must not run')}};");
    assert_eq!(
        crate::diagnostics::execution::observe(
            &missing,
            &scene,
            Some(&json!({"ticks":1,"observeSource":"native-scene-source-address/1"}))
        )
        .err()
        .unwrap(),
        "NATIVE_SCENE_SOURCE_UNAVAILABLE"
    );
    assert_eq!(
        crate::diagnostics::execution::observe(
            &missing,
            &scene,
            Some(&json!({"ticks":1,"observeSource":"unknown"}))
        )
        .err()
        .unwrap(),
        "NATIVE_SCENE_SOURCE_SELECTION"
    );
    let old = ExecutionOwner::open(&missing, &scene).unwrap();
    assert_eq!(
        old.admitted_for_test().revision(),
        ai_game_application::source::scenes::base_revision(&missing, &scene).unwrap()
    );
}

#[test]
fn source_index_strict_shape_binding_and_no_alias_fallback() {
    let (program, scene) = catalog();
    let (_, index) = admit(&program, &scene).unwrap();
    let index = index.unwrap();
    assert_eq!(
        index
            .lookup(Some("fixture:missing"), scene["id"].as_str().unwrap())
            .err()
            .unwrap(),
        "NATIVE_SCENE_SOURCE_UNAVAILABLE"
    );
    assert_eq!(
        index
            .lookup(Some("fixture:second"), "fixture:wrong")
            .err()
            .unwrap(),
        "NATIVE_SCENE_SOURCE_STALE"
    );
    for mode in 0..17 {
        let mut bad = program.clone();
        match mode {
            0 => bad["source_index"] = Value::Null,
            1 => bad["source_index"]["format"] = json!("unknown"),
            2 => bad["source_index"]["extra"] = json!(true),
            3 => bad["source_index"]["entries"][0]["extra"] = json!(true),
            4 => {
                bad["source_index"]["entries"][0]
                    .as_object_mut()
                    .unwrap()
                    .remove("selection");
            }
            5 => bad["source_index"]["entries"][0]["selection"] = json!("fixture:entry"),
            6 => bad["source_index"]["entries"][0]["sceneId"] = json!("invalid"),
            7 => bad["source_index"]["entries"][0]["path"] = json!("../escape"),
            8 => bad["source_index"]["entries"][0]["path"] = json!("C:/escape"),
            9 => bad["source_index"]["entries"][0]["sourceSha256"] = json!("A".repeat(64)),
            10 => bad["source_index"]["entries"][0]["sourceSha256"] = json!("a".repeat(63)),
            11 => {
                bad["source_index"]["entries"]
                    .as_array_mut()
                    .unwrap()
                    .swap(1, 2);
            }
            12 => bad["source_index"]["entries"][2]["selection"] = json!("fixture:entry"),
            13 => {
                bad["source_index"]["entries"].as_array_mut().unwrap().pop();
            }
            14 => bad["source_index"]["entries"][2]["selection"] = json!("fixture:unknown"),
            15 => bad["source_index"]["entries"][2]["sceneId"] = json!("fixture:stale"),
            _ => {
                bad["scene_catalog"]["fixture:entry"]["native"]["source_index"] =
                    program["source_index"].clone()
            }
        }
        let error = ExecutionOwner::open(&bad, &scene).err().unwrap();
        assert_eq!(
            error,
            if mode == 15 {
                "NATIVE_SCENE_SOURCE_STALE"
            } else {
                INVALID
            },
            "mode {mode}"
        );
    }
    for path in [
        "",
        "/absolute",
        "a\\b",
        "a//b",
        "a/./b",
        "a/../b",
        "a\u{0}b",
        "a\u{7f}b",
    ] {
        let mut bad = program.clone();
        bad["source_index"]["entries"][0]["path"] = json!(path);
        assert_eq!(admit(&bad, &scene).err().unwrap(), INVALID);
    }
    let mut unicode = program;
    unicode["source_index"]["entries"][0]["path"] = json!("scenes/场景.json");
    admit(&unicode, &scene).unwrap();
}

#[test]
fn source_index_cardinality_and_exact_capacity_boundaries() {
    let (mut program, scene) = single();
    let native = program.clone();
    let mut child = native;
    child.as_object_mut().unwrap().remove("source_index");
    program["version"] = json!("native-player/4");
    let mut sources = serde_json::Map::new();
    let mut rows = vec![row(Value::Null, &scene, "scenes/main.game.json", 'a')];
    for n in 0..256 {
        let id = format!("fixture:s{n:03}");
        sources.insert(id.clone(), json!({"native":child,"scene":scene}));
        rows.push(row(json!(id), &scene, &format!("scenes/s{n:03}.json"), 'b'));
    }
    program["scene_catalog"] = Value::Object(sources);
    program["source_index"]["entries"] = json!(rows);
    let player = ExecutionOwner::open(&program, &scene).unwrap();
    assert_eq!(
        player.admitted_for_test().index().unwrap().entries.len(),
        257
    );
    program["source_index"]["entries"]
        .as_array_mut()
        .unwrap()
        .push(row(json!("fixture:z"), &scene, "scenes/z.json", 'c'));
    assert_eq!(admit(&program, &scene).err().unwrap(), BUDGET);
    // Isolated serializer boundary; this string is not a valid native program.
    native_budget(&json!("a".repeat(MAX_BYTES - 2))).unwrap();
    assert_eq!(
        native_budget(&json!("a".repeat(MAX_BYTES - 1)))
            .err()
            .unwrap(),
        BUDGET
    );
    let (mut bounded, scene) = single();
    let fixed = 256 + 128 + 6 * (scene["id"].as_str().unwrap().encode_utf16().count() + 64);
    let path_units = (MAX_BYTES - fixed) / 6;
    bounded["source_index"]["entries"][0]["path"] = json!("a".repeat(path_units));
    let admitted = admit(&bounded, &scene).unwrap();
    drop(admitted);
    bounded["source_index"]["entries"][0]["path"] = json!("a".repeat(path_units + 1));
    assert_eq!(admit(&bounded, &scene).err().unwrap(), BUDGET);
}

#[test]
fn source_index_scene_switch_and_failed_candidate_preserve_binding() {
    let (program, scene) = catalog();
    let mut player = ExecutionOwner::open(&program, &scene).unwrap();
    let shared = player.admitted_for_test().index().unwrap().clone();
    player
        .replace_scene("fixture:second", "host:switch")
        .unwrap();
    assert_eq!(
        player.source_address().unwrap()["selection"],
        "fixture:second"
    );
    assert_eq!(
        player.source_address().unwrap()["path"],
        "scenes/second.game.json"
    );
    assert!(Arc::ptr_eq(
        &shared,
        player.admitted_for_test().index().unwrap()
    ));
    let before = player.visual.snapshot(player.source());
    let address = player.source_address().unwrap();
    assert!(
        player
            .replace_scene("fixture:missing", "host:missing")
            .is_err()
    );
    assert_eq!(player.visual.snapshot(player.source()), before);
    assert_eq!(player.source_address().unwrap(), address);
    let mut invalid = program;
    invalid["scene_catalog"]["fixture:second"]["native"]["program"]["modules"][0]["code"] =
        json!("invalid ( javascript");
    let mut host = ExecutionOwner::open(&invalid, &scene).unwrap();
    let before = host.visual.snapshot(host.source());
    let address = host.source_address().unwrap();
    assert!(
        host.replace_scene("fixture:second", "host:invalid")
            .is_err()
    );
    assert_eq!(host.visual.snapshot(host.source()), before);
    assert_eq!(host.source_address().unwrap(), address);
}

#[test]
fn source_index_save_restore_null_alias_and_stale_revision() {
    let (program, scene) = catalog();
    let mut player = ExecutionOwner::open(&program, &scene).unwrap();
    let root = std::env::temp_dir().join(format!(
        "source-index-save-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    std::fs::create_dir(&root).unwrap();
    let shared = player.admitted_for_test().index().unwrap().clone();
    player
        .save_persistent(&root, "fixture:game", "entry", "host:save-entry")
        .unwrap();
    player
        .replace_scene("fixture:second", "host:switch")
        .unwrap();
    player
        .save_persistent(&root, "fixture:game", "alias", "host:save-alias")
        .unwrap();
    for (slot, selection) in [("entry", Value::Null), ("alias", json!("fixture:second"))] {
        let (native, source) = player.active_source();
        assert_eq!(
            player
                .load_persistent(&root, "fixture:game", slot, "host:load", &native, &source)
                .unwrap()["status"],
            "loaded"
        );
        assert_eq!(player.source_address().unwrap()["selection"], selection);
        assert!(Arc::ptr_eq(
            &shared,
            player.admitted_for_test().index().unwrap()
        ));
    }
    let mut changed = program.clone();
    changed["source_index"]["entries"][2]["sourceSha256"] = json!("c".repeat(64));
    let mut stale = ExecutionOwner::open(&changed, &scene).unwrap();
    let before = stale.visual.snapshot(stale.source());
    let address = stale.source_address().unwrap();
    assert_eq!(
        stale
            .load_persistent(
                &root,
                "fixture:game",
                "alias",
                "host:stale",
                &changed,
                &scene
            )
            .err()
            .unwrap(),
        "NATIVE_SAVE_REVISION_CONFLICT"
    );
    assert_eq!(stale.visual.snapshot(stale.source()), before);
    assert_eq!(stale.source_address().unwrap(), address);
    std::fs::remove_dir_all(root).unwrap();
}

#[test]
fn source_index_single_save_and_supplied_revision_conflict() {
    let (program, scene) = single();
    let mut player = ExecutionOwner::open(&program, &scene).unwrap();
    let root = std::env::temp_dir().join(format!(
        "source-index-single-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    std::fs::create_dir(&root).unwrap();
    player
        .step(&[json!({"action":"input:move","value":1})])
        .unwrap();
    player
        .save_persistent(&root, "fixture:game", "single", "host:save")
        .unwrap();
    let saved = player.visual.snapshot(player.source());
    let address = player.source_address().unwrap();
    let mut changed = program.clone();
    changed["source_index"]["entries"][0]["sourceSha256"] = json!("b".repeat(64));
    assert_eq!(
        player
            .load_persistent(
                &root,
                "fixture:game",
                "single",
                "host:bad",
                &changed,
                &scene
            )
            .err()
            .unwrap(),
        "NATIVE_SAVE_REVISION_CONFLICT"
    );
    assert_eq!(player.visual.snapshot(player.source()), saved);
    assert_eq!(player.source_address().unwrap(), address);
    player
        .step(&[json!({"action":"input:move","value":1})])
        .unwrap();
    let (native, source) = player.active_source();
    assert_eq!(
        player
            .load_persistent(
                &root,
                "fixture:game",
                "single",
                "host:load",
                &native,
                &source
            )
            .unwrap()["status"],
        "loaded"
    );
    assert_eq!(player.visual.snapshot(player.source())["payload"], saved["payload"]);
    assert_eq!(player.source_address().unwrap(), address);
    std::fs::remove_dir_all(root).unwrap();
}

#[test]
fn upload_source_snapshot_default_off_and_scene_candidate_binding() {
    let (program, scene) = catalog();
    let mut player = ExecutionOwner::open(&program, &scene).unwrap();
    let ordinary = player.visual.snapshot(player.source());
    assert!(ordinary.get("uploadProvenance").is_none());
    assert_eq!(
        player.source_address_bounded(1).unwrap_err(),
        "NATIVE_SCENE_SOURCE_BUDGET"
    );
    let selected = player.visual.upload_snapshot(player.source(), false, false, player.source_address_bounded(65536));
    assert_eq!(
        selected["uploadProvenance"]["source"],
        player.source_address().unwrap()
    );
    assert_eq!(selected["payload"], player.visual.display_snapshot(player.source())["payload"]);
    assert_eq!(player.visual.snapshot(player.source()), ordinary);
    player
        .replace_scene("fixture:second", "host:upload")
        .unwrap();
    let second = player.visual.upload_snapshot(player.source(), false, false, player.source_address_bounded(65536));
    assert_eq!(
        second["uploadProvenance"]["source"]["selection"],
        "fixture:second"
    );
    assert_eq!(
        second["uploadProvenance"]["source"]["path"],
        "scenes/second.game.json"
    );
    assert!(player.replace_scene("fixture:absent", "host:fail").is_err());
    assert_eq!(player.visual.upload_snapshot(player.source(), false, false, player.source_address_bounded(65536)), second);
}
