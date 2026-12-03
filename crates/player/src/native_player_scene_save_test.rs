use super::*;

#[test]
#[ignore = "requires ordinary exported package, isolated storage and GPU"]
fn exported_scene_save_actor() {
    let package_path = PathBuf::from(std::env::var_os("R10_EXPORTED_SAVE_PACKAGE").unwrap());
    let root = package_path.parent().unwrap();
    let storage = PathBuf::from(std::env::var_os("R10_EXPORTED_SAVE_STORAGE").unwrap());
    let actor = std::env::var("R10_EXPORTED_SAVE_ACTOR").unwrap();
    assert!(matches!(actor.as_str(), "writer" | "reader"));
    let package: crate::package::PlayerPackage =
        serde_json::from_slice(&fs::read(&package_path).unwrap()).unwrap();
    let game = package.project.id.clone();
    let mut worker = SimulationRunner::open_with_persistence(
        package.runtime.native.unwrap(),
        package.scene,
        None,
        None,
        Some(SaveConfiguration {
            root: storage.clone(),
            game_id: game.clone(),
        }),
    )
    .unwrap();
    let initial = worker.take_initial().unwrap();
    assert_eq!(initial["payload"]["activeSceneId"], "fixture:entry");
    let frame = tick(
        &mut worker,
        &[json!({"action":"input:move","value":if actor=="reader" {-1} else {0}})],
    );
    worker
        .submit_sdk_persistence(
            &frame.identity.session,
            &frame.reliable.persistence_requests[0].id,
        )
        .unwrap();
    let entry_receipt = receipt(&mut worker);
    assert_eq!(
        entry_receipt.receipt["cancelled"].as_array().unwrap().len(),
        1
    );
    let saved_view;
    let save_receipt;
    if actor == "writer" {
        assert_eq!(entry_receipt.receipt["status"], "switched");
        tick(&mut worker, &[json!({"action":"input:move","value":2})]);
        tick(&mut worker, &[]);
        let frame = tick(&mut worker, &[]);
        saved_view = frame.snapshot.unwrap();
        assert_eq!(frame.reliable.persistence_requests.len(), 1);
        worker
            .submit_sdk_persistence(
                &frame.identity.session,
                &frame.reliable.persistence_requests[0].id,
            )
            .unwrap();
        save_receipt = receipt(&mut worker).receipt;
        assert_eq!(save_receipt["status"], "saved");
    } else {
        assert_eq!(entry_receipt.receipt["status"], "loaded");
        assert_eq!(entry_receipt.tick, 3);
        saved_view = entry_receipt.snapshot.unwrap();
        save_receipt = entry_receipt.receipt.clone();
    }
    assert_eq!(saved_view["payload"]["activeSceneId"], "fixture:target");
    assert!(!storage.join("cancelled.json").exists());
    let mut renderer = pollster::block_on(crate::Renderer::offscreen(256, 256)).unwrap();
    let items = crate::projection::snapshot::snapshot_render_items(&saved_view).unwrap();
    assert!(
        renderer
            .render(
                &items,
                crate::projection::snapshot::snapshot_camera(&saved_view, 256, 256),
                crate::projection::snapshot::snapshot_scene3d(&saved_view, 256, 256).unwrap(),
                root,
                Some(&storage.join(format!("{actor}.png")))
            )
            .unwrap()
    );
    assert_eq!(
        renderer
            .inspect_scene()
            .resources
            .gpu
            .static_resource_work
            .gpu_uploads,
        1
    );
    let capture = image::open(storage.join(format!("{actor}.png")))
        .unwrap()
        .to_rgba8();
    assert!(
        capture
            .pixels()
            .filter(|p| p.0[2] > 100 && u16::from(p.0[2]) > u16::from(p.0[0]) + 40)
            .count()
            > 100,
        "resource geometry must be visible"
    );
    let mut continuation = Vec::new();
    for expected in 4..=6 {
        let frame = tick(&mut worker, &[]);
        assert_eq!(frame.identity.tick, expected);
        continuation.push(frame.snapshot.unwrap()["payload"].clone());
    }
    worker
        .submit_persistence("audit:checkpoint", &actor, false)
        .unwrap();
    assert_eq!(receipt(&mut worker).receipt["status"], "saved");
    let saved = ai_game_storage::container::execute::<crate::persistence::Context>(
        Some(&storage),
        &game,
        &[json!({"requestId":"audit:read","slot":actor,"operation":"read","tick":6})],
    )
    .unwrap();
    assert_eq!(saved[0]["status"], "loaded");
    let checkpoint: Value =
        serde_json::from_str(saved[0]["data"]["checkpointJson"].as_str().unwrap()).unwrap();
    assert_eq!(checkpoint["tick"], 6);
    assert_eq!(checkpoint["state"]["systems"].as_object().unwrap().len(), 2);
    assert_eq!(checkpoint["state"]["inputs"]["input:move"], 2);
    assert!(
        !checkpoint["state"]["pending_events"]
            .as_array()
            .unwrap()
            .is_empty()
    );
    assert!(
        checkpoint["objects"]
            .as_array()
            .unwrap()
            .contains(&json!("fixture:spawned"))
    );
    assert!(
        checkpoint["state"]["persistence"]["requests"]
            .as_array()
            .unwrap()
            .is_empty()
    );
    worker.close().unwrap();
    fs::write(storage.join(format!("{actor}-result.json")),serde_json::to_vec_pretty(&json!({"status":"PASS","pid":std::process::id(),"checkpoint":checkpoint,"save":saved[0]["data"],"restored":saved_view,"continuation":continuation,"entryReceipt":entry_receipt.receipt,"saveReceipt":save_receipt,"gpuUploads":renderer.inspect_scene().resources.gpu.static_resource_work.gpu_uploads})).unwrap()).unwrap();
}

