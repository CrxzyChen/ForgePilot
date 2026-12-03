//! The ordinary exported R13 package through the actual thread-owned Player.
//! External fixture admission is explicit: a normal test run must not claim it.

use crate::execution_host::{SaveConfiguration, SimulationRunner};
use ai_game_presentation::frame::{CommittedFrame, PersistenceReceipt};

use serde_json::{Value, json};
use std::{
    fs,
    path::{Path, PathBuf},
    time::{Duration, Instant},
};

fn tick(worker: &mut SimulationRunner, inputs: &[Value]) -> CommittedFrame {
    worker.submit(inputs).unwrap();
    let deadline = Instant::now() + Duration::from_secs(5);
    loop {
        if let Some(frame) = worker.poll().unwrap() {
            return frame;
        }
        assert!(Instant::now() < deadline, "ordinary Player Tick timed out");
        std::thread::sleep(Duration::from_millis(1));
    }
}
fn receipt(worker: &mut SimulationRunner) -> PersistenceReceipt {
    let deadline = Instant::now() + Duration::from_secs(5);
    loop {
        if let Some(value) = worker.poll_persistence().unwrap() {
            return value;
        }
        assert!(
            Instant::now() < deadline,
            "ordinary Player persistence timed out"
        );
        std::thread::sleep(Duration::from_millis(1));
    }
}
fn worker(program: &Value, scene: &Value, root: &Path) -> SimulationRunner {
    SimulationRunner::open_with_persistence(
        program.clone(),
        scene.clone(),
        None,
        None,
        Some(SaveConfiguration {
            root: root.to_owned(),
            game_id: "fixture:r13-player".into(),
        }),
    )
    .unwrap()
}
fn switch(worker: &mut SimulationRunner, target: usize) -> PersistenceReceipt {
    let frame = tick(
        worker,
        &[
            json!({"action":"fixture:command","value":3}),
            json!({"action":"fixture:scene","value":target}),
        ],
    );
    assert_eq!(frame.reliable.persistence_requests.len(), 1);
    let session = frame.identity.session;
    let request = &frame.reliable.persistence_requests[0].id;
    worker.submit_sdk_persistence(&session, request).unwrap();
    let value = receipt(worker);
    assert_eq!(value.receipt["status"], "switched");
    assert_eq!(value.tick, 0);
    assert_eq!(
        value.snapshot.as_ref().unwrap()["payload"]["activeSceneId"],
        format!("fixture:scene-{target}")
    );
    // An old semantic request cannot be re-dispatched in the replacement world.
    worker
        .submit_sdk_persistence(&session, "save:stale-r13")
        .unwrap();
    let stale = receipt(worker);
    assert_eq!(stale.receipt["status"], "failed");
    assert_eq!(stale.receipt["code"], "NATIVE_SAVE_SESSION_CONFLICT");
    value
}
fn save(worker: &mut SimulationRunner, slot: &str, load: bool) -> PersistenceReceipt {
    worker.submit_persistence("host:r13", slot, load).unwrap();
    let value = receipt(worker);
    assert_eq!(
        value.receipt["status"],
        if load { "loaded" } else { "saved" }
    );
    value
}
fn stored(root: &Path, slot: &str) -> Value {
    let envelope: Value =
        serde_json::from_slice(&fs::read(root.join(format!("{slot}.json"))).unwrap()).unwrap();
    serde_json::from_str(envelope["payload"].as_str().unwrap()).unwrap()
}
fn continue_ticks(worker: &mut SimulationRunner, frames: &[Value], start: usize, end: usize) {
    for (index, inputs) in frames.iter().enumerate().take(end).skip(start) {
        let frame = tick(worker, inputs.as_array().unwrap());
        assert_eq!(frame.identity.tick, index as u64 + 1);
    }
}

// Explicit external measurement handshake, only in this ignored fixture test.
// The worker is idle at this boundary; no ordinary engine operation is replaced.
fn observe_process(output: &Path, phase: &str) {
    if std::env::var("R13_PLAYER_OBSERVE").as_deref() != Ok("1") {
        return;
    }
    fs::write(
        output.join(format!("observe-{phase}.json")),
        serde_json::to_vec(&json!({"phase":phase,"pid":std::process::id()})).unwrap(),
    )
    .unwrap();
    let deadline = Instant::now() + Duration::from_secs(30);
    while !output.join(format!("observed-{phase}.json")).exists() {
        assert!(
            Instant::now() < deadline,
            "external process observer did not acknowledge"
        );
        std::thread::sleep(Duration::from_millis(10));
    }
}

