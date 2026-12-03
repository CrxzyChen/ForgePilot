use super::*;
use std::fs;

#[path = "native_player_process_tests.rs"]
mod process_tests;

#[test]
fn selected_player_motion_observation_is_optional_source_scoped_and_strict() {
    for three in [false, true] {
        for selected_stay in [false, true] {
            let (program, scene) = motion_fixture(three, selected_stay);
            let plain =
                crate::diagnostics::execution::observe(&program, &scene, Some(&json!({"ticks":120,"inputs":[]})))
                    .unwrap();
            assert!(plain.get("motion_work").is_none());
            let mut observed = crate::diagnostics::execution::observe(&program, &scene, Some(&json!({"ticks":120,"inputs":[],"observeMotionWork":"native-player-motion-work/1"}))).unwrap();
            let work = observed
                .as_object_mut()
                .unwrap()
                .remove("motion_work")
                .unwrap();
            assert_eq!(work["version"], "native-player-motion-work/1");
            assert_eq!(work.as_object().unwrap().len(), 5);
            assert_eq!(work["physics"].as_object().unwrap().len(), 17);
            assert_eq!(work["physics"]["steps"], 120);
            assert_eq!(work["physics"]["cold_checkpoint_captures"], 1);
            assert!(work["navigation"].is_null());
            if selected_stay {
                assert_eq!(work["contacts"]["version"], "native-contact-work/1");
                assert_eq!(work["contacts"].as_object().unwrap().len(), 8);
                assert_eq!(work["contacts"]["active_contact_scans"], 120);
                assert!(
                    work["contacts"]["continued_events_emitted"]
                        .as_u64()
                        .unwrap()
                        > 0
                );
            } else {
                assert!(work["contacts"].is_null());
            }
            let records = work["ticks"].as_array().unwrap();
            assert_eq!(records.len(), 120);
            for (tick, record) in records.iter().enumerate() {
                assert_eq!(record.as_object().unwrap().len(), 2);
                assert_eq!(record["tick"], tick as u64);
                assert!(record["elapsed_ms"].as_f64().unwrap().is_finite());
                assert!(record["elapsed_ms"].as_f64().unwrap() >= 0.);
            }
            // Each independent host has its own opaque session identity; every
            // authoritative/presentation value and default field otherwise agrees.
            assert_ne!(
                observed["renderSnapshot"]["sessionId"],
                plain["renderSnapshot"]["sessionId"]
            );
            observed["renderSnapshot"]["sessionId"] = plain["renderSnapshot"]["sessionId"].clone();
            assert_eq!(observed, plain);
            for selection in [
                Value::Null,
                json!(false),
                json!(1),
                json!({}),
                json!("unknown"),
            ] {
                assert_eq!(
                    crate::diagnostics::execution::observe(
                        &program,
                        &scene,
                        Some(&json!({"ticks":1,"observeMotionWork":selection}))
                    )
                    .unwrap_err(),
                    "NATIVE_PLAYER_MOTION_WORK_SELECTION"
                );
            }
            assert_eq!(
                crate::diagnostics::execution::observe(&program, &scene, Some(&json!({"ticks":1,"unknown":true})))
                    .unwrap_err(),
                "NATIVE_PLAYER_REQUEST_UNSUPPORTED"
            );
            assert_eq!(
                crate::diagnostics::execution::observe(
                    &program,
                    &scene,
                    Some(&json!({"ticks":10001,"observeMotionWork":"native-player-motion-work/1"}))
                )
                .unwrap_err(),
                "NATIVE_PLAYER_TICK_LIMIT"
            );
        }
    }
}

