use super::*;
#[path = "native_player_worker_recovery_test.rs"]
mod recovery_tests;
#[path = "native_player_scene_save_test.rs"]
mod scene_restore_tests;
use std::{
    fs,
    process::{Command as ProcessCommand, Stdio},
    time::{Duration, Instant},
};

#[test]
fn commit_ledger_matches_real_worker_without_changing_authority() {
    let (program, scene) = crate::application_save_tests::tests::fixture();
    let ledger = crate::commit_ledger::Shared::new();
    let mut observed = SimulationRunner::open_with_commit_ledger(
        program.clone(),
        scene.clone(),
        None,
        None,
        None,
        None,
        false,
        false,
        false,
        Some(ledger.clone()),
    )
    .unwrap();
    let mut ordinary = SimulationRunner::open(program, scene).unwrap();
    assert_eq!(ledger.frontier(), 0);
    assert_eq!(
        observed.take_initial().unwrap()["payload"],
        ordinary.take_initial().unwrap()["payload"]
    );
    for expected in 1..=16 {
        let inputs = [json!({"action":"input:move","value":2})];
        let a = tick(&mut observed, &inputs);
        let b = tick(&mut ordinary, &inputs);
        assert_eq!(a.identity.tick, expected);
        assert_eq!(a.identity.tick, b.identity.tick);
        assert_eq!(
            a.snapshot.as_ref().map(|s| &s["payload"]),
            b.snapshot.as_ref().map(|s| &s["payload"])
        );
        assert_eq!(ledger.frontier(), expected);
    }
    observed.close().unwrap();
    ordinary.close().unwrap();
    assert!(observed.is_finished() && ordinary.is_finished());
    let report = ledger.report();
    assert_eq!(report["status"], "MEASURED");
    assert_eq!(report["clock"]["version"], "native-player-commit-clock/1");
    let mut previous = report["clock"]["boundAtNs"]
        .as_str()
        .unwrap()
        .parse::<u128>()
        .unwrap();
    assert_eq!(report["beforeTick"], 0);
    assert_eq!(report["afterTick"], 16);
    assert_eq!(report["commits"].as_array().unwrap().len(), 16);
    for (i, row) in report["commits"].as_array().unwrap().iter().enumerate() {
        assert_eq!(row["tick"], i + 1);
        assert!(row["simulationMs"].as_f64().unwrap() >= 0.);
        let completed = row["completedAtNs"]
            .as_str()
            .unwrap()
            .parse::<u128>()
            .unwrap();
        assert!(completed >= previous);
        previous = completed;
    }
    assert!(
        previous
            > report["clock"]["boundAtNs"]
                .as_str()
                .unwrap()
                .parse::<u128>()
                .unwrap()
    );
    assert_eq!(ledger.report(), report); // Reading the report does not advance its clock or frontier.
}

