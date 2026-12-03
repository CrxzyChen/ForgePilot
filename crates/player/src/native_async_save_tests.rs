use super::*;
use ai_game_application::persistence::jobs::{Options,Point};
use crate::{
    persistence::testing::Storage,

};
use std::sync::atomic::{AtomicBool, Ordering};

#[derive(Default)]
struct Gate {
    hit: AtomicBool,
    released: AtomicBool,
}
impl Gate {
    fn options(self: &Arc<Self>, point: Point) -> Options {
        let gate = self.clone();
        Options {
            hook: Some(Arc::new(move |_, at| {
                if at == point && !gate.hit.swap(true, Ordering::SeqCst) {
                    let end = Instant::now() + Duration::from_secs(8);
                    while !gate.released.load(Ordering::SeqCst) {
                        assert!(Instant::now() < end, "IO gate deadline");
                        thread::sleep(Duration::from_millis(1));
                    }
                }
            })),
            ..Options::default()
        }
    }
    fn release(&self) {
        self.released.store(true, Ordering::SeqCst);
    }
}
struct Release(Arc<Gate>);
impl Drop for Release {
    fn drop(&mut self) {
        self.0.release();
    }
}
fn wait(mut condition: impl FnMut() -> bool) {
    let end = Instant::now() + Duration::from_secs(5);
    while !condition() {
        assert!(Instant::now() < end, "host deadline");
        thread::sleep(Duration::from_millis(1));
    }
}
fn open(storage: &Storage, options: Options, code: Option<&str>) -> SimulationDispatch {
    let (mut program, scene) = crate::application_execution_tests::tests::fixture();
    if let Some(code) = code {
        program["program"]["persistence"] = json!("native-persistence-mailbox/1");
        program["program"]["modules"][0]["code"] = json!(code);
    }
    let mut worker = SimulationRunner::open_with_persistence(
        program,
        scene,
        None,
        None,
        Some(crate::execution_host::SaveConfiguration {
            root: storage.0.clone(),
            game_id: "fixture:async-save".into(),
        }),
    )
    .unwrap();
    worker.take_initial();
    worker.take_initial_audio();
    worker.take_initial_ui();
    worker.take_initial_controller();
    SimulationDispatch::start_with_io_options(worker, 0, NativeInputAudit::default(), options)
        .unwrap()
}
fn pump(
    host: &mut SimulationDispatch,
    receipts: &mut Vec<PersistenceReceipt>,
    frames: &mut Vec<CommittedFrame>,
    mut done: impl FnMut() -> bool,
) {
    wait(|| {
        while let Some(delivery) = host.poll() {
            match delivery.unwrap() {
                Delivery::Persistence(r) => receipts.push(r),
                Delivery::Frame(f) => frames.push(f),
                _ => panic!("unexpected control"),
            }
        }
        assert!(!host.control().overloaded());
        assert_eq!(host.control().report()["failed"], false);
        done()
    });
    // State may advance just after the last drain and before done() observes it.
    while let Some(delivery) = host.poll() {
        match delivery.unwrap() {
            Delivery::Persistence(r) => receipts.push(r),
            Delivery::Frame(f) => frames.push(f),
            _ => panic!("unexpected control"),
        }
    }
}

