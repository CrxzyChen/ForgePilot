use super::*;
use crate::execution_host::{SaveConfiguration, SimulationRunner};
use ai_game_presentation::frame::PersistenceReceipt;
use std::{
    path::PathBuf,
    time::{Duration, Instant},
};

pub(crate) fn fixture() -> (Value, Value) {
    let (mut program, scene) = crate::application_execution_tests::tests::fixture();
    let mut target = program.clone();
    target["program"]["persistence"] = json!("native-persistence-mailbox/2");
    target["program"]["input_actions"] = json!({"input:move":"number", "input:new":"number"});
    target["program"]["modules"][0]["code"] = json!(
        r#"exports.movement={onFixedUpdate(ctx){
      if(ctx.readInput('input:new')===1)ctx.requestScene('fixture:entry');
      const n=ctx.readInput('input:move')||0;
      ctx.writeField('fixture:actor','instance:transform','/position/x',ctx.readField('fixture:actor','instance:transform','/position/x')+n);
    }};"#
    );
    let mut target_scene = scene.clone();
    target_scene["id"] = json!("fixture:second");
    program["program"]["persistence"] = json!("native-persistence-mailbox/2");
    program["program"]["input_actions"]["input:old"] = json!("number");
    program["program"]["modules"][0]["code"] = json!(
        "exports.movement={onFixedUpdate(ctx){if(ctx.tick===0){ctx.requestScene('fixture:second');ctx.requestSave('cancelled');ctx.requestScene('fixture:entry');}}};"
    );
    let entry = program.clone();
    program["version"] = json!("native-player/4");
    program["scene_catalog"] = json!({"fixture:second":{"native":target,"scene":target_scene},"fixture:entry":{"native":entry,"scene":scene}});
    (program, scene)
}
fn dispatch(player: &mut ExecutionOwner, id: &str) -> Value {
    let session = player.session_identity().to_owned();
    let (program, scene) = player.active_source();
    player
        .dispatch_persistence(None, "fixture:game", &session, id, &program, &scene)
        .unwrap()
}
#[test]
fn native_audio_catalog_scene_switch_and_save_restore() {
    let (mut program, scene) = fixture();
    program["version"] = json!("native-player/6");
    let target = &mut program["scene_catalog"]["fixture:second"]["native"];
    target["version"] = json!("native-player/5");
    let resources = json!([{"id":"fixture:tone","kind":"audio","projectPath":"assets/tone.wav","sourceHash":"a".repeat(64)}]);
    target["resources"] = resources.clone();
    let root = std::env::temp_dir().join(format!(
        "audio-catalog-save-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    std::fs::create_dir(&root).unwrap();
    let mut player = ExecutionOwner::open(&program, &scene).unwrap();
    assert_eq!(player.visual.snapshot(player.source())["payload"]["resources"], json!([]));
    player.step(&[]).unwrap();
    assert_eq!(dispatch(&mut player, "save:0")["status"], "switched");
    assert_eq!(player.visual.snapshot(player.source())["payload"]["resources"], resources);
    player
        .save_persistent(&root, "fixture:game", "audio", "host:save")
        .unwrap();
    let mut restored = ExecutionOwner::open(&program, &scene).unwrap();
    assert_eq!(
        restored
            .load_persistent(
                &root,
                "fixture:game",
                "audio",
                "host:load",
                &program,
                &scene
            )
            .unwrap()["status"],
        "loaded"
    );
    assert_eq!(restored.visual.snapshot(restored.source())["payload"], player.visual.snapshot(player.source())["payload"]);
    for host in [&mut player, &mut restored] {
        host.step(&[json!({"action":"input:new","value":1})])
            .unwrap();
        assert_eq!(dispatch(host, "save:0")["status"], "switched");
        assert_eq!(host.visual.snapshot(host.source())["payload"]["resources"], json!([]));
    }
    std::fs::remove_dir_all(root).unwrap();
}
#[test]
fn player_scenes_replace_cancel_retry_and_share_catalog() {
    let (program, scene) = fixture();
    let mut player = ExecutionOwner::open(&program, &scene).unwrap();
    let catalog = player.admitted_for_test().catalog().cloned().unwrap();
    let origin = player.session_identity().to_owned();
    player.step(&[]).unwrap();
    let receipt = dispatch(&mut player, "save:0");
    assert_eq!(receipt["status"], "switched");
    assert_eq!(receipt["cancelled"].as_array().unwrap().len(), 2);
    assert_eq!(receipt["cancelled"][1]["scene"], "fixture:entry");
    assert!(receipt["cancelled"][1].get("slot").is_none());
    assert_ne!(player.session_identity(), origin);
    assert_eq!(player.tick(), 0);
    assert_eq!(
        player.visual.snapshot(player.source())["payload"]["activeSceneId"],
        "fixture:second"
    );
    assert!(Arc::ptr_eq(
        &catalog,
        player.admitted_for_test().catalog().unwrap()
    ));
    let (active, source) = player.active_source();
    assert_eq!(
        player
            .dispatch_persistence(None, "fixture:game", &origin, "save:0", &active, &source)
            .unwrap(),
        receipt
    );
    assert_eq!(
        player
            .dispatch_persistence(None, "fixture:game", &origin, "save:1", &active, &source)
            .unwrap()["code"],
        "NATIVE_SAVE_SCENE_REPLACED"
    );
    player
        .step(&[json!({"action":"input:new","value":1})])
        .unwrap();
    assert_eq!(dispatch(&mut player, "save:0")["status"], "switched");
    assert!(Arc::ptr_eq(
        &catalog,
        player.admitted_for_test().catalog().unwrap()
    ));
}
#[test]
fn player_scenes_failures_preserve_world_and_feed_next_tick() {
    for bad in [false, true] {
        let (mut program, scene) = fixture();
        if bad {
            program["scene_catalog"]["fixture:second"]["native"]["program"]["modules"][0]["code"] =
                json!("invalid ( javascript");
        } else {
            program["scene_catalog"]
                .as_object_mut()
                .unwrap()
                .remove("fixture:second");
        }
        program["program"]["modules"][0]["code"] = json!(
            "exports.movement={onFixedUpdate(ctx){if(ctx.tick===0)ctx.setState({id:ctx.requestScene('fixture:second')});else {const r=ctx.takePersistenceResult(ctx.getState().id);if(r?.outcome.status!=='failed')throw Error('no failed result');}}};"
        );
        let mut player = ExecutionOwner::open(&program, &scene).unwrap();
        player.step(&[]).unwrap();
        let before = player.visual.snapshot(player.source());
        assert_eq!(dispatch(&mut player, "save:0")["status"], "failed");
        assert_eq!(player.visual.snapshot(player.source()), before);
        player.step(&[]).unwrap();
        assert!(player.pending_persistence_requests().is_empty());
    }
}
#[test]
fn player_scenes_admission_and_failed_tick() {
    let (program, scene) = fixture();
    for mode in 0..5 {
        let mut bad = program.clone();
        match mode {
            0 => bad["version"] = json!("native-player/2"),
            1 => bad["scene_catalog"] = json!({}),
            2 => bad["scene_catalog"]["fixture:second"]["native"]["scene_catalog"] = json!({}),
            3 => bad["scene_catalog"]["fixture:second"]["extra"] = json!(true),
            _ => {
                bad["scene_catalog"]["Bad:ID"] = bad["scene_catalog"]["fixture:second"].clone();
            }
        }
        assert!(ExecutionOwner::open(&bad, &scene).is_err(), "accepted {mode}");
    }
    let mut failed = program;
    failed["program"]["modules"][0]["code"] = json!(
        "exports.movement={onFixedUpdate(ctx){ctx.requestScene('fixture:second');throw Error('rollback');}};"
    );
    let mut player = ExecutionOwner::open(&failed, &scene).unwrap();
    let before = player.visual.snapshot(player.source());
    assert!(player.step(&[]).is_err());
    assert_eq!(player.visual.snapshot(player.source()), before);
    assert!(player.pending_persistence_requests().is_empty());
}

#[test]
fn player_scenes_catalog_limits_reject_before_world_open() {
    let (mut program, scene) = fixture();
    let entry = program["scene_catalog"]["fixture:second"].clone();
    let entries: serde_json::Map<String, Value> = (0..257)
        .map(|i| (format!("fixture:s{i}"), entry.clone()))
        .collect();
    program["scene_catalog"] = json!(entries);
    assert_eq!(
        ExecutionOwner::open(&program, &scene).err().unwrap(),
        "NATIVE_SCENE_CATALOG_LIMIT"
    );
    program["scene_catalog"] = json!({"fixture:second":entry});
    program["program"]["modules"][0]["code"] = json!(" ".repeat(64 * 1024 * 1024));
    assert_eq!(
        ExecutionOwner::open(&program, &scene).err().unwrap(),
        "NATIVE_SCENE_CATALOG_LIMIT"
    );
}

#[test]
fn player_scenes_save_binds_catalog_revision_and_accepts_original_bundle() {
    let (program, scene) = fixture();
    let root = std::env::temp_dir().join(format!(
        "scene-save-revision-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    std::fs::create_dir(&root).unwrap();
    let mut player = ExecutionOwner::open(&program, &scene).unwrap();
    player
        .save_persistent(&root, "fixture:game", "entry", "host:save")
        .unwrap();
    assert_eq!(
        player
            .load_persistent(
                &root,
                "fixture:game",
                "entry",
                "host:load",
                &program,
                &scene
            )
            .unwrap()["status"],
        "loaded"
    );
    let mut changed = program.clone();
    changed["scene_catalog"]["fixture:second"]["native"]["program"]["seed"] = json!(123);
    let mut incompatible = ExecutionOwner::open(&changed, &scene).unwrap();
    let before = incompatible.visual.snapshot(incompatible.source());
    assert_eq!(
        incompatible
            .load_persistent(
                &root,
                "fixture:game",
                "entry",
                "host:load",
                &changed,
                &scene
            )
            .unwrap_err(),
        "NATIVE_SAVE_REVISION_CONFLICT"
    );
    assert_eq!(incompatible.visual.snapshot(incompatible.source()), before);
    std::fs::remove_dir_all(root).unwrap();
}
fn receipt(worker: &mut SimulationRunner) -> PersistenceReceipt {
    let deadline = Instant::now() + Duration::from_secs(5);
    loop {
        if let Some(r) = worker.poll_persistence().unwrap() {
            return r;
        }
        assert!(Instant::now() < deadline);
        std::thread::sleep(Duration::from_millis(1));
    }
}
fn step(worker: &mut SimulationRunner, inputs: &[Value]) -> ai_game_presentation::frame::CommittedFrame {
    worker.submit(inputs).unwrap();
    let deadline = Instant::now() + Duration::from_secs(5);
    loop {
        if let Some(r) = worker.poll().unwrap() {
            return r;
        }
        assert!(Instant::now() < deadline);
        std::thread::sleep(Duration::from_millis(1));
    }
}
#[test]
fn player_scenes_worker_restores_target_and_catalog() {
    let (program, scene) = fixture();
    let root = std::env::temp_dir().join(format!(
        "r10-player-scenes-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    std::fs::create_dir(&root).unwrap();
    let mut worker = SimulationRunner::open_with_persistence(
        program,
        scene,
        None,
        None,
        Some(SaveConfiguration {
            root: root.clone(),
            game_id: "fixture:game".into(),
        }),
    )
    .unwrap();
    let frame = step(&mut worker, &[]);
    worker
        .submit_sdk_persistence(&frame.identity.session, "save:0")
        .unwrap();
    let switched = receipt(&mut worker);
    assert_eq!(switched.receipt["status"], "switched");
    assert_eq!(switched.input_actions.unwrap()["input:new"], "number");
    let expected = step(&mut worker, &[json!({"action":"input:move","value":4})])
        .snapshot
        .unwrap();
    worker
        .submit_persistence("host:save", "target", false)
        .unwrap();
    assert_eq!(receipt(&mut worker).receipt["status"], "saved");
    step(&mut worker, &[json!({"action":"input:move","value":9})]);
    worker
        .submit_persistence("host:load", "target", true)
        .unwrap();
    let loaded = receipt(&mut worker);
    assert_eq!(loaded.receipt["status"], "loaded");
    assert_eq!(loaded.snapshot.unwrap()["payload"], expected["payload"]);
    let frame = step(&mut worker, &[json!({"action":"input:new","value":1})]);
    worker
        .submit_sdk_persistence(&frame.identity.session, "save:0")
        .unwrap();
    assert_eq!(receipt(&mut worker).receipt["status"], "switched");
    drop(worker);
    std::fs::remove_dir_all(root).unwrap();
}
#[test]
#[ignore = "requires an exported package; executed by check-r10-native-player-scenes.ts"]
fn player_scenes_exported_package_actor() {
    let path = std::env::var_os("R10_PLAYER_SCENES_PACKAGE").expect("exported package required");
    let path = PathBuf::from(path);
    let package: crate::package::PlayerPackage =
        serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
    let mut worker =
        SimulationRunner::open(package.runtime.native.unwrap(), package.scene).unwrap();
    let frame = step(&mut worker, &[]);
    worker
        .submit_sdk_persistence(
            &frame.identity.session,
            &frame.reliable.persistence_requests[0].id,
        )
        .unwrap();
    let switched = receipt(&mut worker);
    assert_eq!(switched.receipt["status"], "switched");
    assert_eq!(
        switched.snapshot.unwrap()["payload"]["activeSceneId"],
        "fixture:second"
    );
    let target = step(&mut worker, &[json!({"action":"input:move","value":4})]);
    assert_eq!(target.identity.tick, 1);
    assert!(target.snapshot.is_some());
    std::fs::write(path.with_file_name("actor-result.json"),serde_json::to_vec_pretty(&json!({"status":"PASS","pid":std::process::id(),"switched":switched.receipt,"target":target.snapshot})).unwrap()).unwrap();
}

/// Two different scene-local UI bindings; optional target has no UI at all.
pub(crate) fn ui_fixture(target_ui: bool) -> (Value, Value) {
    use sha2::{Digest, Sha256};
    fn attach(program: &mut Value, action: &str) {
        let text = include_str!("../../../tests/fixtures/r10-ui-source/menu.ui.json");
        program["version"] = json!("native-player/7");
        program["ui"] = json!({"version":"native-ui-bundle/1","entry":"ui:menu","documents":[{
            "id":"ui:menu","text":text,"sha256":format!("{:x}",Sha256::digest(text.as_bytes())),
            "bindings":[{"node":"menu:start","action":action}]
        }]});
    }
    let (mut program, scene) = fixture();
    attach(&mut program, "input:old");
    attach(
        &mut program["scene_catalog"]["fixture:entry"]["native"],
        "input:old",
    );
    if target_ui {
        attach(
            &mut program["scene_catalog"]["fixture:second"]["native"],
            "input:new",
        );
    }
    program["version"] = json!("native-player/8");
    (program, scene)
}

#[test]
fn player_scenes_ui_worker_cold_delivery_switch_clear_and_restore() {
    for target_ui in [true, false] {
        let (program, scene) = ui_fixture(target_ui);
        let root = std::env::temp_dir().join(format!(
            "r10-ui-scenes-{}-{}-{target_ui}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir(&root).unwrap();
        let mut worker = SimulationRunner::open_with_persistence(
            program,
            scene,
            None,
            None,
            Some(SaveConfiguration {
                root: root.clone(),
                game_id: "fixture:game".into(),
            }),
        )
        .unwrap();
        let initial = worker.take_initial_ui().unwrap();
        assert!(worker.take_initial_ui().is_none());
        assert_eq!(
            initial["ui"]["documents"][0]["bindings"][0]["action"],
            "input:old"
        );
        let frame = step(&mut worker, &[]);
        worker
            .submit_sdk_persistence(&frame.identity.session, "save:0")
            .unwrap();
        let switched = receipt(&mut worker);
        assert_eq!(switched.receipt["status"], "switched");
        let target = switched.ui.unwrap();
        if target_ui {
            assert_eq!(
                target["ui"]["documents"][0]["bindings"][0]["action"],
                "input:new"
            );
            assert!(
                target["program"]["input_actions"]
                    .get("input:old")
                    .is_none()
            );
        } else {
            assert!(target.is_null());
        }
        worker
            .submit_persistence("host:save", "target", false)
            .unwrap();
        let saved = receipt(&mut worker);
        assert_eq!(saved.receipt["status"], "saved");
        assert!(saved.ui.is_none());
        let frame = step(&mut worker, &[json!({"action":"input:new","value":1})]);
        worker
            .submit_sdk_persistence(&frame.identity.session, "save:0")
            .unwrap();
        assert_eq!(receipt(&mut worker).ui.unwrap(), initial);
        worker
            .submit_persistence("host:load", "target", true)
            .unwrap();
        let loaded = receipt(&mut worker);
        assert_eq!(loaded.receipt["status"], "loaded");
        assert_eq!(loaded.ui.unwrap(), target);
        assert_eq!(
            loaded.snapshot.unwrap()["payload"]["activeSceneId"],
            "fixture:second"
        );
        drop(worker);
        std::fs::remove_dir_all(root).unwrap();
    }
}
