//! Persistence integration: original Runtime payload plus owned visual history.
//! No renderer, GPU, external asset or game fixture is required.
use crate::ExecutionOwner;
use crate::persistence::testing::Storage;
use crate::projection::detached_history::History;
use ai_game_storage::container::execute;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};

const GAME: &str = "fixture:detached-save";

fn defaults(descriptor: &Value) -> Value {
    Value::Object(
        descriptor["fields"]
            .as_array()
            .unwrap()
            .iter()
            .map(|field| {
                (
                    field["name"].as_str().unwrap().to_owned(),
                    field["default"].clone(),
                )
            })
            .collect(),
    )
}

pub(crate) fn fixture() -> (Value, Value) {
    let mut source: Value = serde_json::from_str(include_str!(
        "../../../../fixtures/engine/runtime/physics-source.json"
    ))
    .unwrap();
    source.as_object_mut().unwrap().remove("physics");
    source
        .as_object_mut()
        .unwrap()
        .remove("engine_write_policy");
    source["spatial"] = json!("bounds3d-snapshot/1");
    let camera: Value = serde_json::from_str(include_str!(
        "../../../../schemas/native-camera3d-component.json"
    ))
    .unwrap();
    let burst: Value = serde_json::from_str(include_str!(
        "../../../../schemas/native-burst3d-component.json"
    ))
    .unwrap();
    source["registry"] = json!({"schemaVersion":"native-registry/4","prefabs":{},"components":[
        {"type":"core:transform3d","label":"Transform","fields":[
            {"name":"position","type":"vec3","default":{"x":0,"y":0,"z":0}},
            {"name":"rotation","type":"vec3","default":{"x":0,"y":0,"z":0}},
            {"name":"scale","type":"vec3","default":{"x":1,"y":1,"z":1}}]},
        {"type":"render:mesh3d","label":"Mesh","fields":[{"name":"primitive","type":"string","default":"cube"}]},
        camera,burst]});
    // Player/15 without audio requires a real bundle3 UI source. Keep the
    // neutral fixture visually empty while preserving normal UI admission.
    let ui_text = json!({"version":"native-ui-document/2",
        "font":{"face":"font:noto-sans-sc","missingFace":"reject","missingGlyph":"reject"},
        "nodes":[{"id":"panel","parent":null,"kind":"panel",
            "anchors_min":[0,0],"anchors_max":[0,0],"offsets":[0,0,1,1],
            "visible":false,"enabled":false,"clip_children":false,"text":"",
            "text_style":null,"image":null,"fixed_list":null}]})
    .to_string();
    let ui = json!({"version":"native-ui-bundle/3","entry":"ui:history",
        "documents":[{"id":"ui:history","sha256":format!("{:x}",Sha256::digest(ui_text.as_bytes())),
            "bytes":ui_text.len(),"text":ui_text,"bindings":[],"stateBindings":[]}],
        "font":{"id":"font:noto-sans-sc","sha256":ai_game_text::font::FONT_SHA256,
            "bytes":ai_game_text::font::FONT_BYTES,"weight":400},"images":[]});
    source["registry"]["uiBindings"] =
        json!([{"id":"ui:history","staticTextBytes":0,"bindings":[]}]);
    for row in source["components"].as_array_mut().unwrap() {
        row[1]["component_type"] = json!("core:transform3d");
        row[1]["value"]["position"]["z"] = json!(0);
        row[1]["value"]["rotation"] = json!({"x":0,"y":0,"z":0});
        row[1]["value"]["scale"]["z"] = json!(1);
    }
    let mut burst_value = defaults(&burst);
    burst_value["version"] = json!("native-burst3d/6");
    burst_value["surface"] = json!("alpha");
    burst_value["facing"] = json!("billboard");
    burst_value["detachOnTrigger"] = json!(true);
    burst_value["durationTicks"] = json!(60);
    burst_value["maxBursts"] = json!(4);
    burst_value["alphaCurve"] = json!({"x":0,"y":0.5,"z":0});
    source["components"].as_array_mut().unwrap().extend([
        json!([{"object":"fixture:body","component":"fixture:mesh"},{"component_type":"render:mesh3d","value":{"primitive":"cube"}}]),
        json!([{"object":"fixture:body","component":"fixture:burst"},{"component_type":"render:burst3d","value":burst_value}]),
        json!([{"object":"fixture:floor","component":"fixture:camera"},{"component_type":"render:camera3d","value":defaults(&camera)}]),
    ]);
    source["systems"][0]["writable"]
        .as_array_mut()
        .unwrap()
        .push(json!({"object":"fixture:body","component":"fixture:burst"}));
    source["modules"][0]["code"] = json!(
        r#"
exports.run={onFixedUpdate(ctx){
 if(ctx.tick===0)ctx.writeField('fixture:body','fixture:burst','/startTick',1);
 if(ctx.tick===1){ctx.writeField('fixture:body','fixture:transform','/position/x',4);ctx.writeField('fixture:body','fixture:burst','/startTick',2);}
 if(ctx.tick===2)ctx.writeField('fixture:body','fixture:transform','/position/x',9);
 if(ctx.tick===3)ctx.writeField('fixture:body','fixture:transform','/position/x',12);
 ctx.setState({observed:ctx.tick});
}};
"#
    );
    let objects = source["objects"].as_array().unwrap().iter().map(|id| {
        let state = &source["object_states"][id.as_str().unwrap()];
        let components = source["components"].as_array().unwrap().iter()
            .filter(|row| row[0]["object"] == *id)
            .map(|row| json!({"id":row[0]["component"],"type":row[1]["component_type"],"enabled":true,"data":row[1]["value"]}))
            .collect::<Vec<_>>();
        json!({"id":id,"name":state["name"],"parentId":state["parent"],"enabled":state["enabled"],"visible":state["visible"],"order":state["order"],"components":components})
    }).collect::<Vec<_>>();
    (
        json!({"version":"native-player/15","program":source,"resources":[],"rendering":{"version":"native-scene-render/1"},"ui":ui}),
        json!({"schemaVersion":"2.0.0-alpha.1","id":"fixture:scene","name":"Detached history save","space":"3d","objects":objects}),
    )
}