#[test]
fn async_save_keeps_ticks_input_pause_and_step_live_before_disk_finishes() {
    let storage = Storage::new();
    let gate = Arc::new(Gate::default());
    let mut host = open(&storage, gate.options(Point::BeforeWrite), None);
    let _release = Release(gate.clone());
    let c = host.control();
    let (mut receipts, mut frames) = (vec![], vec![]);
    c.save("host:first", "slot", false).unwrap();
    wait(|| gate.hit.load(Ordering::SeqCst));
    assert!(!storage.0.join("slot.json").exists());
    c.input("input:move", 1., "test").unwrap();
    c.resume().unwrap();
    pump(&mut host, &mut receipts, &mut frames, || {
        c.report()["tick"].as_u64().unwrap() >= 9
    });
    assert!(receipts.is_empty());
    assert_eq!(c.report()["asyncSave"]["completedIo"], 0);
    assert_eq!(c.report()["asyncSave"]["acceptedInputsDuringIo"], 1);
    assert_eq!(c.0.state.lock().unwrap().audit.report()["applied"], 1);
    assert!(frames.iter().any(|f| f.snapshot.is_some()));
    c.pause();
    pump(&mut host, &mut receipts, &mut frames, || {
        c.report()["inFlight"] == false
    });
    let paused = c.report()["tick"].as_u64().unwrap();
    c.step().unwrap();
    pump(&mut host, &mut receipts, &mut frames, || {
        c.report()["tick"] == paused + 1
    });
    assert!(receipts.is_empty());
    assert!(!storage.0.join("slot.json").exists());
    c.save("host:restore", "slot", true).unwrap();
    gate.release();
    pump(&mut host, &mut receipts, &mut frames, || {
        c.report()["awaitingRestore"] == true
    });
    assert_eq!(receipts.len(), 2);
    assert_eq!(receipts[0].receipt["status"], "saved");
    assert_eq!(receipts[0].receipt["tick"], 0);
    assert_eq!(receipts[0].receipt["receiptTick"], paused + 1);
    assert_eq!(receipts[0].tick, paused + 1);
    assert_eq!(receipts[1].receipt["status"], "loaded");
    assert_eq!(receipts[1].tick, 0);
    assert_eq!(
        c.input("input:move", 0., "test").unwrap_err(),
        "NATIVE_WORLD_TRANSITION"
    );
    assert_eq!(c.report()["asyncSave"]["completedIo"], 1);
    c.restored().unwrap();
    host.close().unwrap();
    assert!(host.is_finished());
    assert!(storage.temporaries().is_empty());
}

#[test]
fn async_save_preserves_same_slot_write_write_load_order() {
    let storage = Storage::new();
    let gate = Arc::new(Gate::default());
    let mut host = open(&storage, gate.options(Point::BeforeWrite), None);
    let _release = Release(gate.clone());
    let c = host.control();
    let (mut receipts, mut frames) = (vec![], vec![]);
    c.save("host:first", "slot", false).unwrap();
    wait(|| gate.hit.load(Ordering::SeqCst));
    c.step().unwrap();
    pump(&mut host, &mut receipts, &mut frames, || {
        c.report()["tick"] == 1
    });
    c.save("host:second", "slot", false).unwrap();
    c.save("host:load", "slot", true).unwrap();
    gate.release();
    pump(&mut host, &mut receipts, &mut frames, || {
        c.report()["awaitingRestore"] == true
    });
    assert_eq!(
        receipts
            .iter()
            .map(|r| r.receipt["requestId"].as_str().unwrap())
            .collect::<Vec<_>>(),
        vec!["host:first", "host:second", "host:load"]
    );
    assert_eq!(receipts[0].receipt["tick"], 0);
    assert_eq!(receipts[1].receipt["tick"], 1);
    assert_eq!(receipts[2].tick, 1);
    assert_eq!(c.report()["asyncSave"]["completedIo"], 2);
    assert_eq!(
        c.report()["executionWait"]["dispatchToReceipt"][1]["count"],
        5
    );
    c.restored().unwrap();
    host.close().unwrap();
}

#[test]
fn async_save_cancel_before_admission_and_after_io_admission_preserves_real_outcome() {
    for point in [
        Point::BeforeAdmission,
        Point::BeforeWrite,
        Point::AfterWrite,
    ] {
        let storage = Storage::new();
        let gate = Arc::new(Gate::default());
        let mut host = open(&storage, gate.options(point), None);
        let _release = Release(gate.clone());
        let c = host.control();
        c.save("host:cancel", "slot", false).unwrap();
        wait(|| gate.hit.load(Ordering::SeqCst));
        assert_eq!(
            storage.0.join("slot.json").exists(),
            point == Point::AfterWrite
        );
        c.cancel();
        thread::sleep(Duration::from_millis(25));
        assert!(!host.is_finished());
        gate.release();
        host.close().unwrap();
        assert!(host.is_finished());
        let Delivery::Cancelled { save_outcomes, .. } = host.poll().unwrap().unwrap() else {
            panic!("terminal")
        };
        assert_eq!(save_outcomes.len(), 1);
        if point == Point::BeforeAdmission {
            assert_eq!(save_outcomes[0]["code"], "NATIVE_SAVE_CANCELLED");
            assert!(!storage.0.join("slot.json").exists());
        } else {
            assert_eq!(save_outcomes[0]["status"], "saved");
            assert_eq!(save_outcomes[0]["sdkDelivery"], "cancelled");
            assert!(storage.0.join("slot.json").exists());
        }
        assert!(host.poll().is_none());
        assert!(storage.temporaries().is_empty());
    }
}