#[test]
#[ignore = "requires the frozen R13 exported neutral package; run check-p76-scene/check-p77-integration"]
fn exported_neutral_scene_journey() {
    let package_path = PathBuf::from(
        std::env::var_os("R13_PLAYER_PACKAGE").expect("current exported package required"),
    );
    let output =
        PathBuf::from(std::env::var_os("R13_PLAYER_OUTPUT").expect("evidence directory required"));
    let stage = std::env::var("R13_PLAYER_STAGE").expect("explicit actor stage required");
    assert!(matches!(stage.as_str(), "switch" | "writer" | "reader"));
    fs::create_dir_all(&output).unwrap();
    let package: crate::package::PlayerPackage =
        serde_json::from_slice(&fs::read(&package_path).unwrap()).unwrap();
    let program = package.runtime.native.unwrap();
    let scene = package.scene;
    assert_eq!(scene["objects"].as_array().unwrap().len(), 256);
    let catalog = program["scene_catalog"].as_object().unwrap();
    assert_eq!(catalog.len(), 3);
    for index in 0..3 {
        assert_eq!(
            catalog[&format!("fixture:scene-{index}")]["scene"]["objects"]
                .as_array()
                .unwrap()
                .len(),
            256
        );
    }
    let frames: Vec<Value> =
        serde_json::from_slice(&fs::read(output.join("frames.json")).unwrap()).unwrap();
    assert_eq!(frames.len(), 600);
    let mut rows = Vec::new();
    let mut cold_ready_ms = Vec::new();
    let mut close_ms = Vec::new();
    if stage == "switch" {
        let started = Instant::now();
        let mut world = worker(&program, &scene, &output.join("switch-slots"));
        let cold = world.take_initial().unwrap();
        cold_ready_ms.push(started.elapsed().as_secs_f64() * 1000.);
        assert_eq!(cold["payload"]["activeSceneId"], "fixture:scene-0");
        for index in 0..30 {
            let target = (index + 1) % 3;
            let started = Instant::now();
            let switched = switch(&mut world, target);
            let elapsed_ms = started.elapsed().as_secs_f64() * 1000.;
            continue_ticks(&mut world, &frames, 0, 8);
            let save_started = Instant::now();
            let stored_receipt = save(&mut world, "slot-0", false);
            let save_ms = save_started.elapsed().as_secs_f64() * 1000.;
            assert_eq!(stored_receipt.tick, 8);
            let load_started = Instant::now();
            let loaded = save(&mut world, "slot-0", true);
            let load_ms = load_started.elapsed().as_secs_f64() * 1000.;
            assert_eq!(loaded.tick, 8);
            continue_ticks(&mut world, &frames, 8, 9);
            rows.push(json!({"index":index,"target":target,"elapsedMs":elapsed_ms,
                "switched":switched.receipt,"save":stored_receipt.receipt,"load":loaded.receipt,
                "saveMs":save_ms,"loadMs":load_ms,"staleRequestRejected":true}));
            if index == 2 {
                observe_process(&output, "warm");
            }
            if index == 29 {
                observe_process(&output, "final");
            }
        }
        let close_started = Instant::now();
        world.close().unwrap();
        close_ms.push(close_started.elapsed().as_secs_f64() * 1000.);
        assert!(world.is_finished());
    } else {
        for index in 0..3 {
            let root = output.join(format!("scene-{index}-slots"));
            let started = Instant::now();
            let mut world = worker(&program, &scene, &root);
            world.take_initial().unwrap();
            cold_ready_ms.push(started.elapsed().as_secs_f64() * 1000.);
            if stage == "writer" {
                if index != 0 {
                    switch(&mut world, index);
                }
                continue_ticks(&mut world, &frames, 0, 61);
                let saved = save(&mut world, "slot-0", false);
                assert_eq!(saved.tick, 61);
                continue_ticks(&mut world, &frames, 61, 93);
                assert_eq!(save(&mut world, "slot-1", false).tick, 93);
                rows.push(
                    json!({"scene":index,"saved":saved.receipt,"continued":stored(&root,"slot-1")}),
                );
            } else {
                let loaded = save(&mut world, "slot-0", true);
                assert_eq!(loaded.tick, 61);
                assert_eq!(
                    loaded.snapshot.as_ref().unwrap()["payload"]["activeSceneId"],
                    format!("fixture:scene-{index}")
                );
                save(&mut world, "slot-2", false);
                assert_eq!(stored(&root, "slot-2"), stored(&root, "slot-0"));
                continue_ticks(&mut world, &frames, 61, 93);
                assert_eq!(save(&mut world, "slot-3", false).tick, 93);
                assert_eq!(stored(&root, "slot-3"), stored(&root, "slot-1"));
                rows.push(
                    json!({"scene":index,"loaded":loaded.receipt,"continuationTicks":32,
                    "completeStoredStateEqual":true,"crossSceneSavedSelection":true}),
                );
            }
            let close_started = Instant::now();
            world.close().unwrap();
            close_ms.push(close_started.elapsed().as_secs_f64() * 1000.);
            assert!(world.is_finished());
        }
    }
    fs::write(output.join(format!("{stage}-result.json")), serde_json::to_vec_pretty(&json!({
        "status":"PASS","stage":stage,"pid":std::process::id(),"rows":rows,"workerFinished":true,
        "coldReadyMs":cold_ready_ms,"closeMs":close_ms,
        "scope":"ordinary exported package/SDK/world Worker; no rendered frame/audio-device or external-I/O rollback claim"
    })).unwrap()).unwrap();
}