fn loaded(root: &Storage) -> Value {
    execute::<crate::persistence::Context>(
        Some(&root.0),
        GAME,
        &[json!({"requestId":"read","operation":"read","slot":"slot","tick":0})],
    )
    .unwrap()
    .remove(0)
}
fn replace(root: &Storage, data: Value, version: u64) {
    let receipt = execute::<crate::persistence::Context>(Some(&root.0), GAME, &[json!({"requestId":"write","operation":"write","slot":"slot","tick":3,"dataVersion":version,"data":data})])
        .unwrap().remove(0);
    assert_eq!(receipt["status"], "saved");
}
fn replace_untrusted_payload(root: &Storage, data: Value) {
    // A valid transport checksum does not establish source/capsule authority.
    // Inject an untrusted file without requiring the writer to accept it first.
    let payload = serde_json::to_string(&data).unwrap();
    let digest = format!(
        "{:x}",
        Sha256::digest(serde_json::to_vec(&json!([1, GAME, 6, payload])).unwrap())
    );
    let envelope =
        json!({"formatVersion":1,"gameId":GAME,"dataVersion":6,"payload":payload,"sha256":digest});
    std::fs::write(
        root.0.join("slot.json"),
        serde_json::to_vec(&envelope).unwrap(),
    )
    .unwrap();
}
fn started() -> (Value, Value, ExecutionOwner, Storage) {
    let (program, scene) = fixture();
    let mut player = ExecutionOwner::open(&program, &scene).unwrap();
    for _ in 0..3 {
        player.step(&[]).unwrap();
    }
    let root = Storage::new();
    assert_eq!(
        player
            .save_persistent(&root.0, GAME, "slot", "save")
            .unwrap()["status"],
        "saved"
    );
    (program, scene, player, root)
}

#[test]
fn wrapper_round_trip_preserves_trigger_affines_and_legacy_empty_saves() {
    let (program, scene, mut original, root) = started();
    let saved = loaded(&root);
    assert_eq!(saved["dataVersion"], 6);
    assert_eq!(saved["data"]["version"], "native-player-save/6");
    assert_eq!(
        saved["data"]["runtimeSave"]["version"],
        "native-player-save/1"
    );
    let emissions = &saved["data"]["visualEffects"]["emitters"][0]["emissions"];
    assert_eq!(emissions.as_array().unwrap().len(), 2);
    assert_eq!(emissions[0]["worldMatrix"][12].as_f64(), Some(0.));
    assert_eq!(emissions[1]["worldMatrix"][12].as_f64(), Some(4.));
    let expected = original.visual.snapshot(original.source())["payload"].clone();
    let mut restored = ExecutionOwner::open(&program, &scene).unwrap();
    assert_eq!(
        restored
            .load_persistent(&root.0, GAME, "slot", "load", &program, &scene)
            .unwrap()["status"],
        "loaded"
    );
    assert_eq!(restored.tick(), 3);
    assert_eq!(
        restored.visual.snapshot(restored.source())["payload"],
        expected
    );
    original.step(&[]).unwrap();
    restored.step(&[]).unwrap();
    assert_eq!(
        restored.visual.snapshot(restored.source())["payload"],
        original.visual.snapshot(original.source())["payload"]
    );
    assert_eq!(
        restored
            .save_persistent(&root.0, GAME, "slot", "again")
            .unwrap()["status"],
        "saved"
    );
    assert_eq!(
        loaded(&root)["data"]["visualEffects"]["emitters"][0]["emissions"],
        *emissions
    );

    let fresh = ExecutionOwner::open(&program, &scene).unwrap();
    assert_eq!(
        fresh
            .save_persistent(&root.0, GAME, "slot", "empty")
            .unwrap()["status"],
        "saved"
    );
    assert_eq!(loaded(&root)["dataVersion"], 1);
    assert_eq!(loaded(&root)["data"]["version"], "native-player-save/1");
    // Explicit legacy payload still follows its original no-history restore.
    replace(&root, saved["data"]["runtimeSave"].clone(), 1);
    assert_eq!(
        restored
            .load_persistent(&root.0, GAME, "slot", "legacy", &program, &scene)
            .unwrap()["status"],
        "loaded"
    );
    assert!(
        History::capture(&restored.visual.scene, restored.tick())
            .unwrap()
            .is_empty()
    );
}

