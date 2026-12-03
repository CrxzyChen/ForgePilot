//! Real shared-owner save ordering under a deliberately delayed preparer.
use super::*;
use crate::persistence::testing::Storage;
use ai_game_application::persistence::jobs::{Options,Point};
use std::sync::atomic::{AtomicBool, Ordering};

#[derive(Default)]
struct Gate {
    entered: AtomicBool,
    released: AtomicBool,
}
impl Gate {
    fn block(&self) {
        if !self.entered.swap(true, Ordering::SeqCst) {
            let deadline = Instant::now() + Duration::from_secs(4);
            while !self.released.load(Ordering::SeqCst) {
                assert!(Instant::now() < deadline, "bounded test gate");
                thread::sleep(Duration::from_millis(1));
            }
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
fn wait(mut check: impl FnMut() -> bool) {
    let deadline = Instant::now() + Duration::from_secs(5);
    while !check() {
        assert!(Instant::now() < deadline, "history save deadline");
        thread::sleep(Duration::from_millis(1));
    }
}
fn open(storage: &Storage, write: Option<Arc<Gate>>) -> SimulationDispatch {
    let (program, scene) = crate::application_capture_tests::detached_history_tests::fixture();
    let mut worker = SimulationRunner::open_with_persistence(
        program,
        scene,
        None,
        None,
        Some(crate::execution_host::SaveConfiguration {
            root: storage.0.clone(),
            game_id: "fixture:history-save".into(),
        }),
    )
    .unwrap();
    let visual = crate::visual_delivery::Channel::new(
        worker.take_initial().unwrap().into(),
        worker.take_initial_controller().map(Arc::new),
        Arc::default(),
        Arc::new(|| {}),
    )
    .unwrap();
    worker.take_initial_audio();
    worker.take_initial_ui();
    let options = Options {
        hook: write.map(|gate| {
            Arc::new(move |_: &ai_game_application::persistence::jobs::Origin, point| {
                if point == Point::BeforeWrite {
                    gate.block();
                }
            }) as Arc<dyn Fn(&ai_game_application::persistence::jobs::Origin, Point) + Send + Sync>
        }),
        ..Options::default()
    };
    let host = SimulationDispatch::start_with_io_options(
        worker,
        0,
        NativeInputAudit::default(),
        options,
    )
    .unwrap();
    host.control().enable_visual(visual).unwrap();
    host
}
fn delayed_prepare(host: &SimulationDispatch) -> (Arc<Gate>, Release) {
    let gate = Arc::new(Gate::default());
    let g = gate.clone();
    *host.control().0.preparation_probe.lock().unwrap() = Some(Box::new(move || g.block()));
    (gate.clone(), Release(gate))
}
fn drain(host: &mut SimulationDispatch) -> Vec<Delivery> {
    let mut values = vec![];
    while let Some(value) = host.poll() {
        values.push(value.unwrap());
        host.take_inputs();
    }
    values
}

#[test]
fn history_save_frontier_precedes_later_movement_without_blocking_simulation_or_io() {
    let storage = Storage::new();
    let writing = Arc::new(Gate::default());
    let _release_write = Release(writing.clone());
    let mut host = open(&storage, Some(writing.clone()));
    let (preparing, _release_prepare) = delayed_prepare(&host);
    let c = host.control();
    c.step().unwrap();
    wait(|| preparing.entered.load(Ordering::SeqCst));
    wait(|| c.report()["tick"] == 1);
    c.save("save:first", "slot", false).unwrap();
    wait(|| c.report()["visualHistorySave"]["pending"] == true);
    c.step().unwrap();
    wait(|| c.report()["tick"] == 2);
    assert!(!writing.entered.load(Ordering::SeqCst));
    assert!(!storage.0.join("slot.json").exists());
    assert!(host.poll().is_none());
    preparing.release();
    wait(|| writing.entered.load(Ordering::SeqCst));
    wait(|| c.visual().unwrap().report()["published"] == 2);
    assert_eq!(c.report()["visualHistorySave"]["captureTick"], 1);
    assert_eq!(drain(&mut host).len(), 2);
    // Simulation can continue while the already captured save waits for I/O.
    c.step().unwrap();
    wait(|| c.report()["tick"] == 3);
    wait(|| !drain(&mut host).is_empty());
    assert_eq!(c.report()["visualHistorySave"]["captureTick"], 1);
    writing.release();
    let mut saved = None;
    wait(|| {
        for value in drain(&mut host) {
            if let Delivery::Persistence(p) = value {
                saved = Some(p);
            }
        }
        saved.is_some()
    });
    assert_eq!(saved.unwrap().receipt["status"], "saved");
    let envelope: Value =
        serde_json::from_slice(&std::fs::read(storage.0.join("slot.json")).unwrap()).unwrap();
    assert_eq!(envelope["dataVersion"], 6);
    let payload: Value = serde_json::from_str(envelope["payload"].as_str().unwrap()).unwrap();
    let history = &payload["visualEffects"];
    assert_eq!(history["captureTick"], 1);
    assert_eq!(history["emitters"].as_array().unwrap().len(), 1);
    let emissions = history["emitters"][0]["emissions"].as_array().unwrap();
    assert_eq!(emissions.len(), 1);
    assert_eq!(emissions[0]["burst"]["startTick"], 1);
    assert_eq!(emissions[0]["worldMatrix"][12], 0.0);
    // Tick 5 updates only script state. The last visual conversion is older,
    // but the next reliable save frontier must still capture committed Tick 5.
    for tick in 4..=5 {
        c.step().unwrap();
        wait(|| c.report()["tick"] == tick);
        wait(|| !drain(&mut host).is_empty());
    }
    c.save("save:no-change", "later", false).unwrap();
    let mut later = None;
    wait(|| {
        for value in drain(&mut host) {
            if let Delivery::Persistence(p) = value {
                later = Some(p);
            }
        }
        later.is_some()
    });
    assert_eq!(later.unwrap().receipt["status"], "saved");
    let envelope: Value =
        serde_json::from_slice(&std::fs::read(storage.0.join("later.json")).unwrap()).unwrap();
    let payload: Value = serde_json::from_str(envelope["payload"].as_str().unwrap()).unwrap();
    assert_eq!(payload["visualEffects"]["captureTick"], 5);
    assert_eq!(
        payload["visualEffects"]["emitters"][0]["emissions"]
            .as_array()
            .unwrap()
            .len(),
        2
    );
    assert!(
        c.report()["deliveryBudget"]["reservedBytes"]
            .as_u64()
            .unwrap()
            <= budget::QUEUE_BYTES as u64
    );
    host.close().unwrap();
    assert!(host.is_finished());
    assert!(storage.temporaries().is_empty());
}

#[test]
fn history_save_cancellation_retires_pending_capture_without_publishing_a_file() {
    let storage = Storage::new();
    let mut host = open(&storage, None);
    let (preparing, _release_prepare) = delayed_prepare(&host);
    let c = host.control();
    c.step().unwrap();
    wait(|| preparing.entered.load(Ordering::SeqCst));
    wait(|| c.report()["tick"] == 1);
    c.save("save:cancel", "slot", false).unwrap();
    wait(|| c.report()["visualHistorySave"]["pending"] == true);
    c.cancel();
    wait(|| c.report()["ended"] == true);
    preparing.release();
    host.close().unwrap();
    assert!(!storage.0.join("slot.json").exists());
    assert!(host.is_finished());
    assert_eq!(c.report()["visualHistorySave"]["pending"], false);
    let cancelled = drain(&mut host)
        .into_iter()
        .find_map(|d| match d {
            Delivery::Cancelled { save_outcomes, .. } => Some(save_outcomes),
            _ => None,
        })
        .unwrap();
    assert_eq!(cancelled.len(), 1);
    assert_eq!(cancelled[0]["status"], "failed");
    assert_eq!(cancelled[0]["code"], "NATIVE_SAVE_CANCELLED");
    assert!(storage.temporaries().is_empty());
}
