use super::*;

fn fail_tick(worker: &mut SimulationRunner, input: f64, code: &str) {
    worker
        .submit(&[json!({"action":"input:move","value":input})])
        .unwrap();
    let deadline = Instant::now() + Duration::from_secs(3);
    loop {
        match worker.poll() {
            Err(error) => {
                assert!(error.contains(code), "{error}");
                break;
            }
            Ok(None) => assert!(Instant::now() < deadline),
            Ok(Some(_)) => panic!("failed Tick cannot commit"),
        }
        thread::yield_now();
    }
    assert!(!worker.in_flight());
}

#[test]
fn worker_recovery_retains_failed_world_until_valid_host_load() {
    let (mut program, scene) = crate::application_save_tests::tests::fixture();
    let code = program["program"]["modules"][0]["code"]
        .as_str()
        .unwrap()
        .to_owned();
    program["program"]["modules"][0]["code"] = json!(code.replace(
        "const n=ctx.readInput('input:move')||0;",
        "const n=ctx.readInput('input:move')||0;if(n===-1)throw Error('injected script failure');"
    ));
    let root = directory();
    let mut worker = open(program.clone(), scene.clone(), root.clone());
    let session = worker.take_initial().unwrap()["sessionId"]
        .as_str()
        .unwrap()
        .to_owned();
    let mut control = crate::ExecutionOwner::open(&program, &scene).unwrap();
    let original = tick(&mut worker, &[json!({"action":"input:move","value":2})]);
    control
        .step(&[json!({"action":"input:move","value":2})])
        .unwrap();
    fail_tick(&mut worker, -1., "SDK_SYSTEM_FAILED");
    assert!(!worker.is_finished());
    fail_tick(&mut worker, 3., "SDK_SESSION_FAILED");
    worker.submit_sdk_persistence(&session, "save:0").unwrap();
    assert_eq!(receipt(&mut worker).receipt["code"], "SDK_SESSION_FAILED");
    assert_eq!(fs::read_dir(&root).unwrap().count(), 0);
    worker
        .submit_persistence("host:save", "recovery", false)
        .unwrap();
    let saved = receipt(&mut worker);
    assert_eq!(saved.receipt["status"], "saved");
    assert_eq!(saved.tick, 1);
    let bytes = fs::read(root.join("recovery.json")).unwrap();
    for (slot, status) in [("missing", "missing"), ("broken", "failed")] {
        if slot == "broken" {
            fs::write(root.join("broken.json"), "{").unwrap();
        }
        worker
            .submit_persistence("host:invalid", slot, true)
            .unwrap();
        let rejected = receipt(&mut worker);
        assert_eq!(rejected.receipt["status"], status);
        assert_eq!(rejected.tick, 1);
        assert!(rejected.snapshot.is_none());
        fail_tick(&mut worker, 3., "SDK_SESSION_FAILED");
        assert_eq!(fs::read(root.join("recovery.json")).unwrap(), bytes);
    }
    worker
        .submit_persistence("host:load", "recovery", true)
        .unwrap();
    let loaded = receipt(&mut worker);
    assert_eq!(loaded.receipt["status"], "loaded");
    let restored = loaded.snapshot.unwrap();
    let prior = original.snapshot.unwrap();
    assert_ne!(restored["sessionId"], prior["sessionId"]);
    assert_eq!(restored["payload"], prior["payload"]);
    for _ in 0..3 {
        let inputs = [json!({"action":"input:move","value":3})];
        let actual = tick(&mut worker, &inputs);
        control.step(&inputs).unwrap();
        assert_eq!(actual.identity.tick, control.tick());
        assert_eq!(
            actual.snapshot.unwrap()["payload"],
            control.visual.snapshot(control.source())["payload"]
        );
    }
    worker
        .submit_persistence("host:continued", "continued", false)
        .unwrap();
    assert_eq!(receipt(&mut worker).receipt["status"], "saved");
    control
        .save_persistent(&root, "fixture:worker-save", "control", "host:control")
        .unwrap();
    let checkpoint = |slot| {
        let result = ai_game_storage::container::execute::<crate::persistence::Context>(
            Some(&root),
            "fixture:worker-save",
            &[json!({"requestId":"host:read","slot":slot,"operation":"read","tick":4})],
        )
        .unwrap();
        assert_eq!(result[0]["status"], "loaded");
        result[0]["data"]["checkpointJson"].clone()
    };
    assert_eq!(checkpoint("continued"), checkpoint("control"));
    worker.close().unwrap();
    assert!(worker.is_finished());
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn worker_recovery_failed_owner_remains_cancellable() {
    let (mut program, scene) = crate::application_execution_tests::tests::fixture();
    program["program"]["modules"][0]["code"] =
        json!("exports.movement={onFixedUpdate(){throw Error('fail')}};");
    let root = directory();
    let mut worker = open(program, scene, root.clone());
    fail_tick(&mut worker, 0., "SDK_SYSTEM_FAILED");
    worker.request_cancel();
    let deadline = Instant::now() + Duration::from_secs(3);
    while !worker.is_finished() {
        assert!(Instant::now() < deadline);
        thread::yield_now();
    }
    assert_eq!(worker.submit(&[]).unwrap_err(), "NATIVE_WORKER_CLOSED");
    worker.close().unwrap();
    fs::remove_dir_all(root).unwrap();
}