#[test]
fn async_save_sdk_receipt_arrives_after_io_and_is_applied_once() {
    let storage = Storage::new();
    let gate = Arc::new(Gate::default());
    let code = r#"exports.movement={onFixedUpdate(ctx){const s=ctx.getState()||{id:null,n:0};
        if(ctx.tick===0)s.id=ctx.requestSave('slot');else{const r=ctx.takePersistenceResult(s.id);if(r){
            if(r.outcome.status!=='saved'||r.outcome.tick!==1||s.n!==0)throw Error('BAD_SAVE');s.n++;
            if(ctx.takePersistenceResult(s.id)!==null)throw Error('DUPLICATE_SAVE');}}
        ctx.setState(s);}};"#;
    let mut host = open(&storage, gate.options(Point::BeforeWrite), Some(code));
    let _release = Release(gate.clone());
    let c = host.control();
    let (mut receipts, mut frames) = (vec![], vec![]);
    c.resume().unwrap();
    pump(&mut host, &mut receipts, &mut frames, || {
        gate.hit.load(Ordering::SeqCst) && c.report()["tick"].as_u64().unwrap() >= 9
    });
    assert!(receipts.is_empty());
    assert!(
        frames
            .iter()
            .all(|f| f.reliable.persistence_inputs.is_empty())
    );
    gate.release();
    pump(&mut host, &mut receipts, &mut frames, || {
        c.report()["asyncSave"]["completedIo"] == 1 && c.report()["tick"].as_u64().unwrap() >= 15
    });
    c.pause();
    pump(&mut host, &mut receipts, &mut frames, || {
        c.report()["inFlight"] == false
    });
    assert_eq!(receipts.len(), 1);
    assert_eq!(receipts[0].receipt["tick"], 1);
    assert!(receipts[0].receipt["receiptTick"].as_u64().unwrap() >= 9);
    assert_eq!(
        frames
            .iter()
            .map(|f| f.reliable.persistence_inputs.len())
            .sum::<usize>(),
        1
    );
    assert!(
        frames
            .last()
            .unwrap()
            .reliable
            .persistence_requests
            .is_empty()
    );
    host.close().unwrap();
}

#[test]
fn async_save_disk_faults_preserve_old_slot_and_retire_temporary_files() {
    for stage in ["partial-write", "sync", "rename"] {
        let storage = Storage::new();
        storage.save("original");
        let path = storage.0.join("main.json");
        let before = std::fs::read(&path).unwrap();
        let mut host = open(
            &storage,
            Options {
                faults: vec![stage],
                ..Options::default()
            },
            None,
        );
        let c = host.control();
        let (mut receipts, mut frames) = (vec![], vec![]);
        c.save("host:failure", "main", false).unwrap();
        pump(&mut host, &mut receipts, &mut frames, || {
            c.report()["queuedDeliveries"] == 0
                && c.report()["asyncSave"]["completedIo"] == 1
                && !c.busy()
        });
        assert_eq!(receipts.len(), 1);
        assert_eq!(receipts[0].receipt["status"], "failed");
        assert_eq!(receipts[0].receipt["code"], "SAVE_WRITE_FAILED");
        assert_eq!(std::fs::read(&path).unwrap(), before);
        assert!(storage.temporaries().is_empty());
        c.step().unwrap();
        pump(&mut host, &mut receipts, &mut frames, || {
            c.report()["tick"] == 1
        });
        host.close().unwrap();
    }
}

#[test]
fn async_save_completion_cannot_enter_another_session_or_revision() {
    let (program, scene) = crate::application_execution_tests::tests::fixture();
    let mut player = crate::ExecutionOwner::open(&program, &scene).unwrap();
    let before = player.visual.snapshot(player.source());
    for stale_session in [true, false] {
        let origin = ai_game_application::persistence::jobs::Origin {
            session: if stale_session {
                "session:stale".into()
            } else {
                player.session_identity().into()
            },
            revision: if stale_session {
                player.committed_revision().into()
            } else {
                "stale-revision".into()
            },
            id: "save:stale".into(),
            slot: "slot".into(),
            tick: 0,
            sdk: false,
        };
        let completion = ai_game_application::persistence::jobs::Completion {
            receipt: origin.result(Ok(json!({"status":"saved"}))),
            origin,
        };
        assert_eq!(
            player.accept_async_save(completion, false).unwrap_err(),
            "NATIVE_SAVE_SESSION_CONFLICT"
        );
        assert_eq!(player.visual.snapshot(player.source()), before);
    }
}