fn scene_fixture() -> (Value, Value) {
    let (mut entry, scene) = crate::application_execution_tests::tests::fixture();
    let (mut target, mut target_scene) = crate::application_save_tests::tests::fixture();
    target["program"]["persistence"] = json!("native-persistence-mailbox/2");
    target_scene["id"] = json!("fixture:target");
    entry["program"]["persistence"] = json!("native-persistence-mailbox/2");
    entry["program"]["modules"][0]["code"] = json!(
        "exports.movement={onFixedUpdate(ctx){if(ctx.tick===0){if(ctx.readInput('input:move')===-1)ctx.requestLoad('restart');else ctx.requestScene('fixture:checkpoint');ctx.requestSave('cancelled');}}};"
    );
    entry["version"] = json!("native-player/4");
    entry["scene_catalog"] = json!({"fixture:checkpoint":{"native":target,"scene":target_scene}});
    (entry, scene)
}
fn read_slot(root: &std::path::Path, slot: &str) -> Value {
    let r = ai_game_storage::container::execute::<crate::persistence::Context>(
        Some(root),
        "fixture:worker-save",
        &[json!({"requestId":"audit:read","slot":slot,"operation":"read","tick":0})],
    )
    .unwrap();
    assert_eq!(r[0]["status"], "loaded");
    r[0]["data"].clone()
}