#[test]
fn invalid_wrappers_and_history_leave_live_session_unchanged_and_runtime_error_first() {
    let (program, scene, mut player, root) = started();
    let original = loaded(&root)["data"].clone();
    let before = player.visual.snapshot(player.source());
    for case in [
        "outer-extra",
        "recursive",
        "unknown-version",
        "null-history",
        "tick",
        "foreign-draw",
        "matrix",
        "duplicate",
    ] {
        let mut invalid = original.clone();
        match case {
            "outer-extra" => invalid["unknown"] = json!(true),
            "recursive" => invalid["runtimeSave"] = original.clone(),
            "unknown-version" => invalid["runtimeSave"]["version"] = json!("native-player-save/7"),
            "null-history" => invalid["visualEffects"] = Value::Null,
            "tick" => invalid["visualEffects"]["captureTick"] = json!(4),
            "foreign-draw" => {
                invalid["visualEffects"]["emitters"][0]["drawId"] = json!("render:foreign")
            }
            "matrix" => {
                invalid["visualEffects"]["emitters"][0]["emissions"][0]["worldMatrix"] =
                    json!(vec![0; 16])
            }
            "duplicate" => {
                let row = invalid["visualEffects"]["emitters"][0].clone();
                invalid["visualEffects"]["emitters"]
                    .as_array_mut()
                    .unwrap()
                    .push(row);
            }
            _ => unreachable!(),
        }
        replace_untrusted_payload(&root, invalid);
        let bytes = std::fs::read(root.0.join("slot.json")).unwrap();
        let rejected = player.load_persistent(&root.0, GAME, "slot", "invalid", &program, &scene);
        if matches!(case, "outer-extra" | "recursive" | "unknown-version") {
            let receipt = rejected.unwrap();
            assert_eq!(receipt["status"], "failed", "{case}");
            assert_eq!(
                receipt["code"],
                if case == "outer-extra" {
                    "SAVE_CORRUPT"
                } else {
                    "SAVE_FORMAT_UNSUPPORTED"
                },
                "{case}"
            );
        } else {
            assert!(rejected.is_err(), "{case}");
        }
        assert_eq!(player.visual.snapshot(player.source()), before, "{case}");
        assert_eq!(
            std::fs::read(root.0.join("slot.json")).unwrap(),
            bytes,
            "{case}"
        );
    }
    let mut invalid = original;
    let mut checkpoint: Value =
        serde_json::from_str(invalid["runtimeSave"]["checkpointJson"].as_str().unwrap()).unwrap();
    checkpoint["execution_revision"] = json!("0".repeat(64));
    invalid["runtimeSave"]["checkpointJson"] = json!(checkpoint.to_string());
    invalid["visualEffects"] = Value::Null;
    replace_untrusted_payload(&root, invalid);
    assert!(
        player
            .load_persistent(&root.0, GAME, "slot", "first-error", &program, &scene)
            .unwrap_err()
            .contains("SDK_REVISION_CONFLICT")
    );
    assert_eq!(player.visual.snapshot(player.source()), before);
}

#[test]
fn uncaptured_or_oversized_history_cannot_replace_existing_slot() {
    let (_, _, player, root) = started();
    let bytes = std::fs::read(root.0.join("slot.json")).unwrap();
    let mut uncaptured = player.capture_save(None).unwrap();
    uncaptured.history = None;
    assert_eq!(
        uncaptured
            .write::<crate::persistence::Context>(&root.0, GAME, "slot", "missing-owner")
            .unwrap_err(),
        "NATIVE_SAVE_VISUAL_OWNER_REQUIRED"
    );
    assert_eq!(std::fs::read(root.0.join("slot.json")).unwrap(), bytes);
    let mut oversized = player.capture_save(None).unwrap();
    let mut history = serde_json::to_value(oversized.history.take().unwrap()).unwrap();
    history["emitters"][0]["asset"] = json!("x".repeat(crate::projection::detached_history::LIMIT + 1));
    oversized.history = Some(serde_json::from_value(history).unwrap());
    assert!(oversized.write::<crate::persistence::Context>(&root.0, GAME, "slot", "oversized").is_err());
    assert_eq!(std::fs::read(root.0.join("slot.json")).unwrap(), bytes);
}