#[test]
fn player_motion_work_keeps_complete_solver_script_world_save_equal() {
    for three in [false, true] {
        for selected_stay in [false, true] {
            let (program, scene) = motion_fixture(three, selected_stay);
            let mut plain = ExecutionOwner::open(&program, &scene).unwrap();
            let mut observed = ExecutionOwner::open(&program, &scene).unwrap();
            let frames = std::collections::BTreeMap::new();
            assert!(plain.observe_ticks(120, &frames, false).unwrap().is_none());
            let work = observed.observe_ticks(120, &frames, true).unwrap().unwrap();
            assert_eq!(work["physics"]["steps"], 120);
            assert_eq!(work["physics"]["cold_checkpoint_captures"], 1);
            assert_eq!(complete(&observed), complete(&plain));
            assert_eq!(
                observed.session.observe_world().components,
                plain.session.observe_world().components
            );
            for _ in 0..32 {
                plain.step(&[]).unwrap();
                observed.step(&[]).unwrap();
            }
            assert_eq!(complete(&observed), complete(&plain));
            assert_eq!(plain.session.backend_work().physics.unwrap().steps, 152);
            assert_eq!(observed.session.backend_work().physics.unwrap().steps, 152);
        }
    }
}

fn motion_fixture(three: bool, selected_stay: bool) -> (Value, Value) {
    let (mut program, scene) = fixture(three, false);
    if selected_stay {
        program["program"]["physics"]["version"] = json!("native-physics/4");
        for body in program["program"]["physics"]["world"]["bodies"]
            .as_array_mut()
            .unwrap()
        {
            body.as_object_mut().unwrap().remove("position");
            body.as_object_mut().unwrap().remove("orientation");
            if body["motion"] == "dynamic" {
                body["dynamics"] = json!({"gravity_scale":1,"linear_damping":0});
            }
        }
    }
    (program, scene)
}

fn fixture(three: bool, mailbox: bool) -> (Value, Value) {
    let mut source: Value = serde_json::from_str(include_str!(
        "../../../fixtures/engine/runtime/physics-source.json"
    ))
    .unwrap();
    if three {
        source["spatial"] = json!("bounds3d-snapshot/1");
        source["physics"]["world"]["dimension"] = json!("3d");
        source["physics"]["world"]["gravity"] = json!([0, -9.81, 0]);
        for body in source["physics"]["world"]["bodies"].as_array_mut().unwrap() {
            body["position"].as_array_mut().unwrap().push(json!(0));
            body["velocity"] = json!([0, 0, 0]);
            body["orientation"] = json!({"kind":"quaternion","xyzw":[0,0,0,1]});
            if body["shape"]["kind"] == "box" {
                body["shape"]["half_extents"] = json!([5, 0.5, 5]);
            }
        }
        source["registry"]["components"][0]["type"] = json!("core:transform3d");
        source["registry"]["components"][0]["fields"] = json!([
            {"name":"position","type":"vec3","default":{"x":0,"y":0,"z":0}},
            {"name":"rotation","type":"vec3","default":{"x":0,"y":0,"z":0}},
            {"name":"scale","type":"vec3","default":{"x":1,"y":1,"z":1}}]);
        for row in source["components"].as_array_mut().unwrap() {
            row[1]["component_type"] = json!("core:transform3d");
            row[1]["value"]["position"]["z"] = json!(0);
            row[1]["value"]["scale"]["z"] = json!(1);
            row[1]["value"]["rotation"] = json!({"x":0,"y":0,"z":0});
        }
    }
    if mailbox {
        source["persistence"] = json!("native-persistence-mailbox/2");
        source["modules"][0]["code"] = json!(
            r#"exports.run={onFixedUpdate(ctx){
 if(ctx.tick===0)ctx.setState({request:ctx.requestLoad('campaign')});
 else if(ctx.tick===1){if(ctx.takePersistenceResult(ctx.getState().request)?.outcome.status!=='missing')throw Error('missing');ctx.setState({request:ctx.requestSave('campaign')});}
 else if(ctx.tick===2){if(ctx.takePersistenceResult(ctx.getState().request)?.outcome.status!=='saved')throw Error('completion');ctx.setState({done:true});}
 else if(ctx.takePersistenceResult('save:1')!==null)throw Error('duplicate');
}};"#
        );
    }
    let objects: Vec<_> = source["objects"].as_array().unwrap().iter().map(|id| {
        let state = &source["object_states"][id.as_str().unwrap()];
        let components: Vec<_> = source["components"].as_array().unwrap().iter().filter(|row| row[0]["object"] == *id)
            .map(|row| json!({"id":row[0]["component"],"type":row[1]["component_type"],"enabled":true,"data":row[1]["value"]})).collect();
        json!({"id":id,"name":state["name"],"parentId":state["parent"],"enabled":state["enabled"],"visible":state["visible"],"order":state["order"],"components":components})
    }).collect();
    (
        json!({"version":"native-player/3","program":source,"resources":[]}),
        json!({"schemaVersion":"2.0.0-alpha.1","id":"fixture:scene","name":"Physics save","space":if three {"3d"}else{"2d"},"objects":objects}),
    )
}
fn complete(player: &ExecutionOwner) -> Vec<u8> {
    let ai_game_runtime::persistence::SaveCapture::Physics(saved) =
        player.session.capture_save(None).unwrap()
    else {
        panic!("physical fixture must retain complete solver state")
    };
    saved.encode_untrusted().unwrap()
}