#[test]
fn cross_scene_save_new_process_restores_without_scene_travel() {
    const ACTOR: &str = "R10_SCENE_SAVE_ACTOR";
    const ROOT: &str = "R10_SCENE_SAVE_ROOT";
    if let Ok(actor) = std::env::var(ACTOR) {
        let root = PathBuf::from(std::env::var_os(ROOT).unwrap());
        let package: crate::package::PlayerPackage =
            serde_json::from_slice(&fs::read(root.join("player-package.json")).unwrap()).unwrap();
        let program = package.runtime.native.unwrap();
        let scene = package.scene;
        let mut worker = open(program, scene, root.clone());
        let initial = worker.take_initial().unwrap();
        let saved_view;
        if actor == "writer" {
            let frame = tick(&mut worker, &[]);
            worker
                .submit_sdk_persistence(&frame.identity.session, "save:0")
                .unwrap();
            assert_eq!(receipt(&mut worker).receipt["status"], "switched");
            tick(&mut worker, &[json!({"action":"input:move","value":2})]);
            tick(&mut worker, &[]);
            saved_view = tick(&mut worker, &[]).snapshot.unwrap();
            worker
                .submit_persistence("host:save", "restart", false)
                .unwrap();
            assert_eq!(receipt(&mut worker).receipt["status"], "saved");
        } else {
            assert_eq!(actor, "reader");
            assert_ne!(initial["payload"]["activeSceneId"], "fixture:target");
            let frame = tick(&mut worker, &[json!({"action":"input:move","value":-1})]);
            worker
                .submit_sdk_persistence(&frame.identity.session, "save:0")
                .unwrap();
            let loaded = receipt(&mut worker);
            assert_eq!(loaded.receipt["status"], "loaded");
            assert_eq!(loaded.tick, 3);
            assert_eq!(loaded.receipt["cancelled"].as_array().unwrap().len(), 1);
            saved_view = loaded.snapshot.unwrap();
            assert_eq!(saved_view["payload"]["activeSceneId"], "fixture:target");
        }
        let mut views = Vec::new();
        for expected in 4..=6 {
            let frame = tick(&mut worker, &[]);
            assert_eq!(frame.identity.tick, expected);
            views.push(frame.snapshot.unwrap()["payload"].clone());
        }
        worker
            .submit_persistence("host:continued", &actor, false)
            .unwrap();
        assert_eq!(receipt(&mut worker).receipt["status"], "saved");
        worker.close().unwrap();
        fs::write(
            root.join(format!("{actor}-result.json")),
            serde_json::to_vec_pretty(
                &json!({"pid":std::process::id(),"restored":saved_view,"continuation":views}),
            )
            .unwrap(),
        )
        .unwrap();
        return;
    }
    let retained = std::env::var_os("R10_SCENE_SAVE_EVIDENCE_DIR");
    let root = retained.as_ref().map_or_else(directory, |path| {
        let p = PathBuf::from(path).join("cross-process");
        fs::create_dir(&p).unwrap();
        p
    });
    let exe = std::env::current_exe().unwrap();
    let (program, scene) = scene_fixture();
    fs::write(root.join("player-package.json"),serde_json::to_vec_pretty(&json!({
        "schemaVersion":"3.0.0","sdkVersion":"game-sdk/2","kind":"ai-game-studio/player-package","project":{"id":"fixture:worker-save","name":"Cross scene save","version":"1"},"scene":scene,
        "runtime":{"tickRate":60,"manifest":{},"modules":[],"memoryBytes":268435456,"stackBytes":1048576,"native":program}
    })).unwrap()).unwrap();
    let mut pids = Vec::new();
    for actor in ["writer", "reader"] {
        let mut child=ProcessCommand::new(&exe).args(["--exact","execution_host::save_tests::scene_restore_tests::cross_scene_save_new_process_restores_without_scene_travel","--nocapture"]).env(ACTOR,actor).env(ROOT,&root).stdout(Stdio::from(fs::File::create(root.join(format!("{actor}-stdout.txt"))).unwrap())).stderr(Stdio::from(fs::File::create(root.join(format!("{actor}-stderr.txt"))).unwrap())).spawn().unwrap();
        pids.push(child.id());
        let deadline = Instant::now() + Duration::from_secs(15);
        loop {
            if let Some(status) = child.try_wait().unwrap() {
                assert!(status.success(), "{actor}: {}", root.display());
                break;
            }
            if Instant::now() >= deadline {
                let _ = child.kill();
                let _ = child.wait();
                panic!("actor timeout");
            }
            thread::sleep(Duration::from_millis(10));
        }
    }
    assert_ne!(pids[0], pids[1]);
    let read = |actor: &str| {
        serde_json::from_slice::<Value>(
            &fs::read(root.join(format!("{actor}-result.json"))).unwrap(),
        )
        .unwrap()
    };
    let writer = read("writer");
    let reader = read("reader");
    assert_eq!(writer["pid"], pids[0]);
    assert_eq!(reader["pid"], pids[1]);
    assert_eq!(writer["restored"]["payload"], reader["restored"]["payload"]);
    assert_ne!(
        writer["restored"]["sessionId"],
        reader["restored"]["sessionId"]
    );
    assert_eq!(writer["continuation"], reader["continuation"]);
    let expected = read_slot(&root, "writer");
    assert_eq!(expected, read_slot(&root, "reader"));
    assert_eq!(expected["version"], "native-player-save/3");
    assert_eq!(expected["sceneKey"], "fixture:checkpoint");
    let checkpoint: Value =
        serde_json::from_str(expected["checkpointJson"].as_str().unwrap()).unwrap();
    assert_eq!(checkpoint["tick"], 6);
    assert_eq!(checkpoint["state"]["systems"].as_object().unwrap().len(), 2);
    assert_eq!(checkpoint["state"]["inputs"]["input:move"], 2);
    assert!(
        !checkpoint["state"]["pending_events"]
            .as_array()
            .unwrap()
            .is_empty()
    );
    assert!(
        checkpoint["objects"]
            .as_array()
            .unwrap()
            .contains(&json!("fixture:spawned"))
    );
    fs::write(root.join("result.json"),serde_json::to_vec_pretty(&json!({"status":"PASS","writerPid":pids[0],"readerPid":pids[1],"saveVersion":3,"restoredTick":3,"continuedTick":6,"fullCheckpointEqual":true,"presentationEqual":true})).unwrap()).unwrap();
    if retained.is_none() {
        fs::remove_dir_all(root).unwrap();
    }
}

