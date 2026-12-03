use super::*;
use crate::ai_game_audio::device::Backend;
use crate::ai_game_audio::device::Endpoint;
use crate::ai_game_audio::device::Signal;
use crate::ai_game_audio::device_port::Device;
use crate::ai_game_audio::residency::PcmSource;
use crate::audio::service::AudioService;
use ai_game_platform_api::audio::EndpointInfo;
use base64::Engine;
use std::{
    collections::BTreeMap,
    sync::{
        Mutex,
        atomic::{AtomicU64, Ordering},
    },
    time::{SystemTime, UNIX_EPOCH},
};
#[derive(Default)]
struct Metrics {
    inventory_block: Option<(std::sync::mpsc::Sender<()>, std::sync::mpsc::Receiver<()>)>,
    no_default: bool,
    close_fail: bool,
    creates: Vec<String>,
    voices: BTreeMap<String, (PcmSource, f32)>,
    signals: Vec<Signal>,
    active: usize,
    starts: usize,
}
#[derive(Clone)]
struct Mock(Arc<Mutex<Metrics>>);
struct Output {
    m: Arc<Mutex<Metrics>>,
    active: bool,
}
impl Backend for Mock {
    type Output = Output;
    fn inventory(&mut self) -> Result<Vec<EndpointInfo>, String> {
        let block = self.0.lock().unwrap().inventory_block.take();
        if let Some((entered, release)) = block {
            entered.send(()).unwrap();
            release.recv_timeout(Duration::from_secs(10)).unwrap();
        }
        let none = self.0.lock().unwrap().no_default;
        Ok(vec![
            EndpointInfo {
                key: "private:other".into(),
                label: "same label".into(),
                is_default: false,
                available: true,
            },
            EndpointInfo {
                key: "private:default".into(),
                label: "same label".into(),
                is_default: !none,
                available: true,
            },
        ])
    }
    fn create(&mut self, key: &str, signal: Signal) -> Result<Output, String> {
        let mut m = self.0.lock().unwrap();
        m.creates.push(key.into());
        m.signals.push(signal);
        Ok(Output {
            m: self.0.clone(),
            active: false,
        })
    }
}
impl Endpoint for Output {
    fn activate(&mut self) -> Result<(), String> {
        let mut m = self.m.lock().unwrap();
        assert_eq!(m.active, 0);
        m.active = 1;
        self.active = true;
        Ok(())
    }
    fn retire(&mut self) -> Result<(), String> {
        let mut m = self.m.lock().unwrap();
        if m.close_fail {
            return Err("injected retirement failure".into());
        }
        if self.active {
            m.active = 0;
            self.active = false;
        }
        Ok(())
    }
}
impl Device for Output {
    fn start(&mut self, id: &str, source: PcmSource, gain: f32) -> Result<(), String> {
        let mut m = self.m.lock().unwrap();
        assert!(m.voices.insert(id.into(), (source, gain)).is_none());
        m.starts += 1;
        Ok(())
    }
    fn stop(&mut self, id: &str) {
        self.m.lock().unwrap().voices.remove(id);
    }
    fn gain(&mut self, id: &str, gain: f32) {
        self.m.lock().unwrap().voices.get_mut(id).unwrap().1 = gain;
    }
}
struct Fixture {
    root: PathBuf,
    reference: Value,
    metrics: Arc<Mutex<Metrics>>,
    wakes: Arc<AtomicU64>,
}
impl Fixture {
    fn new() -> Self {
        let root = std::env::temp_dir().join(format!(
            "r16-app-audio-{}-{}",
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
            metrics: Default::default(),
            wakes: Default::default(),
        }
    }
    fn host(&self) -> Host {
        let m = self.metrics.clone();
        let wake = self.wakes.clone();
        Host::from_port(
            AudioPort::with_backend_and_wake(
                self.root.clone(),
                "host:app".into(),
                move || Mock(m),
                Arc::new(move || {
                    wake.fetch_add(1, Ordering::AcqRel);
                }),
            )
            .unwrap(),
        )
    }
    fn packet(&self) -> Value {
        let mut p = self.reference["steps"][0]["expected"].clone();
        p.as_object_mut().unwrap().remove("resources");
        for (k, v) in [
            ("version", json!("native-audio-presentation/2")),
            ("session", json!("session:app")),
            ("execution", json!("app-fixture")),
            ("tick", json!(1)),
            ("revision", json!(0)),
            ("reset", json!(true)),
        ] {
            p[k] = v;
        }
        p
    }
    fn resources(&self) -> Vec<Value> {
        serde_json::from_value(self.reference["resources"].clone()).unwrap()
    }
    fn app(&self) -> crate::GameHost {
        let package=serde_json::from_value(json!({"schemaVersion":"3.0.0","sdkVersion":"game-sdk/2","kind":"ai-game-studio/player-package","project":{"id":"fixture:game","name":"Audio app","version":"1"},"scene":{"id":"scene:audio","space":"2d","objects":[]},"runtime":{"tickRate":60,"manifest":{},"modules":[],"memoryBytes":67108864,"stackBytes":1048576}})).unwrap();
        let mut app = crate::GameHost::new(package, self.root.clone());
        app.audio.device = Some(AudioService::from_v2(self.host()));
        app.tick = 1;
        let mut resources = self.resources();
        resources.push(json!({"id":"image:unrelated","kind":"image","projectPath":"assets/ui.png","sourceHash":"f".repeat(64)}));
        app.accept_native_audio(self.packet(), Some(resources));
        app
    }
}
impl Drop for Fixture {
    fn drop(&mut self) {
        let temp = std::env::temp_dir().canonicalize().unwrap();
        assert!(self.root.starts_with(&temp) && self.root != temp);
        std::fs::remove_dir_all(&self.root).unwrap();
    }
}
fn until(mut test: impl FnMut() -> bool) {
    let deadline = Instant::now() + Duration::from_secs(10);
    while !test() {
        assert!(Instant::now() < deadline, "host progress timeout");
        std::thread::sleep(Duration::from_millis(2));
    }
}
fn ready(host: &mut Host) {
    until(|| {
        host.flush().unwrap();
        host.observation()["device"]["status"] == "ready"
    });
}
fn raw(snapshot: &Value, op: Value) -> Value {
    json!({"protocol":"native-audio-device/1","requestId":"request:app","hostSession":snapshot["hostSession"],"inventoryRevision":snapshot["inventoryRevision"],"operation":op})
}

#[test]
fn player_audio_host_flush_receives_each_attempt_and_bounds_only_consumed_history() {
    let f = Fixture::new();
    let mut host = f.host();
    ready(&mut host);
    for n in 0..10 {
        let mut packet = f.packet();
        packet["revision"] = json!(n);
        packet["tick"] = json!(n + 1);
        for row in packet["voices"].as_array_mut().unwrap() {
            row["state"]["playSequence"] = json!(n + 1);
        }
        host.apply(packet, Some(f.resources())).unwrap();
        host.clock(n + 1, false);
        until(|| {
            host.flush().unwrap();
            host.observation()["work"]["delivery"]["acknowledged"] == 32 * (n + 1)
        });
        assert_eq!(
            host.observation()["work"]["delivery"]["started"],
            32 * (n + 1)
        );
        assert_eq!(host.observation()["work"]["delivery"]["rejected"], 0);
    }
    let observation = host.observation();
    assert_eq!(observation["work"]["delivery"]["retained"], 0);
    assert_eq!(observation["deliveryHistoryTruncated"], 64);
    let receipts = observation["deliveryReceipts"].as_array().unwrap();
    assert_eq!(receipts.len(), 256);
    assert_eq!(receipts[0]["sequence"], 65);
    assert_eq!(receipts[255]["sequence"], 320);
    for _ in 0..4 {
        host.flush().unwrap();
    }
    assert_eq!(
        host.observation()["deliveryReceipts"],
        observation["deliveryReceipts"]
    );
    host.request_close();
    until(|| host.is_finished());
    host.finish().unwrap();
    assert_eq!(host.observation()["work"]["delivery"]["pending"], 0);
}

#[test]
fn player_projection_refresh_preserves_audio2_revision_chain_on_ordinary_host() {
    let f = Fixture::new();
    let (mut bundle, scene) = crate::audio::admission_tests::tests::fixture();
    bundle["program"]["systems"][0]["writable"] =
        json!([{"object":"fixture:voice-0","component":"instance:audio"}]);
    bundle["program"]["modules"][0]["code"] = json!(
        "exports.run={onFixedUpdate(ctx){if(ctx.tick===0)ctx.controlAudio({voice:'voice:neutral-00',control:{op:'play',clip:'clip:tone-0',looping:true}});ctx.controlAudio({voice:'voice:neutral-00',control:{op:'volume',value:(ctx.tick+1)/10}});}};"
    );
    let package=serde_json::from_value(json!({"schemaVersion":"3.0.0","sdkVersion":"game-sdk/2","kind":"ai-game-studio/player-package",
        "project":{"id":"fixture:refresh-audio","name":"Refresh audio","version":"1"},"scene":scene,"inputActions":[],
        "runtime":{"tickRate":60,"manifest":{},"modules":[],"memoryBytes":67108864,"stackBytes":1048576,"native":bundle}})).unwrap();
    let mut app = crate::GameHost::new(package, f.root.clone());
    let mut worker = crate::execution_host::SimulationRunner::open(bundle, scene).unwrap();
    app.view.snapshot = worker.take_initial().map(Into::into);
    app.audio.device = Some(AudioService::from_v2(f.host()));
    app.accept_native_audio(worker.take_initial_audio().unwrap(), Some(f.resources()));
    let control = worker
        .activate_dispatch(0, app.interaction.audit.clone())
        .unwrap();
    app.native_worker = Some(worker);
    app.application.schedule.bind(control.clone());
    control.stop_at(Some(3));
    control.resume().unwrap();
    until(|| {
        let report = control.report();
        assert_eq!(report["failed"], false, "{report}");
        report["tick"] == 3
    });
    app.view.snapshot = None;
    until(|| {
        app.poll_native_window(Duration::from_nanos(16_666_667))
            .unwrap();
        app.tick == 3 && app.native_projection_recovery.is_none()
    });
    let stats = serde_json::to_value(&app.native_projection_stats).unwrap();
    assert_eq!(stats["completed"], 1);
    assert_eq!(stats["frames"], 3);
    assert_eq!(stats["audioPackets"], 3);
    assert!(
        app.audio.failure.is_none(),
        "missing intermediate packets would fail the audio2 baseRevision chain"
    );
    app.audio.device.as_mut().unwrap().clock(3, false);
    until(|| {
        app.audio.device.as_mut().unwrap().flush().unwrap();
        f.metrics
            .lock()
            .unwrap()
            .voices
            .contains_key("voice:neutral-00")
    });
    assert!(f.metrics.lock().unwrap().starts >= 1);
    app.request_native_cancel().unwrap();
    until(|| app.poll_native_cancel().unwrap());
    assert!(app.application.is_closed() && app.audio.device.is_none());
}
fn close(host: &mut Host) {
    host.request_close();
    until(|| host.is_finished());
    host.finish().unwrap();
}

#[test]
fn player_audio_app_default_identity_loss_and_explicit_recovery() {
    let f = Fixture::new();
    let mut h = f.host();
    h.apply(f.packet(), Some(f.resources())).unwrap();
    h.clock(1, false);
    ready(&mut h);
    until(|| {
        h.flush().unwrap();
        h.observation()["work"]["output"]["voices"] == 32
    });
    assert_eq!(f.metrics.lock().unwrap().creates, vec!["private:default"]);
    assert!(f.wakes.load(Ordering::Acquire) > 0);
    let wake = f.wakes.load(Ordering::Acquire);
    let signal = f.metrics.lock().unwrap().signals[0].clone();
    signal.lose();
    assert!(f.wakes.load(Ordering::Acquire) > wake);
    h.flush().unwrap();
    assert_eq!(h.observation()["device"]["status"], "unavailable");
    assert_eq!(
        h.observation()["diagnostic"]["code"],
        "NATIVE_AUDIO_DEVICE_UNAVAILABLE"
    );
    assert_eq!(
        f.metrics.lock().unwrap().creates.len(),
        1,
        "no automatic fallback"
    );
    let s = h.observation()["device"].clone();
    let r = h
        .device_request(raw(&s, json!({"op":"recover","device":s["selected"]})))
        .recv_timeout(Duration::from_secs(2))
        .unwrap();
    assert_eq!(r["generation"], 2);
    ready(&mut h);
    assert!(h.observation()["diagnostic"].is_null());
    close(&mut h);
}
#[test]
fn player_audio_app_no_default_is_observable_and_explicit_selection_works() {
    let f = Fixture::new();
    f.metrics.lock().unwrap().no_default = true;
    let mut h = f.host();
    until(|| {
        h.flush().unwrap();
        h.observation()["startupPending"] == false
    });
    assert_eq!(
        h.observation()["diagnostic"]["code"],
        "NATIVE_AUDIO_DEFAULT_UNAVAILABLE"
    );
    assert!(f.metrics.lock().unwrap().creates.is_empty());
    let s = h.observation()["device"].clone();
    let id = s["devices"][0]["id"].clone();
    let r = h
        .device_request(raw(&s, json!({"op":"select","device":id})))
        .recv_timeout(Duration::from_secs(2))
        .unwrap();
    assert!(r["error"].is_null());
    ready(&mut h);
    assert!(h.observation()["diagnostic"].is_null());
    close(&mut h);
}
#[test]
fn player_audio_app_committed_frame_pause_and_reset_retain_clock_ownership() {
    let f = Fixture::new();
    let mut app = f.app();
    until(|| {
        app.sync_native_audio();
        f.metrics.lock().unwrap().voices.len() == 32
    });
    assert!(app.audio.failure.is_none());
    let mut old = f.metrics.lock().unwrap().voices["voice:neutral-00"]
        .0
        .clone();
    app.application.schedule.pause(Instant::now());
    app.sync_native_audio();
    assert!(old.next().is_none());
    until(|| {
        app.sync_native_audio();
        f.metrics.lock().unwrap().voices.is_empty()
    });
    app.application.schedule
        .resume(Instant::now(), &mut app.last_tick)
        .unwrap();
    app.sync_native_audio();
    until(|| {
        app.sync_native_audio();
        f.metrics.lock().unwrap().voices.len() == 32
    });
    assert!(
        old.next().is_none(),
        "retired playback token must never revive"
    );
    let before = f.metrics.lock().unwrap().voices["voice:neutral-00"].1;
    let mut master = f.packet()["buses"]
        .as_array()
        .unwrap()
        .iter()
        .find(|b| b["id"] == "bus:master")
        .unwrap()
        .clone();
    master["state"]["volume"] = json!(master["state"]["volume"].as_f64().unwrap() * 0.5);
    let packet = json!({"version":"native-audio-presentation/2","session":"session:app","execution":"app-fixture","tick":2,"revision":1,"baseRevision":0,"reset":false,"voices":[],"buses":[master],"listener":null,"emitters":[]});
    let base =
        ai_game_runtime::commit::CommitIdentity::initial("session:app", "app-fixture", 1);
    let mut snapshot = json!({"payload":{"activeSceneId":"scene:audio","drawables":[],"cameras":[],"lights":[],"resources":[]}});
    ai_game_presentation::frame::stamp(&mut snapshot, &base);
    app.view.snapshot = Some(snapshot.into());
    let identity = base
        .next(
            "session:app",
            "app-fixture",
            2,
            ai_game_runtime::commit::CommitKind::Tick,
        )
        .unwrap();
    app.commit_native_frame(ai_game_presentation::frame::CommittedFrame {
        reliable: ai_game_presentation::frame::ReliableOutput {
                game_pause: None,
            input_rejections: vec![],
            ui: BTreeMap::new(),
            persistence_requests: vec![],
            persistence_inputs: vec![],
        },
        visual: None,
        preparation: None,
        shared_snapshot: None,
        render_versions: None,
        identity,
        render_base: Some(base),
        controller: None,
        audio: Some(packet),
        snapshot: None,
    })
    .unwrap();
    until(|| {
        app.sync_native_audio();
        (f.metrics.lock().unwrap().voices["voice:neutral-00"].1 - before * 0.5).abs() < 1e-7
    });
    let mut stale = f.metrics.lock().unwrap().voices["voice:neutral-00"]
        .0
        .clone();
    let mut reset = f.packet();
    reset["session"] = json!("session:replacement");
    app.accept_native_audio(reset, Some(f.resources()));
    assert!(stale.next().is_none());
    app.tick = 1;
    until(|| {
        app.sync_native_audio();
        f.metrics.lock().unwrap().starts >= 96
    });
    assert!(stale.next().is_none());
    assert!(app.audio.failure.is_none());
    app.audio.device.as_mut().unwrap().request_close();
    until(|| app.audio.device.as_ref().unwrap().is_finished());
    app.close_native_window().unwrap();
    assert!(app.audio.device.is_none() && app.application.is_closed());
}
#[test]
fn player_audio_app_failed_presentation_keeps_failed_retirement_owner() {
    let f = Fixture::new();
    let mut app = f.app();
    until(|| {
        app.sync_native_audio();
        f.metrics.lock().unwrap().voices.len() == 32
    });
    f.metrics.lock().unwrap().close_fail = true;
    app.accept_native_audio(json!({"version":"native-audio-presentation/2"}), None);
    assert!(app.audio.failure.is_some() && app.audio.device.is_some());
    until(|| {
        app.audio.device.as_ref().unwrap().observation().unwrap()["device"]["status"] == "failed"
    });
    assert!(!app.audio.device.as_ref().unwrap().is_finished());
    assert_eq!(f.metrics.lock().unwrap().active, 1);
    assert!(app.audio.finish().is_err());
    assert!(
        app.audio.device.is_some(),
        "failed close must retain the real owner for retry"
    );
    f.metrics.lock().unwrap().close_fail = false;
    let s = app.audio.device.as_ref().unwrap().observation().unwrap()["device"].clone();
    let r = app
        .audio
        .device
        .as_mut()
        .unwrap()
        .device_request(raw(&s, json!({"op":"close"})))
        .unwrap()
        .recv_timeout(Duration::from_secs(2))
        .unwrap();
    assert_eq!(r["status"], "closed");
    until(|| app.audio.device.as_ref().unwrap().is_finished());
    app.close_native_window().unwrap();
    assert!(app.audio.device.is_none() && app.application.is_closed());
    assert_eq!(f.metrics.lock().unwrap().active, 0);
}

#[test]
fn player_audio_app_deadline_posts_host_event_before_native_completion() {
    let f = Fixture::new();
    let (entered, started) = std::sync::mpsc::channel();
    let (release, held) = std::sync::mpsc::channel();
    f.metrics.lock().unwrap().inventory_block = Some((entered, held));
    let (wake, events) = std::sync::mpsc::sync_channel(64);
    let m = f.metrics.clone();
    let port = AudioPort::with_backend_and_wake(
        f.root.clone(),
        "host:app".into(),
        move || Mock(m),
        Arc::new(move || {
            let _ = wake.try_send(());
        }),
    )
    .unwrap();
    let before = Instant::now();
    let mut host = Host::from_port(port);
    started.recv_timeout(Duration::from_secs(2)).unwrap();
    while events.try_recv().is_ok() {}
    events.recv_timeout(Duration::from_secs(6)).unwrap();
    assert!(before.elapsed() >= Duration::from_millis(4900));
    assert!(before.elapsed() < Duration::from_millis(5600));
    host.flush().unwrap();
    assert_eq!(
        host.observation()["diagnostic"]["code"],
        "NATIVE_AUDIO_DEVICE_TIMEOUT"
    );
    assert_eq!(host.observation()["work"]["activeOperations"], 1);
    assert!(f.metrics.lock().unwrap().creates.is_empty());
    release.send(()).unwrap();
    close(&mut host);
}