#[test]
fn async_save_reports_durable_result_after_failed_tick_and_only_explicit_load_recovers() {
    let storage = Storage::new();
    let gate = Arc::new(Gate::default());
    let code = "exports.movement={onFixedUpdate(ctx){if(ctx.tick===0)ctx.requestSave('slot');if(ctx.tick===5)throw Error('ASYNC_SAVE_TEST_FAILURE');}};";
    let mut host = open(&storage, gate.options(Point::BeforeWrite), Some(code));
    let _release = Release(gate.clone());
    let c = host.control();
    c.resume().unwrap();
    let mut failures = 0;
    wait(|| {
        while let Some(delivery) = host.poll() {
            if delivery.is_err() {
                failures += 1;
            }
        }
        c.report()["failed"] == true
    });
    while let Some(delivery) = host.poll() {
        if delivery.is_err() {
            failures += 1;
        }
    }
    assert_eq!(failures, 1);
    assert!(gate.hit.load(Ordering::SeqCst));
    assert!(!storage.0.join("slot.json").exists());
    gate.release();
    let mut saved = None;
    wait(|| {
        while let Some(delivery) = host.poll() {
            match delivery.unwrap() {
                Delivery::Persistence(r) => saved = Some(r),
                _ => panic!("failed world advanced"),
            }
        }
        saved.is_some()
    });
    let saved = saved.unwrap();
    assert_eq!(saved.receipt["status"], "saved");
    assert_eq!(saved.receipt["sdkDelivery"], "session-failed");
    assert_eq!(saved.receipt["tick"], 1);
    assert_eq!(c.report()["failed"], true);
    assert!(c.resume().is_err());
    c.save("host:recovery", "slot", true).unwrap();
    wait(|| c.report()["awaitingRestore"] == true);
    let Delivery::Persistence(restored) = host.poll().unwrap().unwrap() else {
        panic!("restore")
    };
    assert_eq!(restored.receipt["status"], "loaded");
    assert_eq!(restored.tick, 1);
    assert_eq!(c.report()["failed"], false);
    c.restored().unwrap();
    host.close().unwrap();
    assert!(host.is_finished());
}

#[test]
fn async_replacement_blocks_old_ticks_but_keeps_controls_live_and_orders_install() {
    let storage = Storage::new();
    let gate = Arc::new(Gate::default());
    let mut host = open(&storage, gate.options(Point::BeforeRead), None);
    let _release = Release(gate.clone());
    let c = host.control();
    let (mut receipts, mut frames) = (vec![], vec![]);
    c.save("host:seed", "slot", false).unwrap();
    pump(&mut host, &mut receipts, &mut frames, || !c.busy());
    assert_eq!(receipts.len(), 1);
    assert_eq!(receipts[0].receipt["status"], "saved");
    c.save("host:restore", "slot", true).unwrap();
    wait(|| gate.hit.load(Ordering::SeqCst));
    assert_eq!(
        c.report()["executionWait"]["boundary"],
        "replacement-prepare"
    );
    assert_eq!(
        c.input("input:move", 1., "test").unwrap_err(),
        "NATIVE_WORLD_TRANSITION"
    );
    assert!(c.step().is_err());
    c.resume().unwrap();
    c.pause();
    assert_eq!(
        c.save("host:after", "other", false).unwrap_err(),
        "NATIVE_WORKER_BUSY"
    );
    thread::sleep(Duration::from_millis(35));
    assert_eq!(c.report()["tick"], 0);
    assert_eq!(c.report()["replacementPreparation"]["completedIo"], 0);
    assert!(!storage.0.join("other.json").exists());
    assert!(host.poll().is_none());
    gate.release();
    pump(&mut host, &mut receipts, &mut frames, || {
        c.report()["awaitingRestore"] == true
    });
    assert_eq!(receipts.len(), 2);
    let loaded = &receipts[1];
    assert_eq!(loaded.receipt["status"], "loaded");
    assert!(loaded.receipt["cancelled"].as_array().unwrap().is_empty());
    assert_eq!(c.report()["replacementPreparation"]["completedIo"], 1);
    assert_eq!(c.report()["asyncSave"]["completedIo"], 1);
    let measured = c.report()["replacementPreparation"]["last"].clone();
    assert!(measured["backgroundNs"].as_u64().unwrap() > 0);
    assert!(measured["ownerFinishNs"].as_u64().unwrap() > 0);
    assert!(!storage.0.join("other.json").exists());
    c.restored().unwrap();
    assert_eq!(c.report()["paused"], true);
    host.close().unwrap();
}