#[test]
fn cross_scene_save_entry_restore_and_invalid_selection_preserve_world() {
    let root = directory();
    let (program, scene) = scene_fixture();
    let mut player = ExecutionOwner::open(&program, &scene).unwrap();
    player
        .save_persistent(&root, "fixture:worker-save", "entry", "host:save")
        .unwrap();
    player.step(&[]).unwrap();
    let origin = player.session_identity().to_owned();
    player
        .dispatch_persistence(
            None,
            "fixture:worker-save",
            &origin,
            "save:0",
            &program,
            &scene,
        )
        .unwrap();
    player
        .step(&[json!({"action":"input:move","value":2})])
        .unwrap();
    player
        .save_persistent(&root, "fixture:worker-save", "target", "host:save")
        .unwrap();
    let (active, source) = player.active_source();
    let loaded = player
        .load_persistent(
            &root,
            "fixture:worker-save",
            "entry",
            "host:load",
            &active,
            &source,
        )
        .unwrap();
    assert_eq!(loaded["status"], "loaded");
    assert_eq!(player.tick(), 0);
    assert_eq!(
        player.visual.snapshot(player.source())["payload"]["activeSceneId"],
        scene["id"]
    );
    player.step(&[]).unwrap();
    let (active, source) = player.active_source();
    let loaded = player
        .load_persistent(
            &root,
            "fixture:worker-save",
            "target",
            "host:load",
            &active,
            &source,
        )
        .unwrap();
    assert_eq!(loaded["status"], "loaded");
    assert_eq!(loaded["cancelled"].as_array().unwrap().len(), 2);
    let valid = read_slot(&root, "target");
    for case in 0..5 {
        let mut bad = valid.clone();
        match case {
            0 => bad["sceneKey"] = json!("fixture:unknown"),
            1 => bad["sceneKey"] = json!(12),
            2 => bad["sourceRevision"] = json!("0".repeat(64)),
            3 => bad["sceneId"] = json!("fixture:other"),
            _ => {
                let mut checkpoint: Value =
                    serde_json::from_str(bad["checkpointJson"].as_str().unwrap()).unwrap();
                checkpoint["execution_revision"] = json!("0".repeat(64));
                bad["checkpointJson"] = json!(checkpoint.to_string());
            }
        }
        ai_game_storage::container::execute::<crate::persistence::Context>(Some(&root),"fixture:worker-save",&[json!({"requestId":"fixture:write","operation":"write","slot":"bad","tick":0,"dataVersion":3,"data":bad})]).unwrap();
        let bytes = fs::read(root.join("bad.json")).unwrap();
        let before = player.visual.snapshot(player.source());
        let (active, source) = player.active_source();
        assert!(
            player
                .load_persistent(
                    &root,
                    "fixture:worker-save",
                    "bad",
                    "host:load",
                    &active,
                    &source
                )
                .is_err(),
            "accepted case {case}"
        );
        assert_eq!(player.visual.snapshot(player.source()), before);
        assert_eq!(fs::read(root.join("bad.json")).unwrap(), bytes);
    }
    let mut changed = program.clone();
    changed["program"]["seed"] = json!(99);
    let mut newer = ExecutionOwner::open(&changed, &scene).unwrap();
    let before = newer.visual.snapshot(newer.source());
    assert_eq!(
        newer
            .load_persistent(
                &root,
                "fixture:worker-save",
                "target",
                "host:load",
                &changed,
                &scene
            )
            .unwrap_err(),
        "NATIVE_SAVE_REVISION_CONFLICT"
    );
    assert_eq!(newer.visual.snapshot(newer.source()), before);
    fs::remove_dir_all(root).unwrap();
}