// Both actors execute this same test binary in distinct processes. The reader
// receives only a storage path, never the writer's checkpoint in memory.
#[test]
fn execution_host_save_cross_process() {
    const ACTOR: &str = "R10_PLAYER_SAVE_ACTOR";
    const ROOT: &str = "R10_PLAYER_SAVE_ACTOR_ROOT";
    if let Ok(actor) = std::env::var(ACTOR) {
        assert!(matches!(actor.as_str(), "writer" | "reader"));
        let root = PathBuf::from(std::env::var_os(ROOT).unwrap());
        let (program, scene) = crate::application_save_tests::tests::fixture();
        let mut worker = open(program, scene, root.clone());
        let initial = worker.take_initial().unwrap();
        let saved_view;
        if actor == "writer" {
            tick(&mut worker, &[json!({"action":"input:move","value":2})]);
            tick(&mut worker, &[]);
            saved_view = tick(&mut worker, &[]).snapshot.unwrap();
            worker
                .submit_persistence("save:restart", "restart", false)
                .unwrap();
            let saved = receipt(&mut worker);
            assert_eq!(saved.receipt["status"], "saved");
            assert_eq!(saved.tick, 3);
        } else {
            worker
                .submit_persistence("load:restart", "restart", true)
                .unwrap();
            let loaded = receipt(&mut worker);
            assert_eq!(loaded.receipt["status"], "loaded");
            assert_eq!(loaded.tick, 3);
            saved_view = loaded.snapshot.unwrap();
            assert_ne!(initial["sessionId"], saved_view["sessionId"]);
        }
        let mut views = Vec::new();
        for expected in 4..=6 {
            let frame = tick(&mut worker, &[]);
            assert_eq!(frame.identity.tick, expected);
            views.push(frame.snapshot.unwrap()["payload"].clone());
        }
        worker
            .submit_persistence("save:continued", &actor, false)
            .unwrap();
        let saved = receipt(&mut worker);
        assert_eq!(saved.receipt["status"], "saved");
        assert_eq!(saved.tick, 6);
        worker.close().unwrap();
        assert!(worker.is_finished());
        fs::write(
            root.join(format!("{actor}-result.json")),
            serde_json::to_vec(&json!({
                "pid":std::process::id(),"tick":6,"restored":saved_view,"continuation":views
            }))
            .unwrap(),
        )
        .unwrap();
        return;
    }
    let retained = std::env::var_os("R10_PLAYER_SAVE_EVIDENCE_DIR");
    let root = retained.as_ref().map_or_else(directory, |p| {
        let p = PathBuf::from(p).join("cross-process");
        fs::create_dir(&p).unwrap();
        p
    });
    let executable = std::env::current_exe().unwrap();
    let mut process_ids = Vec::new();
    for actor in ["writer", "reader"] {
        let mut child = ProcessCommand::new(&executable)
            .args([
                "--exact",
                "execution_host::save_tests::execution_host_save_cross_process",
                "--nocapture",
            ])
            .env(ACTOR, actor)
            .env(ROOT, &root)
            .stdout(Stdio::from(
                fs::File::create(root.join(format!("{actor}-stdout.txt"))).unwrap(),
            ))
            .stderr(Stdio::from(
                fs::File::create(root.join(format!("{actor}-stderr.txt"))).unwrap(),
            ))
            .spawn()
            .unwrap();
        process_ids.push(child.id());
        let deadline = Instant::now() + Duration::from_secs(15);
        loop {
            if let Some(status) = child.try_wait().unwrap() {
                assert!(status.success(), "{actor} failed: see {}", root.display());
                break;
            }
            if Instant::now() >= deadline {
                let _ = child.kill();
                let _ = child.wait();
                panic!("{actor} did not terminate: {}", root.display());
            }
            thread::sleep(Duration::from_millis(10));
        }
    }
    assert_ne!(process_ids[0], process_ids[1]);
    let read = |name: &str| -> Value {
        serde_json::from_slice(&fs::read(root.join(name)).unwrap()).unwrap()
    };
    let writer = read("writer-result.json");
    let reader = read("reader-result.json");
    assert_eq!(writer["pid"], process_ids[0]);
    assert_eq!(reader["pid"], process_ids[1]);
    assert_ne!(writer["pid"], std::process::id());
    assert_ne!(reader["pid"], std::process::id());
    assert_ne!(
        writer["restored"]["sessionId"],
        reader["restored"]["sessionId"]
    );
    assert_eq!(writer["restored"]["payload"], reader["restored"]["payload"]);
    assert_eq!(writer["continuation"], reader["continuation"]);
    let checkpoint = |slot: &str| -> Value {
        let result = ai_game_storage::container::execute::<crate::persistence::Context>(
            Some(&root),
            "fixture:worker-save",
            &[json!({"requestId":"audit:read","slot":slot,"operation":"read","tick":6})],
        )
        .unwrap();
        assert_eq!(result[0]["status"], "loaded");
        serde_json::from_str(result[0]["data"]["checkpointJson"].as_str().unwrap()).unwrap()
    };
    let expected = checkpoint("writer");
    assert_eq!(expected, checkpoint("reader"));
    assert_eq!(expected["tick"], 6);
    assert_eq!(expected["state"]["inputs"]["input:move"], 2);
    assert_eq!(expected["state"]["systems"].as_object().unwrap().len(), 2);
    assert!(
        !expected["state"]["pending_events"]
            .as_array()
            .unwrap()
            .is_empty()
    );
    assert!(
        expected["objects"]
            .as_array()
            .unwrap()
            .contains(&json!("fixture:spawned"))
    );
    fs::write(
        root.join("result.json"),
        serde_json::to_vec_pretty(&json!({
            "status":"PASS","writerPid":process_ids[0],"readerPid":process_ids[1],
            "savedTick":3,"continuedTick":6,"fullCheckpointEqual":true,
            "presentationEqual":true,"qualification":"NOT_RUN",
            "scope":"Rust Player Worker processes; no window or game SDK dispatch"
        }))
        .unwrap(),
    )
    .unwrap();
    if retained.is_none() {
        fs::remove_dir_all(root).unwrap();
    }
}