fn reject_modified_definition(
    player: &mut ExecutionOwner,
    root: &std::path::Path,
    program: &Value,
    scene: &Value,
) {
    use base64::Engine;
    use sha2::{Digest, Sha256};
    let game = "fixture:physical-process";
    assert_eq!(
        player
            .save_persistent(root, game, "definition-original", "save:definition")
            .unwrap()["status"],
        "saved"
    );
    let original = fs::read(root.join("definition-original.json")).unwrap();
    let envelope: Value = serde_json::from_slice(&original).unwrap();
    let mut data: Value = serde_json::from_str(envelope["payload"].as_str().unwrap()).unwrap();
    let encoded = &mut data["physicsCheckpoint"]["base64"];
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(encoded.as_str().unwrap())
        .unwrap();
    assert_eq!(&bytes[..8], b"AIGEXEC1");
    let length = u32::from_le_bytes(bytes[8..12].try_into().unwrap()) as usize;
    let metadata = String::from_utf8(bytes[48..48 + length].to_vec()).unwrap();
    let needle = ["\"size\":{\"x\":1.0,", "\"size\":{\"x\":1,"]
        .into_iter()
        .find(|needle| metadata.contains(needle))
        .expect("ordinary collider definition");
    let changed = metadata.replacen(needle, &needle.replace("1", "2"), 1);
    let solver = &bytes[48 + length..];
    let mut header = bytes[..48].to_vec();
    header[8..12].copy_from_slice(&(changed.len() as u32).to_le_bytes());
    let mut digest = Sha256::new();
    digest.update(b"native-physics-execution-save/1");
    digest.update(&header[8..16]);
    digest.update(changed.as_bytes());
    digest.update(solver);
    header[16..48].copy_from_slice(&digest.finalize());
    header.extend_from_slice(changed.as_bytes());
    header.extend_from_slice(solver);
    *encoded = json!(base64::engine::general_purpose::STANDARD.encode(header));
    let receipt = ai_game_storage::container::execute::<crate::persistence::Context>(
        Some(root),
        game,
        &[json!({
            "requestId":"save:changed-definition", "operation":"write", "slot":"definition-changed",
            "tick":player.tick(), "dataVersion":4, "data":data
        })],
    )
    .unwrap();
    assert_eq!(receipt[0]["status"], "saved");
    let before = complete(player);
    let view = player.visual.snapshot(player.source());
    let identity = player.session.id().to_owned();
    let error = player
        .load_persistent(
            root,
            game,
            "definition-changed",
            "load:changed-definition",
            program,
            scene,
        )
        .unwrap_err();
    assert!(error.contains("SDK_PHYSICS_CHECKPOINT_INVALID"), "{error}");
    assert_eq!(complete(player), before);
    assert_eq!(player.visual.snapshot(player.source()), view);
    assert_eq!(player.session.id(), identity);
    assert_eq!(
        fs::read(root.join("definition-original.json")).unwrap(),
        original
    );
    fs::write(
        root.join("definition-rejection.json"),
        serde_json::to_vec(&json!({
            "status":"PASS", "error":error, "tick":player.tick(),
            "sessionPreserved":true, "solverPreserved":true, "presentationPreserved":true,
            "originalSlotPreserved":true
        }))
        .unwrap(),
    )
    .unwrap();
}
#[test]
fn native_player_physics_save_restores_solver_and_presentation() {
    for three in [false, true] {
        let (program, scene) = fixture(three, false);
        let root = super::tests::directory();
        let mut live = ExecutionOwner::open(&program, &scene).unwrap();
        for _ in 0..60 {
            live.step(&[]).unwrap();
        }
        assert_eq!(
            live.save_persistent(&root, "fixture:physics", "slot", "save:one")
                .unwrap()["status"],
            "saved"
        );
        let bytes = fs::read(root.join("slot.json")).unwrap();
        let envelope: Value = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(envelope["dataVersion"], 4);
        let mut restored = ExecutionOwner::open(&program, &scene).unwrap();
        let old = restored.session.id().to_owned();
        assert_eq!(
            restored
                .load_persistent(
                    &root,
                    "fixture:physics",
                    "slot",
                    "load:one",
                    &program,
                    &scene
                )
                .unwrap()["status"],
            "loaded"
        );
        assert_ne!(old, restored.session.id());
        assert_eq!(restored.tick(), 60);
        assert_eq!(restored.source.components, live.source.components);
        assert_eq!(restored.visual.snapshot(restored.source())["payload"], live.visual.snapshot(live.source())["payload"]);
        assert_eq!(complete(&restored), complete(&live));
        for _ in 0..32 {
            live.step(&[]).unwrap();
            restored.step(&[]).unwrap();
            assert_eq!(restored.source.components, live.source.components);
        }
        assert_eq!(complete(&restored), complete(&live));
        let before = complete(&restored);
        let before_view = restored.visual.snapshot(restored.source());
        let id = restored.session.id().to_owned();
        let mut data: Value = serde_json::from_str(envelope["payload"].as_str().unwrap()).unwrap();
        data["physicsCheckpoint"]["base64"] = json!("AAAA");
        let written=ai_game_storage::container::execute::<crate::persistence::Context>(Some(&root),"fixture:physics",&[json!({"requestId":"save:bad","operation":"write","slot":"bad","tick":92,"dataVersion":4,"data":data})]).unwrap();
        assert_eq!(written[0]["status"], "saved");
        assert!(
            restored
                .load_persistent(
                    &root,
                    "fixture:physics",
                    "bad",
                    "load:bad",
                    &program,
                    &scene
                )
                .unwrap_err()
                .contains("SDK_PHYSICS_SAVE_INVALID")
        );
        let mut changed = program.clone();
        changed["program"]["modules"][0]["code"] = json!("exports.run={onFixedUpdate(){}};");
        assert!(
            restored
                .load_persistent(
                    &root,
                    "fixture:physics",
                    "slot",
                    "load:changed",
                    &changed,
                    &scene
                )
                .is_err()
        );
        assert_eq!(complete(&restored), before);
        assert_eq!(restored.visual.snapshot(restored.source()), before_view);
        assert_eq!(restored.session.id(), id);
        assert_eq!(fs::read(root.join("slot.json")).unwrap(), bytes);
        fs::remove_dir_all(root).unwrap();
    }
}
#[test]
fn native_player_physics_mailbox_save_load_and_retry() {
    for three in [false, true] {
        let (program, scene) = fixture(three, true);
        let root = super::tests::directory();
        let mut live = ExecutionOwner::open(&program, &scene).unwrap();
        let writer_id = live.session.id().to_owned();
        live.step(&[]).unwrap();
        assert_eq!(
            live.dispatch_persistence(
                Some(&root),
                "fixture:physics",
                &writer_id,
                "save:0",
                &program,
                &scene
            )
            .unwrap()["status"],
            "missing"
        );
        live.step(&[]).unwrap();
        let saved = live
            .dispatch_persistence(
                Some(&root),
                "fixture:physics",
                &writer_id,
                "save:1",
                &program,
                &scene,
            )
            .unwrap();
        assert_eq!(saved["status"], "saved");
        let file = fs::read(root.join("campaign.json")).unwrap();
        assert_eq!(
            live.dispatch_persistence(
                Some(&root),
                "fixture:physics",
                &writer_id,
                "save:1",
                &program,
                &scene
            )
            .unwrap(),
            saved
        );
        assert_eq!(fs::read(root.join("campaign.json")).unwrap(), file);
        live.step(&[]).unwrap();
        let mut fresh = ExecutionOwner::open(&program, &scene).unwrap();
        let reader_id = fresh.session.id().to_owned();
        fresh.step(&[]).unwrap();
        let loaded = fresh
            .dispatch_persistence(
                Some(&root),
                "fixture:physics",
                &reader_id,
                "save:0",
                &program,
                &scene,
            )
            .unwrap();
        assert_eq!(loaded["status"], "loaded");
        assert_eq!(fresh.tick(), 2);
        assert_ne!(fresh.session.id(), reader_id);
        assert_eq!(
            fresh
                .dispatch_persistence(
                    Some(&root),
                    "fixture:physics",
                    &reader_id,
                    "save:0",
                    &program,
                    &scene
                )
                .unwrap(),
            loaded
        );
        fresh.step(&[]).unwrap();
        assert!(fresh.pending_persistence_requests().is_empty());
        assert_eq!(complete(&fresh), complete(&live));
        for _ in 0..32 {
            fresh.step(&[]).unwrap();
            live.step(&[]).unwrap();
        }
        assert_eq!(complete(&fresh), complete(&live));
        assert_eq!(fresh.source.components, live.source.components);
        assert_eq!(fs::read(root.join("campaign.json")).unwrap(), file);
        fs::remove_dir_all(root).unwrap();
    }
}

