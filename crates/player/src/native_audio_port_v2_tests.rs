use super::*;
use crate::{
    ai_game_audio::device::Endpoint, ai_game_audio::device_port::Device,
    ai_game_audio::residency::PcmSource,
};
use ai_game_platform_api::audio::EndpointInfo;
use base64::Engine;
use std::{
    collections::BTreeMap,
    sync::mpsc,
    time::{SystemTime, UNIX_EPOCH},
};
type Block = (mpsc::Sender<()>, mpsc::Receiver<()>);
#[derive(Default)]
struct Metrics {
    inventory_block: Option<Block>,
    activate_block: Option<Block>,
    start_block: Option<Block>,
    commit_fail: bool,
    close_fail: bool,
    active: usize,
    creates: usize,
    inventories: usize,
    starts: usize,
    signals: Vec<Signal>,
    voices: BTreeMap<String, (PcmSource, f32)>,
}
#[derive(Clone)]
struct Mock(Arc<Mutex<Metrics>>);
struct Output {
    metrics: Arc<Mutex<Metrics>>,
    active: bool,
}
fn block(b: Option<Block>) {
    if let Some((entered, release)) = b {
        entered.send(()).unwrap();
        release.recv_timeout(Duration::from_secs(15)).unwrap();
    }
}
impl Backend for Mock {
    type Output = Output;
    fn inventory(&mut self) -> Result<Vec<EndpointInfo>, String> {
        let wait = {
            let mut m = self.0.lock().unwrap();
            m.inventories += 1;
            m.inventory_block.take()
        };
        block(wait);
        Ok(vec![EndpointInfo {
            key: "private:physical".into(),
            label: "fixture".into(),
            is_default: true,
            available: true,
        }])
    }
    fn create(&mut self, _: &str, signal: Signal) -> Result<Output, String> {
        let mut m = self.0.lock().unwrap();
        m.creates += 1;
        m.signals.push(signal);
        Ok(Output {
            metrics: self.0.clone(),
            active: false,
        })
    }
}
impl Endpoint for Output {
    fn activate(&mut self) -> Result<(), String> {
        let wait = {
            let mut m = self.metrics.lock().unwrap();
            assert_eq!(m.active, 0, "overlapping devices");
            m.active += 1;
            self.active = true;
            m.activate_block.take()
        };
        block(wait);
        Ok(())
    }
    fn retire(&mut self) -> Result<(), String> {
        let mut m = self.metrics.lock().unwrap();
        if m.close_fail {
            return Err("injected close failure".into());
        }
        if self.active {
            m.active -= 1;
            self.active = false;
        }
        Ok(())
    }
}
impl Device for Output {
    fn start(&mut self, id: &str, source: PcmSource, gain: f32) -> Result<(), String> {
        let mut m = self.metrics.lock().unwrap();
        m.starts += 1;
        assert!(m.voices.insert(id.into(), (source, gain)).is_none());
        let wait = m.start_block.take();
        drop(m);
        block(wait);
        Ok(())
    }
    fn commit(&mut self) -> Result<(), String> {
        if self.metrics.lock().unwrap().commit_fail {
            Err("injected device commit failure".into())
        } else {
            Ok(())
        }
    }
    fn stop(&mut self, id: &str) {
        self.metrics.lock().unwrap().voices.remove(id);
    }
    fn gain(&mut self, id: &str, gain: f32) {
        self.metrics.lock().unwrap().voices.get_mut(id).unwrap().1 = gain;
    }
}
struct Fixture {
    root: PathBuf,
    reference: Value,
    metrics: Arc<Mutex<Metrics>>,
}
impl Fixture {
    fn new() -> Self {
        let root = std::env::temp_dir().join(format!(
            "r16-port-{}-{}",
            std::process::id(),
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(root.join("assets")).unwrap();
        let reference: Value = serde_json::from_str(include_str!(
            "../../../fixtures/engine/runtime/audio2-player-reference.json"
        ))
        .unwrap();
        for (path, bytes) in reference["waves"].as_object().unwrap() {
            assert!(path.starts_with("assets/") && !path.contains(".."));
            std::fs::write(
                root.join(path),
                base64::engine::general_purpose::STANDARD
                    .decode(bytes.as_str().unwrap())
                    .unwrap(),
            )
            .unwrap();
        }
        Self {
            root: root.canonicalize().unwrap(),
            reference,
            metrics: Arc::new(Mutex::new(Metrics::default())),
        }
    }
    fn port(&self) -> AudioPort {
        let m = self.metrics.clone();
        AudioPort::with_backend(self.root.clone(), "host:port".into(), move || Mock(m)).unwrap()
    }
    fn packet(&self) -> Value {
        let mut p = self.reference["steps"][0]["expected"].clone();
        p.as_object_mut().unwrap().remove("resources");
        for (k, v) in [
            ("version", json!("native-audio-presentation/2")),
            ("session", json!("session:port")),
            ("execution", json!("port-fixture")),
            ("tick", json!(1)),
            ("revision", json!(0)),
            ("reset", json!(true)),
        ] {
            p[k] = v;
        }
        p
    }
    fn apply(&self, port: &mut AudioPort) {
        port.apply(
            self.packet(),
            Some(serde_json::from_value(self.reference["resources"].clone()).unwrap()),
        )
        .unwrap();
        port.clock(1, false).unwrap();
    }
}
impl Drop for Fixture {
    fn drop(&mut self) {
        let temp = std::env::temp_dir().canonicalize().unwrap();
        assert!(self.root.starts_with(&temp) && self.root != temp);
        std::fs::remove_dir_all(&self.root).unwrap();
    }
}
fn raw(port: &AudioPort, op: Value) -> Value {
    let s = port.snapshot();
    json!({"protocol":"native-audio-device/1","requestId":"request:port","hostSession":"host:port","inventoryRevision":s["inventoryRevision"],"operation":op})
}
fn request(port: &AudioPort, op: Value) -> Receiver<Value> {
    port.request(raw(port, op))
}
fn receive(r: Receiver<Value>) -> Value {
    r.recv_timeout(Duration::from_secs(7)).unwrap()
}
fn inventory(port: &AudioPort) -> String {
    let r = receive(request(port, json!({"op":"inventory"})));
    assert!(r["error"].is_null(), "{r}");
    r["devices"][0]["id"].as_str().unwrap().into()
}
fn until(mut condition: impl FnMut() -> bool) {
    let deadline = Instant::now() + Duration::from_secs(10);
    while !condition() {
        assert!(Instant::now() < deadline, "owner progress timeout");
        thread::sleep(Duration::from_millis(2));
    }
}
fn close(port: &mut AudioPort) {
    let r = receive(request(port, json!({"op":"close"})));
    assert_eq!(r["status"], "closed", "{r}");
    assert!(r["error"].is_null());
    until(|| port.work()["ownerFinished"] == true);
    until(|| port.finish().is_ok());
}

#[test]
fn direct_audio_real_simulation_consumes_without_window_receipts_or_clock_calls() {
    let f = Fixture::new();
    let mut port = f.port();
    let (mut program, scene) = crate::audio::admission_tests::tests::fixture();
    program["program"]["modules"][0]["code"] = json!(
        "exports.run={onFixedUpdate(ctx){ctx.controlAudio({voice:'voice:neutral-00',control:{op:'volume',value:(ctx.tick+1)/10}});}};"
    );
    program["program"]["systems"][0]["writable"] =
        json!([{"object":"fixture:voice-0","component":"instance:audio"}]);
    let mut worker =
        crate::execution_host::SimulationRunner::open(program.clone(), scene).unwrap();
    worker.take_initial();
    worker.take_initial_ui();
    worker.take_initial_controller();
    port.apply(
        worker.take_initial_audio().unwrap(),
        Some(program["resources"].as_array().unwrap().clone()),
    )
    .unwrap();
    let initial = worker.initial_identity().clone();
    let device = inventory(&port);
    assert_eq!(
        receive(request(&port, json!({"op":"select","device":device})))["status"],
        "ready"
    );
    let control = worker
        .activate_dispatch(
            initial.tick,
            ai_game_interaction::audit::NativeInputAudit::default(),
        )
        .unwrap();
    let channel = port.attach_direct(initial).unwrap();
    control.enable_direct_audio(channel.clone()).unwrap();
    control.stop_at(Some(7));
    control.resume().unwrap();
    // Deliberately never poll the simulation's window receipts, nor call port.clock.
    until(|| channel.report()["consumed"] == 7);
    assert_eq!(control.report()["tick"], 7);
    assert_eq!(control.report()["queuedDeliveries"], 7);
    assert_eq!(channel.report()["pending"], 0);
    assert_eq!(channel.report()["retainedBytes"], 0);
    let state = port.shared.data.lock().unwrap().current.clone().unwrap();
    assert_eq!(state.clock.tick.load(Ordering::Acquire), 7);
    assert!(state.clock.paused.load(Ordering::Acquire));
    assert_eq!(
        state.voices["voice:neutral-00"]
            .state
            .as_ref()
            .unwrap()
            .volume,
        0.7
    );
    worker.close().unwrap();
    close(&mut port);
    assert_eq!(channel.report()["closed"], true);
    assert_eq!(port.work()["output"]["residentBytes"], 0);
}

#[test]
fn direct_audio_owner_pause_restore_and_stale_window_clock_do_not_advance_output() {
    use ai_game_runtime::commit::{CommitIdentity, CommitKind};
    let f = Fixture::new();
    let mut port = f.port();
    f.apply(&mut port);
    let device = inventory(&port);
    assert_eq!(
        receive(request(&port, json!({"op":"select","device":device})))["status"],
        "ready"
    );
    until(|| port.work()["output"]["voices"] == 32);
    let initial = CommitIdentity::initial("session:port", "port-fixture", 1);
    let channel = port.attach_direct(initial.clone()).unwrap();
    until(|| port.work()["output"]["voices"] == 0);
    channel.policy(false, false);
    until(|| port.work()["output"]["voices"] == 32);
    let next = initial
        .next("session:port", "port-fixture", 2, CommitKind::Tick)
        .unwrap();
    channel
        .publish(next.clone(), CommitKind::Tick, None, None)
        .unwrap();
    until(|| channel.report()["tick"] == 2);
    port.clock(9999, false).unwrap();
    assert_eq!(
        port.shared
            .data
            .lock()
            .unwrap()
            .current
            .as_ref()
            .unwrap()
            .clock
            .tick
            .load(Ordering::Acquire),
        2
    );
    channel.policy(true, false);
    until(|| port.work()["output"]["voices"] == 0);
    let reset = next
        .next(
            "session:replacement",
            "port-fixture",
            1,
            CommitKind::Replacement,
        )
        .unwrap();
    let mut packet = f.packet();
    packet["session"] = json!("session:replacement");
    channel
        .publish(
            reset.clone(),
            CommitKind::Replacement,
            Some(packet),
            Some(f.reference["resources"].as_array().unwrap().clone()),
        )
        .unwrap();
    assert!(!channel.has_work());
    assert_eq!(
        port.shared
            .data
            .lock()
            .unwrap()
            .current
            .as_ref()
            .unwrap()
            .session,
        "session:port"
    );
    channel.release(&reset).unwrap();
    until(|| channel.report()["consumed"] == 2);
    assert_eq!(
        port.shared
            .data
            .lock()
            .unwrap()
            .current
            .as_ref()
            .unwrap()
            .session,
        "session:replacement"
    );
    channel.policy(false, false);
    until(|| port.work()["output"]["voices"] == 32);
    close(&mut port);
    assert_eq!(channel.report()["closed"], true);
    let late = reset
        .next("session:replacement", "port-fixture", 2, CommitKind::Tick)
        .unwrap();
    channel.publish(late, CommitKind::Tick, None, None).unwrap();
    assert_eq!(channel.report()["cancelled"], 1);
    assert_eq!(port.work()["output"]["voices"], 0);
    assert_eq!(port.work()["output"]["residentBytes"], 0);
}

#[test]
fn direct_audio_released_replacement_never_restarts_queued_old_world_voices() {
    use ai_game_runtime::commit::{CommitIdentity, CommitKind};
    let f = Fixture::new();
    let mut port = f.port();
    f.apply(&mut port);
    let device = inventory(&port);
    assert_eq!(
        receive(request(&port, json!({"op":"select","device":device})))["status"],
        "ready"
    );
    until(|| port.work()["output"]["voices"] == 32);
    let initial = CommitIdentity::initial("session:port", "port-fixture", 1);
    let channel = port.attach_direct(initial.clone()).unwrap();
    until(|| port.work()["output"]["voices"] == 0);
    let initial_starts = f.metrics.lock().unwrap().starts;
    let (entered, started) = mpsc::channel();
    let (release, held) = mpsc::channel();
    f.metrics.lock().unwrap().inventory_block = Some((entered, held));
    let inventory_pending = request(&port, json!({"op":"inventory"}));
    started.recv_timeout(Duration::from_secs(2)).unwrap();
    assert_eq!(f.metrics.lock().unwrap().starts, initial_starts);
    channel.policy(false, false);
    let old = initial
        .next("session:port", "port-fixture", 2, CommitKind::Tick)
        .unwrap();
    channel
        .publish(old.clone(), CommitKind::Tick, None, None)
        .unwrap();
    let reset = old
        .next(
            "session:replacement",
            "port-fixture",
            1,
            CommitKind::Replacement,
        )
        .unwrap();
    let mut packet = f.packet();
    packet["session"] = json!("session:replacement");
    for row in packet["voices"].as_array_mut().unwrap() {
        if !row["state"].is_null() {
            row["state"]["playing"] = json!(false);
        }
    }
    channel
        .publish(
            reset.clone(),
            CommitKind::Replacement,
            Some(packet),
            Some(f.reference["resources"].as_array().unwrap().clone()),
        )
        .unwrap();
    channel.release(&reset).unwrap();
    channel.policy(false, false);
    release.send(()).unwrap();
    receive(inventory_pending);
    until(|| channel.report()["consumed"] == 2);
    assert_eq!(
        port.shared
            .data
            .lock()
            .unwrap()
            .current
            .as_ref()
            .unwrap()
            .session,
        "session:replacement"
    );
    let starts = f.metrics.lock().unwrap().starts;
    close(&mut port);
    assert_eq!(
        starts, initial_starts,
        "Lifecycle release must not restart old-generation voices before the reset is consumed"
    );
}

#[test]
fn direct_audio_header_failure_wakes_paused_simulation_without_window_polling() {
    use ai_game_runtime::commit::CommitKind;
    let f = Fixture::new();
    let mut port = f.port();
    let (program, scene) = crate::audio::admission_tests::tests::fixture();
    let mut worker =
        crate::execution_host::SimulationRunner::open(program.clone(), scene).unwrap();
    worker.take_initial();
    worker.take_initial_ui();
    worker.take_initial_controller();
    port.apply(
        worker.take_initial_audio().unwrap(),
        Some(program["resources"].as_array().unwrap().clone()),
    )
    .unwrap();
    let initial = worker.initial_identity().clone();
    let control = worker
        .activate_dispatch(
            initial.tick,
            ai_game_interaction::audit::NativeInputAudit::default(),
        )
        .unwrap();
    let channel = port.attach_direct(initial.clone()).unwrap();
    control.enable_direct_audio(channel.clone()).unwrap();
    let next = initial
        .next(
            &initial.session,
            &initial.execution_revision,
            initial.tick + 1,
            CommitKind::Tick,
        )
        .unwrap();
    channel.publish(next.clone(),CommitKind::Tick,Some(json!({"session":"session:foreign","execution":next.execution_revision,"tick":next.tick})),None).unwrap();
    until(|| control.report()["failed"] == true);
    assert_eq!(control.report()["tick"], initial.tick);
    assert!(control.resume().is_err());
    assert_eq!(channel.report()["consumed"], 0);
    assert_eq!(channel.report()["cancelled"], 1);
    assert_eq!(channel.report()["failure"], "NATIVE_COMMIT_AUDIO_IDENTITY");
    worker.close().unwrap();
    close(&mut port);
}

#[test]
fn direct_audio_bad_packet_fails_asynchronously_without_mutating_committed_state() {
    use ai_game_runtime::commit::{CommitIdentity, CommitKind};
    let f = Fixture::new();
    let mut port = f.port();
    f.apply(&mut port);
    let initial = CommitIdentity::initial("session:port", "port-fixture", 1);
    let channel = port.attach_direct(initial.clone()).unwrap();
    let before = port.shared.data.lock().unwrap().current.clone().unwrap();
    let next = initial
        .next("session:port", "port-fixture", 2, CommitKind::Tick)
        .unwrap();
    channel.publish(next,CommitKind::Tick,Some(json!({"version":"broken","session":"session:port","execution":"port-fixture","tick":2})),None).unwrap();
    until(|| port.work()["directFailure"].is_string());
    assert_eq!(port.work()["directFailure"], "NATIVE_AUDIO2_RESET_REQUIRED");
    assert!(Arc::ptr_eq(
        &before,
        port.shared.data.lock().unwrap().current.as_ref().unwrap()
    ));
    assert_eq!(before.clock.tick.load(Ordering::Acquire), 1);
    assert!(!channel.can_reserve());
    close(&mut port);
    assert_eq!(channel.report()["retainedBytes"], 0);
}

#[test]
fn player_audio_cursor_trace_records_only_successfully_admitted_rows() {
    let f = Fixture::new();
    let trace = crate::native_audio_cursor_trace::Recorder::new();
    let metrics = f.metrics.clone();
    let mut port = AudioPort::with_backend_and_observation(
        f.root.clone(),
        "host:port".into(),
        move || Mock(metrics),
        Arc::new(|| {}),
        Some(trace.clone()),
    )
    .unwrap();
    f.apply(&mut port);
    let before = trace.report(false, None);
    assert_eq!(before["records"].as_array().unwrap().len(), 32);
    assert!(
        before["records"]
            .as_array()
            .unwrap()
            .iter()
            .all(|r| r["stage"] == "voice-admitted")
    );
    let mut invalid = f.packet();
    invalid["voices"][0]["state"]["positionUnits"] = json!(-1);
    assert!(
        port.apply(
            invalid,
            Some(serde_json::from_value(f.reference["resources"].clone()).unwrap())
        )
        .is_err()
    );
    assert_eq!(trace.report(false, None)["records"], before["records"]);
    close(&mut port);
    assert_eq!(trace.report(true, None)["status"], "complete");
}

#[test]
fn player_audio_port_real_five_second_deadline_keeps_owner_and_cancels_four_queued() {
    let f = Fixture::new();
    let mut p = f.port();
    let id = inventory(&p);
    let (entered, started) = mpsc::channel();
    let (release, held) = mpsc::channel();
    f.metrics.lock().unwrap().activate_block = Some((entered, held));
    let time = Instant::now();
    let active = request(&p, json!({"op":"select","device":id}));
    started.recv_timeout(Duration::from_secs(2)).unwrap();
    let queued: Vec<_> = (0..4)
        .map(|i| {
            request(
                &p,
                if i == 0 {
                    json!({"op":"close"})
                } else {
                    json!({"op":"recover","device":id})
                },
            )
        })
        .collect();
    assert_eq!(p.work()["activeOperations"], 1);
    assert_eq!(p.work()["queuedOperations"], 4);
    let over = receive(request(&p, json!({"op":"inventory"})));
    assert_eq!(over["error"]["code"], "NATIVE_AUDIO_DEVICE_QUEUE_FULL");
    assert!(time.elapsed() < Duration::from_secs(1));
    let r = active.recv_timeout(Duration::from_secs(6)).unwrap();
    assert_eq!(r["error"]["code"], "NATIVE_AUDIO_DEVICE_TIMEOUT");
    assert!(time.elapsed() >= Duration::from_millis(4900));
    assert!(time.elapsed() < Duration::from_millis(5600));
    for r in queued {
        assert_eq!(receive(r)["error"]["code"], "NATIVE_AUDIO_DEVICE_TIMEOUT");
    }
    assert_eq!(p.work()["activeOperations"], 1);
    assert_eq!(p.work()["queuedOperations"], 0);
    assert_eq!(f.metrics.lock().unwrap().creates, 1);
    assert_eq!(f.metrics.lock().unwrap().active, 1);
    let fresh = request(&p, json!({"op":"recover","device":id}));
    thread::sleep(Duration::from_millis(20));
    assert!(fresh.try_recv().is_err());
    assert_eq!(f.metrics.lock().unwrap().creates, 1);
    release.send(()).unwrap();
    let next = receive(fresh);
    assert_eq!(next["status"], "ready");
    assert_eq!(next["generation"], 1);
    assert_eq!(f.metrics.lock().unwrap().creates, 2);
    assert!(
        active.try_recv().is_err(),
        "late native completion cannot reply twice"
    );
    f.metrics.lock().unwrap().signals[0].lose();
    assert_eq!(p.snapshot()["status"], "ready");
    close(&mut p);
}
#[test]
fn player_audio_port_expired_queued_inventory_never_runs_and_stale_dequeue_rejects() {
    let f = Fixture::new();
    let mut p = f.port();
    let (entered, started) = mpsc::channel();
    let (release, held) = mpsc::channel();
    f.metrics.lock().unwrap().inventory_block = Some((entered, held));
    let first = request(&p, json!({"op":"inventory"}));
    started.recv_timeout(Duration::from_secs(2)).unwrap();
    let second = request(&p, json!({"op":"inventory"}));
    let stale_close = request(&p, json!({"op":"close"}));
    release.send(()).unwrap();
    assert!(receive(first)["error"].is_null());
    assert_eq!(
        receive(second)["error"]["code"],
        "NATIVE_AUDIO_INVENTORY_STALE"
    );
    assert_eq!(f.metrics.lock().unwrap().inventories, 1);
    assert_eq!(
        receive(stale_close)["error"]["code"],
        "NATIVE_AUDIO_INVENTORY_STALE"
    );
    let id = inventory(&p);
    for operation in [
        json!({"op":"inventory"}),
        json!({"op":"close"}),
        json!({"op":"select","device":id}),
        json!({"op":"recover","device":id}),
    ] {
        let mut malformed = raw(&p, operation);
        malformed["operation"]["index"] = json!(0);
        assert_eq!(
            receive(p.request(malformed))["error"]["code"],
            "NATIVE_AUDIO_DEVICE_REQUEST"
        );
    }
    close(&mut p);
}
#[test]
fn player_audio_port_pause_and_latest_presentation_coalesce_without_blocking_owner() {
    let f = Fixture::new();
    let mut p = f.port();
    f.apply(&mut p);
    let id = inventory(&p);
    assert_eq!(
        receive(request(&p, json!({"op":"select","device":id})))["status"],
        "ready"
    );
    until(|| p.work()["output"]["voices"] == 32);
    let mut old_cursor = f.metrics.lock().unwrap().voices["voice:neutral-00"]
        .0
        .clone();
    let (entered, started) = mpsc::channel();
    let (release, held) = mpsc::channel();
    f.metrics.lock().unwrap().inventory_block = Some((entered, held));
    let inventory = request(&p, json!({"op":"inventory"}));
    started.recv_timeout(Duration::from_secs(2)).unwrap();
    let now = Instant::now();
    p.clock(2, true).unwrap();
    assert!(old_cursor.next().is_none());
    for revision in 1..=30 {
        p.apply(json!({"version":"native-audio-presentation/2","session":"session:port","execution":"port-fixture","revision":revision,"baseRevision":revision-1,"tick":revision+2,"reset":false,"voices":[],"buses":[{"id":"bus:master","active":true,"state":{"schemaVersion":"native-audio-bus/1","busId":"bus:master","volume":0.5,"muted":false}}],"listener":null,"emitters":[]}),None).unwrap();
    }
    assert!(now.elapsed() < Duration::from_secs(1));
    assert_eq!(p.work()["pendingPresentations"], 1);
    assert_eq!(p.work()["activeOperations"], 1);
    let mut bad = json!({"version":"native-audio-presentation/2","session":"session:port","execution":"port-fixture","revision":31,"baseRevision":30,"tick":33,"reset":false,"voices":[],"buses":[],"listener":null,"emitters":[]});
    bad["unexpected"] = json!(true);
    assert!(p.apply(bad, None).is_err());
    assert_eq!(
        p.state.as_ref().unwrap().clock.tick.load(Ordering::Acquire),
        32
    );
    release.send(()).unwrap();
    assert!(receive(inventory)["error"].is_null());
    until(|| p.work()["pendingPresentations"] == 0 && p.work()["output"]["voices"] == 0);
    p.clock(32, false).unwrap();
    until(|| p.work()["output"]["voices"] == 32);
    assert_eq!(p.work()["output"]["decodes"], 4);
    assert_eq!(f.metrics.lock().unwrap().starts, 64);
    for (_, gain) in f.metrics.lock().unwrap().voices.values() {
        assert!((*gain - 0.0125).abs() < 1e-7);
    }
    assert!(p.clock(31, false).is_err());
    drop(old_cursor);
    close(&mut p);
    assert_eq!(p.work()["output"]["residentBytes"], 0);
}

#[test]
fn player_audio_short_start_stopped_during_owner_stall_has_terminal_receipt() {
    let f = Fixture::new();
    let mut port = f.port();
    let (entered, started) = mpsc::channel();
    let (release, held) = mpsc::channel();
    f.metrics.lock().unwrap().inventory_block = Some((entered, held));
    let inventory = request(&port, json!({"op":"inventory"}));
    started.recv_timeout(Duration::from_secs(2)).unwrap();
    let mut initial = f.packet();
    for row in initial["voices"].as_array_mut().unwrap() {
        row["state"]["playing"] = json!(false);
    }
    initial["voices"][0]["state"]["playing"] = json!(true);
    initial["voices"][0]["state"]["loop"] = json!(false);
    initial["voices"][0]["state"]["playSequence"] = json!(1);
    port.apply(
        initial.clone(),
        Some(serde_json::from_value(f.reference["resources"].clone()).unwrap()),
    )
    .unwrap();
    port.clock(1, false).unwrap();
    let mut stopped = initial["voices"][0].clone();
    stopped["state"]["playing"] = json!(false);
    port.apply(json!({"version":"native-audio-presentation/2","session":"session:port","execution":"port-fixture",
        "revision":1,"baseRevision":0,"tick":2,"reset":false,"voices":[stopped],"buses":[],"listener":null,"emitters":[]}),None).unwrap();
    release.send(()).unwrap();
    assert!(receive(inventory)["error"].is_null());
    until(|| port.work()["pendingPresentations"] == 0);
    close(&mut port);
    assert_eq!(f.metrics.lock().unwrap().starts, 0);
    let work = port.work();
    assert_eq!(
        work["delivery"]["accepted"], 1,
        "Short sound was accepted but has no tracked terminal outcome: {work}"
    );
    assert_eq!(work["delivery"]["rejected"], 1);
    assert_eq!(work["delivery"]["pending"], 0);
    let receipts = port.take_delivery_receipts();
    assert_eq!(receipts.len(), 1);
    assert_eq!(
        receipts[0],
        json!({"version":"native-audio-delivery/1","sequence":1,
        "session":"session:port","execution":"port-fixture","revision":0,"tick":1,
        "voice":initial["voices"][0]["id"],"clip":initial["voices"][0]["state"]["clipId"],
        "playSequence":1,"status":"rejected","code":"NATIVE_AUDIO_DELIVERY_SUPERSEDED"})
    );
    assert!(port.take_delivery_receipts().is_empty());
}

fn one_voice(f: &Fixture, p: &mut AudioPort) {
    let mut packet = f.packet();
    for row in packet["voices"].as_array_mut().unwrap().iter_mut().skip(1) {
        row["state"]["playing"] = json!(false);
    }
    p.apply(
        packet,
        Some(serde_json::from_value(f.reference["resources"].clone()).unwrap()),
    )
    .unwrap();
    p.clock(1, false).unwrap();
}

#[test]
fn player_audio_delivery_capacity_refusal_preserves_clock_and_releases_only_read_receipts() {
    let f = Fixture::new();
    let mut p = f.port();
    let resources: Vec<Value> = serde_json::from_value(f.reference["resources"].clone()).unwrap();
    let mut packet = f.packet();
    for n in 0..8 {
        packet["revision"] = json!(n);
        packet["tick"] = json!(n + 1);
        for row in packet["voices"].as_array_mut().unwrap() {
            row["state"]["playSequence"] = json!(n + 1);
        }
        p.apply(packet.clone(), Some(resources.clone())).unwrap();
    }
    assert_eq!(p.work()["delivery"]["accepted"], 256);
    assert_eq!(p.work()["delivery"]["retained"], 256);
    let before = p.state.as_ref().unwrap().clone();
    packet["revision"] = json!(8);
    packet["tick"] = json!(9);
    for row in packet["voices"].as_array_mut().unwrap() {
        row["state"]["playSequence"] = json!(9);
    }
    assert_eq!(
        p.apply(packet.clone(), Some(resources.clone()))
            .unwrap_err(),
        "NATIVE_AUDIO_DELIVERY_QUEUE_FULL"
    );
    assert!(Arc::ptr_eq(p.state.as_ref().unwrap(), &before));
    assert_eq!(before.clock.tick.load(Ordering::Acquire), 8);
    assert_eq!(before.clock.revision.load(Ordering::Acquire), 7);
    assert_eq!(p.work()["delivery"]["accepted"], 256);
    assert_eq!(p.work()["delivery"]["capacityRejections"], 1);
    let receipts = p.take_delivery_receipts();
    assert_eq!(receipts.len(), 224);
    for (i, r) in receipts.iter().enumerate() {
        assert_eq!(r["sequence"], i + 1);
        assert_eq!(r["status"], "rejected");
    }
    assert_eq!(p.work()["delivery"]["retained"], 32);
    p.apply(packet, Some(resources)).unwrap();
    p.apply(json!({"version":"native-audio-presentation/2","session":"session:port","execution":"port-fixture",
        "revision":9,"baseRevision":8,"tick":10,"reset":false,"voices":[],"buses":[],"listener":null,"emitters":[]}),None).unwrap();
    assert_eq!(
        p.work()["delivery"]["accepted"],
        288,
        "Identical voice timelines must not create new playback attempts"
    );
    close(&mut p);
    let rest = p.take_delivery_receipts();
    assert_eq!(rest.len(), 64);
    assert_eq!(rest[0]["sequence"], 225);
    assert_eq!(rest[63]["sequence"], 288);
    assert_eq!(p.work()["delivery"]["acknowledged"], 288);
    assert_eq!(p.work()["delivery"]["pending"], 0);
}

#[test]
fn player_audio_delivery_pending_deadline_and_explicit_recovery_get_distinct_receipts() {
    let f = Fixture::new();
    let mut p = f.port();
    one_voice(&f, &mut p);
    until(|| p.work()["delivery"]["rejected"] == 1);
    let receipts = p.take_delivery_receipts();
    assert_eq!(receipts.len(), 1);
    assert_eq!(receipts[0]["code"], "NATIVE_AUDIO_DELIVERY_TIMEOUT");
    assert_eq!(receipts[0]["sequence"], 1);
    let id = inventory(&p);
    assert_eq!(
        receive(request(&p, json!({"op":"select","device":id})))["status"],
        "ready"
    );
    until(|| p.work()["delivery"]["started"] == 1);
    let receipts = p.take_delivery_receipts();
    assert_eq!(receipts.len(), 1);
    assert_eq!(receipts[0]["status"], "device-started");
    assert_eq!(receipts[0]["sequence"], 2);
    assert_eq!(f.metrics.lock().unwrap().starts, 1);
    close(&mut p);
    assert!(p.take_delivery_receipts().is_empty());
}

#[test]
fn player_audio_delivery_native_start_timeout_keeps_owner_until_return_and_silences_cursor() {
    let f = Fixture::new();
    let mut p = f.port();
    one_voice(&f, &mut p);
    let id = inventory(&p);
    let (entered, started) = mpsc::channel();
    let (release, held) = mpsc::channel();
    f.metrics.lock().unwrap().start_block = Some((entered, held));
    assert_eq!(
        receive(request(&p, json!({"op":"select","device":id})))["status"],
        "ready"
    );
    started.recv_timeout(Duration::from_secs(3)).unwrap();
    let mut cursor = f
        .metrics
        .lock()
        .unwrap()
        .voices
        .values()
        .next()
        .unwrap()
        .0
        .clone();
    assert!(cursor.next().is_some());
    until(|| p.shared.delivery.deadline().is_none());
    assert!(
        cursor.next().is_none(),
        "Cancelled source must be inaudible even before native call returns"
    );
    assert_eq!(p.work()["delivery"]["pending"], 1);
    assert_eq!(p.work()["delivery"]["rejected"], 0);
    assert_eq!(p.work()["delivery"]["retained"], 1);
    assert!(p.take_delivery_receipts().is_empty());
    p.request_shutdown();
    assert!(!p.is_finished());
    release.send(()).unwrap();
    until(|| p.is_finished());
    p.finish().unwrap();
    let receipts = p.take_delivery_receipts();
    assert_eq!(receipts.len(), 1);
    assert_eq!(receipts[0]["code"], "NATIVE_AUDIO_DELIVERY_TIMEOUT");
    assert_eq!(receipts[0]["status"], "rejected");
    assert_eq!(p.work()["delivery"]["started"], 0);
    assert!(cursor.next().is_none());
    assert_eq!(f.metrics.lock().unwrap().active, 0);
}

#[test]
fn player_audio_delivery_device_commit_failure_is_not_a_start_acknowledgement() {
    let f = Fixture::new();
    let mut p = f.port();
    one_voice(&f, &mut p);
    let id = inventory(&p);
    f.metrics.lock().unwrap().commit_fail = true;
    receive(request(&p, json!({"op":"select","device":id})));
    until(|| p.work()["delivery"]["rejected"] == 1);
    let receipts = p.take_delivery_receipts();
    assert_eq!(receipts.len(), 1);
    assert_eq!(receipts[0]["code"], "NATIVE_AUDIO_DELIVERY_OUTPUT_FAILED");
    assert_eq!(p.work()["delivery"]["started"], 0);
    close(&mut p);
}

#[test]
fn player_audio_delivery_session_replacement_and_elapsed_short_sound_have_explicit_outcomes() {
    let f = Fixture::new();
    let mut p = f.port();
    one_voice(&f, &mut p);
    let mut replacement = f.packet();
    replacement["session"] = json!("session:replacement");
    for row in replacement["voices"]
        .as_array_mut()
        .unwrap()
        .iter_mut()
        .skip(1)
    {
        row["state"]["playing"] = json!(false);
    }
    replacement["voices"][0]["state"]["loop"] = json!(false);
    p.apply(
        replacement,
        Some(serde_json::from_value(f.reference["resources"].clone()).unwrap()),
    )
    .unwrap();
    p.clock(9999, false).unwrap();
    let receipts = p.take_delivery_receipts();
    assert_eq!(receipts.len(), 2);
    assert_eq!(receipts[0]["session"], "session:port");
    assert_eq!(
        receipts[0]["code"],
        "NATIVE_AUDIO_DELIVERY_SESSION_REPLACED"
    );
    assert_eq!(receipts[1]["session"], "session:replacement");
    assert_eq!(receipts[1]["code"], "NATIVE_AUDIO_DELIVERY_EXPIRED");
    assert_eq!(f.metrics.lock().unwrap().starts, 0);
    close(&mut p);
}

#[test]
fn player_audio_delivery_decode_failure_terminates_the_accepted_intent() {
    let f = Fixture::new();
    let mut p = f.port();
    let clip = f.packet()["voices"][0]["state"]["clipId"].clone();
    let resource = f.reference["resources"]
        .as_array()
        .unwrap()
        .iter()
        .find(|r| r["id"] == clip)
        .unwrap();
    std::fs::write(
        f.root.join(resource["projectPath"].as_str().unwrap()),
        b"invalid wave",
    )
    .unwrap();
    one_voice(&f, &mut p);
    let id = inventory(&p);
    receive(request(&p, json!({"op":"select","device":id})));
    until(|| p.work()["delivery"]["rejected"] == 1);
    let receipts = p.take_delivery_receipts();
    assert_eq!(receipts.len(), 1);
    assert_eq!(receipts[0]["code"], "NATIVE_AUDIO_DELIVERY_OUTPUT_FAILED");
    assert_eq!(p.work()["delivery"]["started"], 0);
    assert!(p.work()["diagnostic"].is_string());
    assert_eq!(f.metrics.lock().unwrap().starts, 0);
    close(&mut p);
}

#[test]
fn player_audio_delivery_changed_content_under_same_voice_identity_is_new_attempt() {
    let f = Fixture::new();
    let mut p = f.port();
    one_voice(&f, &mut p);
    let mut replacement = f.packet();
    replacement["revision"] = json!(1);
    replacement["tick"] = json!(2);
    for row in replacement["voices"]
        .as_array_mut()
        .unwrap()
        .iter_mut()
        .skip(1)
    {
        row["state"]["playing"] = json!(false);
    }
    let mut resources = f.reference["resources"].as_array().unwrap().clone();
    let old_hash = resources[0]["sourceHash"].clone();
    for resource in &mut resources {
        if resource["sourceHash"] == old_hash {
            resource["sourceHash"] = json!("a".repeat(64));
        }
    }
    for clip in replacement["source"]["clips"].as_array_mut().unwrap() {
        if clip["sha256"] == old_hash {
            clip["sha256"] = json!("a".repeat(64));
        }
    }
    p.apply(replacement, Some(resources)).unwrap();
    let summary = p.work()["delivery"].clone();
    close(&mut p);
    assert_eq!(
        summary["accepted"], 2,
        "Changed content must not reuse the original delivery receipt"
    );
    assert_eq!(summary["rejected"], 1);
    let receipts = p.take_delivery_receipts();
    assert_eq!(receipts.len(), 2);
    assert_eq!(receipts[0]["code"], "NATIVE_AUDIO_DELIVERY_SUPERSEDED");
    assert_eq!(receipts[1]["revision"], 1);
    assert_eq!(receipts[1]["code"], "NATIVE_AUDIO_DELIVERY_CLOSED");
}

#[test]
fn player_audio_delivery_late_automatic_selection_cannot_retry_rejected_intent() {
    let f = Fixture::new();
    let mut p = f.port();
    let inventory = receive(p.startup_request(raw(&p, json!({"op":"inventory"}))));
    assert!(inventory["error"].is_null());
    let id = inventory["devices"][0]["id"].clone();
    one_voice(&f, &mut p);
    until(|| p.work()["delivery"]["rejected"] == 1);
    let initial = p.take_delivery_receipts();
    assert_eq!(initial.len(), 1);
    assert_eq!(initial[0]["code"], "NATIVE_AUDIO_DELIVERY_TIMEOUT");
    let automatic = receive(p.startup_request(raw(&p, json!({"op":"select","device":id}))));
    assert_eq!(automatic["status"], "ready");
    until(|| p.work()["activeOperations"] == 0);
    let summary = p.work()["delivery"].clone();
    let explicit = receive(request(&p, json!({"op":"recover","device":id})));
    assert_eq!(explicit["status"], "ready");
    until(|| p.work()["delivery"]["started"] == 1);
    let recovered = p.take_delivery_receipts();
    close(&mut p);
    assert_eq!(
        summary["accepted"], 1,
        "A late automatic callback must not create a retry"
    );
    assert_eq!(summary["pending"], 0);
    assert_eq!(recovered.len(), 1);
    assert_eq!(recovered[0]["sequence"], 2);
    assert_eq!(recovered[0]["status"], "device-started");
}
#[test]
fn player_audio_port_failed_close_keeps_owner_for_explicit_retry() {
    let f = Fixture::new();
    let mut p = f.port();
    let id = inventory(&p);
    receive(request(&p, json!({"op":"select","device":id})));
    f.metrics.lock().unwrap().close_fail = true;
    let r = receive(request(&p, json!({"op":"close"})));
    assert_eq!(r["status"], "failed");
    assert_eq!(p.work()["ownerFinished"], false);
    assert_eq!(f.metrics.lock().unwrap().active, 1);
    assert_eq!(
        receive(request(&p, json!({"op":"recover","device":id})))["error"]["code"],
        "NATIVE_AUDIO_DEVICE_CLOSED"
    );
    f.metrics.lock().unwrap().close_fail = false;
    close(&mut p);
    assert_eq!(f.metrics.lock().unwrap().active, 0);
}
#[test]
fn player_audio_port_shutdown_is_nonblocking_during_native_activation() {
    let f = Fixture::new();
    let mut p = f.port();
    let id = inventory(&p);
    let (entered, started) = mpsc::channel();
    let (release, held) = mpsc::channel();
    f.metrics.lock().unwrap().activate_block = Some((entered, held));
    let active = request(&p, json!({"op":"select","device":id}));
    started.recv_timeout(Duration::from_secs(2)).unwrap();
    let before = Instant::now();
    assert_eq!(p.finish().unwrap_err(), "NATIVE_AUDIO_CLOSE_PENDING");
    assert!(before.elapsed() < Duration::from_millis(100));
    assert!(!f.metrics.lock().unwrap().signals[0].live());
    release.send(()).unwrap();
    assert_eq!(
        receive(active)["error"]["code"],
        "NATIVE_AUDIO_DEVICE_TIMEOUT"
    );
    until(|| p.work()["ownerFinished"] == true);
    until(|| p.finish().is_ok());
    assert_eq!(p.snapshot()["status"], "closed");
    assert_eq!(f.metrics.lock().unwrap().active, 0);
}
#[test]
fn player_audio_port_owner_initialization_failure_drains_waiters() {
    let root = std::env::temp_dir().join(format!(
        "missing-audio-root-{}",
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    let mut p = AudioPort::with_backend(root, "host:port".into(), || {
        Mock(Arc::new(Mutex::new(Metrics::default())))
    })
    .unwrap();
    let r = receive(request(&p, json!({"op":"inventory"})));
    assert!(!r["error"].is_null());
    until(|| p.work()["ownerFinished"] == true);
    assert_eq!(p.snapshot()["status"], "failed");
    until(|| p.finish().is_ok());
}

#[path="mobile_audio_tests.rs"]
mod mobile_tests;