fn directory() -> PathBuf {
    let root = std::env::temp_dir().join(format!(
        "native-player-worker-save-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    fs::create_dir_all(&root).unwrap();
    root
}
fn tick(worker: &mut SimulationRunner, inputs: &[Value]) -> CommittedFrame {
    worker.submit(inputs).unwrap();
    let deadline = Instant::now() + Duration::from_secs(3);
    loop {
        if let Some(frame) = worker.poll().unwrap() {
            return frame;
        }
        assert!(Instant::now() < deadline);
        thread::yield_now();
    }
}
fn receipt(worker: &mut SimulationRunner) -> PersistenceReceipt {
    let deadline = Instant::now() + Duration::from_secs(3);
    loop {
        if let Some(value) = worker.poll_persistence().unwrap() {
            return value;
        }
        assert!(Instant::now() < deadline);
        thread::yield_now();
    }
}
fn open(program: Value, scene: Value, root: PathBuf) -> SimulationRunner {
    SimulationRunner::open_with_persistence(
        program,
        scene,
        None,
        None,
        Some(SaveConfiguration {
            root,
            game_id: "fixture:worker-save".into(),
        }),
    )
    .unwrap()
}

#[test]
fn execution_host_save_restores_and_separates_receipts() {
    let (program, scene) = crate::application_execution_tests::tests::fixture();
    let root = directory();
    let mut worker = open(program.clone(), scene.clone(), root.clone());
    let original = tick(&mut worker, &[json!({"action":"input:move","value":2})]);
    worker
        .submit_persistence("save:one", "slot", false)
        .unwrap();
    assert!(worker.poll().unwrap().is_none());
    assert_eq!(worker.submit(&[]).unwrap_err(), "NATIVE_WORKER_BUSY");
    let saved = receipt(&mut worker);
    assert_eq!(saved.tick, 1);
    assert_eq!(saved.receipt["status"], "saved");
    assert!(saved.snapshot.is_none());
    assert!(worker.poll_persistence().unwrap().is_none());
    tick(&mut worker, &[]);
    worker.submit_persistence("load:one", "slot", true).unwrap();
    let loaded = receipt(&mut worker);
    assert_eq!(loaded.tick, 1);
    assert_eq!(loaded.receipt["status"], "loaded");
    assert_eq!(
        loaded.snapshot.as_ref().unwrap()["payload"],
        original.snapshot.as_ref().unwrap()["payload"]
    );
    assert_ne!(
        loaded.snapshot.as_ref().unwrap()["sessionId"],
        original.snapshot.as_ref().unwrap()["sessionId"]
    );
    let continued = tick(&mut worker, &[]);
    let mut reference = ExecutionOwner::open(&program, &scene).unwrap();
    reference
        .step(&[json!({"action":"input:move","value":2})])
        .unwrap();
    reference.step(&[]).unwrap();
    assert_eq!(continued.identity.tick, 2);
    assert_eq!(
        continued.snapshot.unwrap()["payload"],
        reference.visual.snapshot(reference.source())["payload"]
    );
    fs::write(root.join("slot.json"), "{").unwrap();
    worker.submit_persistence("load:bad", "slot", true).unwrap();
    let failed = receipt(&mut worker);
    assert_eq!(failed.receipt["status"], "failed");
    assert_eq!(failed.receipt["code"], "SAVE_CORRUPT");
    assert_eq!(failed.tick, 2);
    assert!(failed.snapshot.is_none());
    assert_eq!(tick(&mut worker, &[]).identity.tick, 3);
    worker.close().unwrap();
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn execution_host_save_updates_cancellation_target() {
    let (mut program, scene) = crate::application_execution_tests::tests::fixture();
    program["program"]["modules"][0]["code"] =
        json!("exports.movement={onFixedUpdate(ctx){if(ctx.tick===1)for(;;){}}};");
    let root = directory();
    let mut worker = open(program, scene, root.clone());
    tick(&mut worker, &[]);
    worker
        .submit_persistence("save:one", "slot", false)
        .unwrap();
    assert_eq!(receipt(&mut worker).receipt["status"], "saved");
    worker.submit_persistence("load:one", "slot", true).unwrap();
    assert_eq!(receipt(&mut worker).receipt["status"], "loaded");
    worker.submit(&[]).unwrap();
    thread::sleep(Duration::from_millis(30));
    let started = Instant::now();
    worker.request_cancel();
    assert!(started.elapsed() < Duration::from_millis(100));
    let deadline = Instant::now() + Duration::from_millis(500);
    while !worker.is_finished() {
        assert!(
            Instant::now() < deadline,
            "replacement VM must receive cancellation"
        );
        thread::yield_now();
    }
    let error = worker.poll().err().unwrap();
    assert!(error.contains("SDK_EXECUTION_CANCELLED"), "{error}");
    worker.close().unwrap();
    // A close recorded before handle replacement must also cancel the new VM.
    let (program, scene) = crate::application_execution_tests::tests::fixture();
    let a = ExecutionOwner::open(&program, &scene).unwrap();
    let b = ExecutionOwner::open(&program, &scene).unwrap();
    let cancellation = Cancellation {
        requested: AtomicBool::new(false),
        current: Mutex::new(a.cancellation_handle()),
    };
    cancellation.cancel();
    cancellation.replace(b.cancellation_handle());
    assert!(b.cancellation_handle().is_cancelled());
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn execution_host_save_failure_is_nonterminal() {
    let (program, scene) = crate::application_execution_tests::tests::fixture();
    let mut worker = SimulationRunner::open(program, scene).unwrap();
    assert_eq!(
        worker
            .submit_persistence("bad", "../escape", false)
            .unwrap_err(),
        "SAVE_REQUEST_INVALID"
    );
    assert!(!worker.in_flight());
    worker
        .submit_persistence("save:one", "slot", false)
        .unwrap();
    let result = receipt(&mut worker);
    assert_eq!(result.receipt["requestId"], "save:one");
    assert_eq!(result.receipt["code"], "NATIVE_SAVE_NOT_CONFIGURED");
    assert_eq!(result.tick, 0);
    assert!(result.snapshot.is_none());
    assert_eq!(tick(&mut worker, &[]).identity.tick, 1);
    worker.close().unwrap();
}

fn sdk_fixture(code: &str) -> (Value, Value) {
    let (mut program, scene) = crate::application_execution_tests::tests::fixture();
    program["program"]["persistence"] = json!("native-persistence-mailbox/1");
    program["program"]["modules"][0]["code"] = json!(code);
    (program, scene)
}

const SDK_CODE: &str = r#"exports.movement={onFixedUpdate(ctx){
        if(ctx.tick===0){ctx.setState({save:ctx.requestSave('campaign'),other:ctx.requestSave('other')});}
        else if(ctx.tick===1){
          const s=ctx.getState();const a=ctx.takePersistenceResult(s.save);const b=ctx.takePersistenceResult(s.other);
          if(a?.outcome.status!=='saved')throw Error('save result missing');
          ctx.setState({saved:a.outcome.status,other:b?.outcome.code||'pending'});
          if(ctx.readInput('input:move')===1)ctx.requestLoad('campaign');
        }
    }};"#;

#[test]
fn execution_host_sdk_persistence_dispatch() {
    if let Some(root) = std::env::var_os("R10_PLAYER_SDK_READER") {
        let root = PathBuf::from(root);
        let (program, scene) = sdk_fixture(SDK_CODE);
        let mut worker = open(program, scene, root.clone());
        worker
            .submit_persistence("reader:load", "campaign", true)
            .unwrap();
        assert_eq!(receipt(&mut worker).receipt["status"], "loaded");
        let frame = tick(&mut worker, &[json!({"action":"input:move","value":0})]);
        assert_eq!(frame.identity.tick, 2);
        assert!(frame.reliable.persistence_requests.is_empty());
        worker
            .submit_persistence("reader:audit", "reader-audit", false)
            .unwrap();
        assert_eq!(receipt(&mut worker).receipt["status"], "saved");
        worker.close().unwrap();
        fs::write(
            root.join("reader-result.json"),
            serde_json::to_vec(&json!({"pid":std::process::id(),"tick":2})).unwrap(),
        )
        .unwrap();
        return;
    }
    let retained = std::env::var_os("R10_PLAYER_SAVE_EVIDENCE_DIR");
    let root = retained.as_ref().map_or_else(directory, |p| {
        let p = PathBuf::from(p).join("sdk-dispatch");
        fs::create_dir(&p).unwrap();
        p
    });
    let (program, scene) = sdk_fixture(SDK_CODE);
    let mut worker = open(program, scene, root.clone());
    let first = tick(&mut worker, &[]);
    assert_eq!(first.reliable.persistence_requests.len(), 2);
    assert!(first.reliable.persistence_inputs.is_empty());
    worker
        .submit_sdk_persistence(&first.identity.session, "save:0")
        .unwrap();
    let saved = receipt(&mut worker);
    assert_eq!(saved.receipt["status"], "saved");
    assert_eq!(saved.tick, 1);
    let bytes = fs::read(root.join("campaign.json")).unwrap();
    worker
        .submit_sdk_persistence(&first.identity.session, "save:0")
        .unwrap();
    assert_eq!(receipt(&mut worker).receipt, saved.receipt);
    assert_eq!(fs::read(root.join("campaign.json")).unwrap(), bytes);
    let second = tick(&mut worker, &[json!({"action":"input:move","value":1})]);
    assert_eq!(second.reliable.persistence_inputs.len(), 1);
    assert_eq!(second.reliable.persistence_inputs[0].id, "save:0");
    assert_eq!(
        second
            .reliable
            .persistence_requests
            .iter()
            .map(|r| r.id.as_str())
            .collect::<Vec<_>>(),
        vec!["save:1", "save:2"]
    );
    worker
        .submit_sdk_persistence(&first.identity.session, "save:2")
        .unwrap();
    let loaded = receipt(&mut worker);
    assert_eq!(loaded.receipt["status"], "loaded");
    assert_eq!(loaded.tick, 1);
    assert_eq!(loaded.receipt["cancelled"][0]["requestId"], "save:1");
    assert_eq!(
        loaded.receipt["cancelled"][0]["code"],
        "NATIVE_SAVE_SCENE_REPLACED"
    );
    assert_ne!(
        loaded.snapshot.as_ref().unwrap()["sessionId"],
        first.identity.session.as_str()
    );
    let resumed = tick(&mut worker, &[json!({"action":"input:move","value":0})]);
    assert_eq!(resumed.identity.tick, 2);
    assert!(resumed.reliable.persistence_requests.is_empty());
    assert!(resumed.reliable.persistence_inputs.is_empty());
    assert_eq!(resumed.identity.session, loaded.identity.session);
    worker
        .submit_persistence("audit:save", "audit", false)
        .unwrap();
    assert_eq!(receipt(&mut worker).receipt["status"], "saved");
    let envelope: Value =
        serde_json::from_slice(&fs::read(root.join("audit.json")).unwrap()).unwrap();
    let data: Value = serde_json::from_str(envelope["payload"].as_str().unwrap()).unwrap();
    assert_eq!(data["version"], "native-player-save/2");
    let checkpoint: Value = serde_json::from_str(data["checkpointJson"].as_str().unwrap()).unwrap();
    assert_eq!(
        checkpoint["state"]["systems"]["fixture:movement"]["other"],
        "NATIVE_SAVE_RESTORE_CANCELLED"
    );
    worker
        .submit_sdk_persistence(&first.identity.session, "save:2")
        .unwrap();
    let retried = receipt(&mut worker);
    assert_eq!(retried.receipt, loaded.receipt);
    assert!(retried.snapshot.is_none());
    assert_eq!(retried.tick, 2);
    worker
        .submit_sdk_persistence(&first.identity.session, "save:1")
        .unwrap();
    assert_eq!(
        receipt(&mut worker).receipt["code"],
        "NATIVE_SAVE_SCENE_REPLACED"
    );
    worker
        .submit_sdk_persistence(&first.identity.session, "save:99")
        .unwrap();
    assert_eq!(
        receipt(&mut worker).receipt["code"],
        "NATIVE_SAVE_SESSION_CONFLICT"
    );
    assert!(!root.join("other.json").exists());
    assert_eq!(fs::read(root.join("campaign.json")).unwrap(), bytes);
    worker.close().unwrap();
    let mut child = ProcessCommand::new(std::env::current_exe().unwrap())
        .args([
            "--exact",
            "execution_host::save_tests::execution_host_sdk_persistence_dispatch",
            "--nocapture",
        ])
        .env("R10_PLAYER_SDK_READER", &root)
        .stdout(Stdio::from(
            fs::File::create(root.join("reader-stdout.txt")).unwrap(),
        ))
        .stderr(Stdio::from(
            fs::File::create(root.join("reader-stderr.txt")).unwrap(),
        ))
        .spawn()
        .unwrap();
    let pid = child.id();
    assert_ne!(pid, std::process::id());
    let deadline = Instant::now() + Duration::from_secs(15);
    loop {
        if let Some(status) = child.try_wait().unwrap() {
            assert!(status.success(), "SDK reader failed: {}", root.display());
            break;
        }
        if Instant::now() >= deadline {
            let _ = child.kill();
            let _ = child.wait();
            panic!("SDK reader timeout");
        }
        thread::sleep(Duration::from_millis(10));
    }
    let reader_result: Value =
        serde_json::from_slice(&fs::read(root.join("reader-result.json")).unwrap()).unwrap();
    assert_eq!(reader_result["pid"], pid);
    let reader_envelope: Value =
        serde_json::from_slice(&fs::read(root.join("reader-audit.json")).unwrap()).unwrap();
    let reader_data: Value =
        serde_json::from_str(reader_envelope["payload"].as_str().unwrap()).unwrap();
    let reader_checkpoint: Value =
        serde_json::from_str(reader_data["checkpointJson"].as_str().unwrap()).unwrap();
    assert_eq!(reader_checkpoint, checkpoint);
    assert_eq!(fs::read(root.join("campaign.json")).unwrap(), bytes);
    assert!(!root.join("other.json").exists());
    fs::write(root.join("result.json"),serde_json::to_vec_pretty(&json!({"status":"PASS","qualification":"NOT_RUN","saved":saved.receipt,"loaded":loaded.receipt,"restoredTick":resumed.identity.tick,"noOldWrite":true,"auditCheckpoint":checkpoint,"readerPid":pid,"writerPid":std::process::id(),"crossProcessCheckpointEqual":true})).unwrap()).unwrap();
    if retained.is_none() {
        fs::remove_dir_all(root).unwrap();
    }
}

#[test]
fn execution_host_sdk_persistence_failures() {
    for (operation, expected, configured) in [
        ("requestSave", "NATIVE_SAVE_NOT_CONFIGURED", false),
        ("requestLoad", "SAVE_CORRUPT", true),
    ] {
        let root = directory();
        fs::write(root.join("campaign.json"), "{").unwrap();
        let code = format!(
            "exports.movement={{onFixedUpdate(ctx){{if(ctx.tick===0)ctx.setState(ctx.{operation}('campaign'));else if(ctx.tick===1){{const r=ctx.takePersistenceResult(ctx.getState());if(r?.outcome.code!=='{expected}')throw Error('wrong failure');}}}}}};"
        );
        let (program, scene) = sdk_fixture(&code);
        let mut worker = if configured {
            open(program, scene, root.clone())
        } else {
            SimulationRunner::open(program, scene).unwrap()
        };
        let first = tick(&mut worker, &[]);
        worker
            .submit_sdk_persistence(&first.identity.session, "save:0")
            .unwrap();
        let failed = receipt(&mut worker);
        assert_eq!(failed.receipt["code"], expected);
        assert!(failed.snapshot.is_none());
        let next = tick(&mut worker, &[]);
        assert_eq!(next.identity.tick, 2);
        assert_eq!(next.reliable.persistence_inputs.len(), 1);
        assert!(next.reliable.persistence_requests.is_empty());
        assert_eq!(fs::read(root.join("campaign.json")).unwrap(), b"{");
        worker.close().unwrap();
        fs::remove_dir_all(root).unwrap();
    }
    let root = directory();
    let (program, scene) = sdk_fixture(
        "exports.movement={onFixedUpdate(ctx){ctx.requestSave('campaign');throw Error('abort');}};",
    );
    let mut worker = open(program, scene, root.clone());
    worker.submit(&[]).unwrap();
    let deadline = Instant::now() + Duration::from_secs(3);
    loop {
        match worker.poll() {
            Err(error) => {
                assert!(error.contains("SDK_SYSTEM_FAILED"));
                break;
            }
            Ok(None) => assert!(Instant::now() < deadline),
            Ok(Some(_)) => panic!("failed Tick cannot publish requests"),
        }
        thread::yield_now();
    }
    assert!(!root.join("campaign.json").exists());
    worker.close().unwrap();
    fs::remove_dir_all(root).unwrap();
}