#[test]
fn native_player_physics_save_new_process() {
    let external = std::env::var_os("R10_PHYSICS_PLAYER_FIXTURE")
        .map(|path| serde_json::from_slice::<Value>(&fs::read(path).unwrap()).unwrap());
    let saved_tick = if external.is_some() {
        let tick: u64 = std::env::var("R10_PHYSICS_PLAYER_SAVE_TICK")
            .unwrap()
            .parse()
            .unwrap();
        assert!((1..=501).contains(&tick));
        tick
    } else {
        60
    };
    let continued_ticks = if external
        .as_ref()
        .is_some_and(|source| source["runtime"]["native"]["program"]["navigation"].is_null())
    {
        9
    } else {
        32
    };
    if let Ok(actor) = std::env::var("R10_PHYSICS_PLAYER_ACTOR") {
        let root = std::path::PathBuf::from(
            std::env::var_os("R10_PHYSICS_PLAYER_ROOT").expect("actor root"),
        );
        let (program, scene) = external
            .as_ref()
            .map(|value| (value["runtime"]["native"].clone(), value["scene"].clone()))
            .unwrap_or_else(|| fixture(actor.starts_with("3d"), false));
        let mut player = ExecutionOwner::open(&program, &scene).unwrap();
        let mut trace = Vec::new();
        if actor.ends_with("writer") {
            for _ in 0..saved_tick {
                player.step(&[]).unwrap();
            }
            assert_eq!(
                player
                    .save_persistent(&root, "fixture:physical-process", "slot", "save:writer")
                    .unwrap()["status"],
                "saved"
            );
            for _ in 0..continued_ticks {
                player.step(&[]).unwrap();
                use sha2::{Digest, Sha256};
                trace.push(json!({"tick":player.tick(),"checkpointHash":format!("{:x}",Sha256::digest(complete(&player))),"components":player.source.components,"payload":player.visual.snapshot(player.source())["payload"]}));
            }
            fs::write(root.join("trace.json"), serde_json::to_vec(&trace).unwrap()).unwrap();
            fs::write(root.join("expected.bin"), complete(&player)).unwrap();
            fs::write(
                root.join("expected.json"),
                serde_json::to_vec(
                    &json!({"components":player.source.components,"payload":player.visual.snapshot(player.source())["payload"]}),
                )
                .unwrap(),
            )
            .unwrap();
        } else {
            assert!(actor.ends_with("reader"));
            assert_eq!(
                player
                    .load_persistent(
                        &root,
                        "fixture:physical-process",
                        "slot",
                        "load:reader",
                        &program,
                        &scene
                    )
                    .unwrap()["status"],
                "loaded"
            );
            assert_eq!(player.tick(), saved_tick);
            for _ in 0..continued_ticks {
                player.step(&[]).unwrap();
                use sha2::{Digest, Sha256};
                trace.push(json!({"tick":player.tick(),"checkpointHash":format!("{:x}",Sha256::digest(complete(&player))),"components":player.source.components,"payload":player.visual.snapshot(player.source())["payload"]}));
            }
            assert_eq!(
                serde_json::to_value(&trace).unwrap(),
                serde_json::from_slice::<Value>(&fs::read(root.join("trace.json")).unwrap())
                    .unwrap()
            );
            assert_eq!(
                complete(&player),
                fs::read(root.join("expected.bin")).unwrap()
            );
            let expected: Value =
                serde_json::from_slice(&fs::read(root.join("expected.json")).unwrap()).unwrap();
            assert_eq!(
                json!({"components":player.source.components,"payload":player.visual.snapshot(player.source())["payload"]}),
                expected
            );
            if std::env::var_os("R10_PHYSICS_PLAYER_CHECK_DEFINITION").is_some() {
                reject_modified_definition(&mut player, &root, &program, &scene);
            }
        }
        return;
    }
    let dimensions = if let Some(ref source) = external {
        vec![source["scene"]["space"].as_str().unwrap()]
    } else {
        vec!["2d", "3d"]
    };
    for dimension in dimensions {
        let root = super::tests::directory();
        let mut processes = Vec::new();
        for stage in ["writer", "reader"] {
            let mut command = std::process::Command::new(std::env::current_exe().unwrap());
            command.args(["--exact", "native_player::persistence::physics_tests::native_player_physics_save_new_process", "--nocapture"])
                .env("R10_PHYSICS_PLAYER_ACTOR", format!("{dimension}-{stage}"))
                .env("R10_PHYSICS_PLAYER_ROOT", &root);
            #[cfg(windows)]
            {
                use std::os::windows::process::CommandExt;
                command.creation_flags(0x08000000);
            }
            let child = command
                .stdout(std::process::Stdio::piped())
                .stderr(std::process::Stdio::piped())
                .spawn()
                .unwrap();
            let pid = child.id();
            let output = child.wait_with_output().unwrap();
            processes.push(json!({"stage":stage,"pid":pid,"exitCode":output.status.code()}));
            assert!(
                output.status.success(),
                "{dimension} {stage}: {} {}",
                String::from_utf8_lossy(&output.stdout),
                String::from_utf8_lossy(&output.stderr)
            );
        }
        if let Some(output) = std::env::var_os("R10_PHYSICS_PLAYER_EVIDENCE_DIR") {
            let directory = std::path::PathBuf::from(output).join(dimension);
            fs::create_dir_all(&directory).unwrap();
            for file in ["slot.json", "expected.bin", "expected.json", "trace.json"] {
                fs::copy(root.join(file), directory.join(file)).unwrap();
            }
            if std::env::var_os("R10_PHYSICS_PLAYER_CHECK_DEFINITION").is_some() {
                for file in [
                    "definition-original.json",
                    "definition-changed.json",
                    "definition-rejection.json",
                ] {
                    fs::copy(root.join(file), directory.join(file)).unwrap();
                }
            }
            fs::write(
                directory.join("processes.json"),
                serde_json::to_vec(&processes).unwrap(),
            )
            .unwrap();
        }
        fs::remove_dir_all(root).unwrap();
    }
}

#[path = "native_player_walking_restore_test.rs"]
mod walking_restore_tests;