#[test]
fn async_replacement_cancel_waits_actual_read_retirement_and_never_installs() {
    for point in [Point::BeforeAdmission, Point::BeforeRead, Point::AfterRead] {
        let storage = Storage::new();
        let gate = Arc::new(Gate::default());
        let (program, scene) = crate::application_execution_tests::tests::fixture();
        crate::ExecutionOwner::open(&program, &scene)
            .unwrap()
            .save_persistent(&storage.0, "fixture:async-save", "slot", "seed")
            .unwrap();
        let mut host = open(&storage, gate.options(point), None);
        let _release = Release(gate.clone());
        let c = host.control();
        c.save("host:cancel", "slot", true).unwrap();
        wait(|| gate.hit.load(Ordering::SeqCst));
        c.cancel();
        thread::sleep(Duration::from_millis(20));
        assert!(!host.is_finished());
        gate.release();
        host.close().unwrap();
        assert!(host.is_finished());
        let Delivery::Cancelled { save_outcomes, .. } = host.poll().unwrap().unwrap() else {
            panic!("late replacement installed")
        };
        assert_eq!(save_outcomes.len(), 1);
        assert_ne!(save_outcomes[0]["status"], "loaded");
        if point == Point::BeforeAdmission {
            assert_eq!(save_outcomes[0]["code"], "NATIVE_SAVE_CANCELLED");
        } else {
            assert_eq!(save_outcomes[0]["status"], "prepared");
            assert_eq!(save_outcomes[0]["sdkDelivery"], "cancelled");
        }
        assert_eq!(c.report()["awaitingRestore"], false);
        assert_eq!(c.report()["inFlight"], false);
        assert!(host.poll().is_none());
    }
}

#[test]
fn async_replacement_sdk_scene_uses_storage_owner_without_save_configuration() {
    let (program, scene) = crate::application_scene_tests::tests::fixture();
    let gate = Arc::new(Gate::default());
    let hit = gate.clone();
    let mut options = gate.options(Point::BeforeRead);
    let previous = options.hook.take().unwrap();
    options.hook = Some(Arc::new(move |origin, point| {
        if point == Point::BeforeRead {
            assert_eq!(thread::current().name(), Some("native-storage-prepare"));
        }
        previous(origin, point);
    }));
    let mut worker = SimulationRunner::open(program, scene).unwrap();
    worker.take_initial();
    worker.take_initial_audio();
    worker.take_initial_ui();
    worker.take_initial_controller();
    let mut host = SimulationDispatch::start_with_io_options(
        worker,
        0,
        NativeInputAudit::default(),
        options,
    )
    .unwrap();
    let _release = Release(gate.clone());
    let c = host.control();
    let (mut receipts, mut frames) = (vec![], vec![]);
    c.step().unwrap();
    pump(&mut host, &mut receipts, &mut frames, || {
        hit.hit.load(Ordering::SeqCst)
    });
    assert!(receipts.is_empty());
    assert_eq!(c.report()["tick"], 1);
    gate.release();
    pump(&mut host, &mut receipts, &mut frames, || {
        c.report()["awaitingRestore"] == true
    });
    assert_eq!(receipts.len(), 1);
    assert_eq!(receipts[0].receipt["status"], "switched");
    assert_eq!(receipts[0].receipt["scene"], "fixture:second");
    assert_eq!(
        receipts[0].receipt["cancelled"].as_array().unwrap().len(),
        2
    );
    assert_eq!(c.report()["replacementPreparation"]["completedIo"], 1);
    c.restored().unwrap();
    host.close().unwrap();
}

#[test]
fn async_replacement_storage_panic_reports_failure_and_preserves_old_world() {
    let storage = Storage::new();
    let options = Options {
        hook: Some(Arc::new(|_, point| {
            if point == Point::BeforeRead {
                panic!("replacement storage fault");
            }
        })),
        ..Options::default()
    };
    let mut host = open(&storage, options, None);
    let c = host.control();
    let (mut receipts, mut frames) = (vec![], vec![]);
    c.save("host:fault", "slot", true).unwrap();
    pump(&mut host, &mut receipts, &mut frames, || !c.busy());
    assert_eq!(receipts.len(), 1);
    assert_eq!(receipts[0].receipt["code"], "NATIVE_SAVE_IO_EXIT");
    assert!(receipts[0].snapshot.is_none());
    c.step().unwrap();
    pump(&mut host, &mut receipts, &mut frames, || {
        c.report()["tick"] == 1
    });
    host.close().unwrap();
    assert!(host.is_finished());
    assert!(matches!(host.poll(),Some(Err(error)) if error.contains("NATIVE_SAVE_IO_PANIC")));
}

#[test]
fn async_replacement_wait_is_not_tick_overload_and_retains_running_intent() {
    let storage = Storage::new();
    let gate = Arc::new(Gate::default());
    let mut host = open(&storage, gate.options(Point::BeforeRead), None);
    let _release = Release(gate.clone());
    let c = host.control();
    let (mut receipts, mut frames) = (vec![], vec![]);
    c.save("host:seed", "slot", false).unwrap();
    pump(&mut host, &mut receipts, &mut frames, || !c.busy());
    c.save("host:load", "slot", true).unwrap();
    wait(|| gate.hit.load(Ordering::SeqCst));
    c.resume().unwrap();
    thread::sleep(Duration::from_nanos(MAX_DEBT_NS as u64) + Duration::from_millis(30));
    assert_eq!(c.report()["tick"], 0);
    assert_eq!(
        c.report()["executionWait"]["boundary"],
        "replacement-prepare"
    );
    assert_eq!(
        c.report()["overloaded"],
        false,
        "ordered replacement is not a pending gameplay Tick"
    );
    assert_eq!(
        c.report()["paused"],
        false,
        "loading must preserve explicit user pause intent"
    );
    gate.release();
    pump(&mut host, &mut receipts, &mut frames, || {
        c.report()["awaitingRestore"] == true
    });
    assert_eq!(receipts[1].receipt["status"], "loaded");
    c.restored().unwrap();
    assert_eq!(c.report()["paused"], false);
    c.pause();
    host.close().unwrap();
}

#[test]
fn load_io_input_rejection_and_controls_do_not_wait_or_leak_into_new_world() {
    // Hold the real storage service on both sides of the read, independently
    // from saving. This shared host boundary also guards physical replacements.
    for point in [Point::BeforeRead, Point::AfterRead] {
        let storage = Storage::new();
        let gate = Arc::new(Gate::default());
        let mut host = open(&storage, gate.options(point), None);
        let _release = Release(gate.clone());
        let c = host.control();
        let (mut receipts, mut frames) = (vec![], vec![]);
        c.save("host:seed", "slot", false).unwrap();
        pump(&mut host, &mut receipts, &mut frames, || !c.busy());
        c.save("host:load", "slot", true).unwrap();
        wait(|| gate.hit.load(Ordering::SeqCst));
        assert_eq!(
            c.report()["replacementPreparation"]["pending"]["stage"],
            "io"
        );
        let started = Instant::now();
        for value in [1., 0., -1.] {
            assert_eq!(
                c.input("input:move", value, "test").unwrap_err(),
                "NATIVE_WORLD_TRANSITION"
            );
        }
        c.resume().unwrap();
        c.pause();
        assert_eq!(c.report()["paused"], true);
        assert_eq!(c.report()["tick"], 0);
        assert_eq!(c.report()["replacementPreparation"]["completedIo"], 0);
        assert_eq!(c.report()["asyncSave"]["acceptedInputsDuringIo"], 0);
        assert!(
            !gate.released.load(Ordering::SeqCst),
            "controls completed before read was released"
        );
        eprintln!(
            "{}",
            json!({"version":"load-input-boundary/1","point":format!("{point:?}"),"controlWallNs":started.elapsed().as_nanos(),"rejectedInputs":3,"readStillHeld":true})
        );
        gate.release();
        pump(&mut host, &mut receipts, &mut frames, || {
            c.report()["awaitingRestore"] == true
        });
        assert_eq!(receipts.len(), 2);
        assert_eq!(receipts[1].receipt["status"], "loaded");
        c.restored().unwrap();
        assert_eq!(c.report()["paused"], true);
        assert_eq!(c.0.state.lock().unwrap().audit.report()["applied"], 0);
        c.input("input:move", 1., "test").unwrap();
        c.step().unwrap();
        pump(&mut host, &mut receipts, &mut frames, || {
            c.report()["tick"] == 1
        });
        assert_eq!(c.0.state.lock().unwrap().audit.report()["applied"], 1);
        host.close().unwrap();
        assert!(host.is_finished());
        assert!(storage.temporaries().is_empty());
    }
}
