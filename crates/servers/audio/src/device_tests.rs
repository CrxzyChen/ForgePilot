use super::*;
type Controller<B> = super::Controller<B, crate::context::TestContext>;
fn identity() -> Result<String, String> {
    static NEXT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(1);
    Ok(format!(
        "session:{:032x}",
        NEXT.fetch_add(1, Ordering::Relaxed)
    ))
}
use base64::Engine;
use std::{
    path::PathBuf,
    sync::mpsc,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
#[derive(Default)]
struct Metrics {
    operations: Vec<String>,
    rows: Vec<(String, String, bool, bool)>,
    signals: Vec<Signal>,
    voices: BTreeMap<String, (PcmSource, f32)>,
    first: Vec<f32>,
    starts: usize,
    active: usize,
    fail_close: bool,
    fail_activate: bool,
    block: Option<(mpsc::Sender<()>, mpsc::Receiver<()>)>,
}
#[derive(Clone)]
struct TestBackend(Arc<Mutex<Metrics>>);
struct TestEndpoint {
    metrics: Arc<Mutex<Metrics>>,
    signal: Signal,
    active: bool,
}
impl Backend for TestBackend {
    type Output = TestEndpoint;
    fn inventory(&mut self) -> Result<Vec<EndpointInfo>, String> {
        let m = self.0.lock().unwrap();
        Ok(m.rows
            .iter()
            .map(|(k, l, d, a)| EndpointInfo {
                key: k.clone(),
                label: l.clone(),
                is_default: *d,
                available: *a,
            })
            .collect())
    }
    fn create(&mut self, key: &str, signal: Signal) -> Result<TestEndpoint, String> {
        let mut m = self.0.lock().unwrap();
        m.operations.push(format!("create:{key}"));
        m.signals.push(signal.clone());
        Ok(TestEndpoint {
            metrics: self.0.clone(),
            signal,
            active: false,
        })
    }
}
impl Endpoint for TestEndpoint {
    fn activate(&mut self) -> Result<(), String> {
        let (block, fail) = {
            let mut m = self.metrics.lock().unwrap();
            assert_eq!(m.active, 0, "overlapping native devices");
            m.active += 1;
            self.active = true;
            m.operations.push("activate".into());
            (m.block.take(), m.fail_activate)
        };
        if let Some((entered, release)) = block {
            entered.send(()).unwrap();
            release.recv_timeout(Duration::from_secs(10)).unwrap();
        }
        if fail {
            Err("injected activation failure".into())
        } else {
            Ok(())
        }
    }
    fn retire(&mut self) -> Result<(), String> {
        let mut m = self.metrics.lock().unwrap();
        m.operations.push("retire".into());
        if m.fail_close {
            return Err("injected retirement failure".into());
        }
        if self.active {
            m.active -= 1;
            self.active = false;
        }
        Ok(())
    }
}
impl Device for TestEndpoint {
    fn start(&mut self, id: &str, mut source: PcmSource, gain: f32) -> Result<(), String> {
        assert!(self.signal.live());
        let mut m = self.metrics.lock().unwrap();
        m.starts += 1;
        m.first.push(source.next().unwrap());
        assert!(m.voices.insert(id.into(), (source, gain)).is_none());
        Ok(())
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
    state: Arc<State>,
    metrics: Arc<Mutex<Metrics>>,
}
impl Fixture {
    fn new() -> Self {
        let reference: Value = serde_json::from_str(include_str!(
            "../../../../fixtures/engine/runtime/audio2-player-reference.json"
        ))
        .unwrap();
        let root = std::env::temp_dir().join(format!(
            "r16-device-{}-{}",
            std::process::id(),
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(root.join("assets")).unwrap();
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
        let mut packet = reference["steps"][0]["expected"].clone();
        packet.as_object_mut().unwrap().remove("resources");
        for (key, value) in [
            ("version", json!("native-audio-presentation/2")),
            ("session", json!("session:state")),
            ("execution", json!("fixture")),
            ("revision", json!(0)),
            ("tick", json!(1)),
            ("reset", json!(true)),
        ] {
            packet[key] = value;
        }
        let state = Arc::new(
            State::admit(
                None,
                packet,
                Some(serde_json::from_value(reference["resources"].clone()).unwrap()),
            )
            .unwrap(),
        );
        state.clock.paused.store(false, Ordering::Release);
        let metrics = Arc::new(Mutex::new(Metrics {
            rows: vec![
                ("os:private-a".into(), "same label".into(), true, true),
                ("os:private-b".into(), "same label".into(), false, true),
            ],
            ..Default::default()
        }));
        Self {
            root: root.canonicalize().unwrap(),
            state,
            metrics,
        }
    }
    fn controller(&self) -> Controller<TestBackend> {
        let mut c = Controller::new(
            &self.root,
            "host:test",
            TestBackend(self.metrics.clone()),
            Arc::new(|| {}),
            identity,
        )
        .unwrap();
        c.replace(self.state.clone()).unwrap();
        c
    }
}
impl Drop for Fixture {
    fn drop(&mut self) {
        let temp = std::env::temp_dir().canonicalize().unwrap();
        assert!(self.root.starts_with(&temp) && self.root != temp);
        std::fs::remove_dir_all(&self.root).unwrap();
    }
}
fn request(c: &mut Controller<TestBackend>, op: Value) -> Value {
    let snapshot = c.snapshot();
    let r = json!({"protocol":"native-audio-device/1","requestId":"request:test","hostSession":"host:test","inventoryRevision":snapshot["inventoryRevision"],"operation":op});
    c.request(r, &Control::default())
}
fn inventory(c: &mut Controller<TestBackend>) -> String {
    let r = request(c, json!({"op":"inventory"}));
    assert!(r["error"].is_null());
    r["devices"]
        .as_array()
        .unwrap()
        .iter()
        .find(|r| r["isDefault"] == true)
        .unwrap()["id"]
        .as_str()
        .unwrap()
        .into()
}
fn ready(c: &mut Controller<TestBackend>) {
    let deadline = Instant::now() + Duration::from_secs(10);
    loop {
        c.poll().unwrap();
        if c.output.active_count() == 32 {
            return;
        }
        assert!(Instant::now() < deadline);
        std::thread::sleep(Duration::from_millis(1));
    }
}
fn close(c: &mut Controller<TestBackend>) {
    let r = request(c, json!({"op":"close"}));
    assert!(r["error"].is_null());
    assert_eq!(r["status"], "closed");
    assert_eq!(c.output.cache.resident_bytes(), 0);
}

#[test]
fn player_device_v2_exact_requests_reject_without_native_side_effects() {
    let f = Fixture::new();
    let mut c = f.controller();
    let id = inventory(&mut c);
    let valid = json!({"protocol":"native-audio-device/1","requestId":"r","hostSession":"host:test","inventoryRevision":1,"operation":{"op":"select","device":id}});
    let mut invalid = vec![];
    for (field, value) in [
        ("protocol", json!("native-audio-device/2")),
        ("hostSession", json!("host:stale")),
        ("inventoryRevision", json!(0)),
        ("inventoryRevision", json!(-1)),
        ("inventoryRevision", json!(1.5)),
        ("inventoryRevision", json!(SAFE + 1)),
        ("requestId", json!("界".repeat(86))),
    ] {
        let mut r = valid.clone();
        r[field] = value;
        invalid.push(r);
    }
    let mut r = valid.clone();
    r["operation"]["rawEndpoint"] = json!("os:private-a");
    invalid.push(r);
    let mut r = valid.clone();
    r["operation"]["device"] = json!("os:private-a");
    invalid.push(r);
    let mut r = valid.clone();
    r.as_object_mut().unwrap().remove("requestId");
    invalid.push(r);
    let mut r = valid.clone();
    r["operation"]["device"] = Value::Null;
    invalid.push(r);
    for r in invalid {
        assert!(!c.request(r, &Control::default())["error"].is_null());
    }
    assert!(f.metrics.lock().unwrap().operations.is_empty());
    let control = Control::default();
    assert!(c.request(valid.clone(), &control)["error"].is_null());
    assert!(
        !c.request(valid, &control)["error"].is_null(),
        "single-use owner token"
    );
    close(&mut c);
}
#[test]
fn player_device_v2_inventory_identity_revision_and_capacity() {
    let f = Fixture::new();
    let mut c = f.controller();
    let id = inventory(&mut c);
    let first = c.snapshot();
    assert_eq!(first["devices"].as_array().unwrap().len(), 2);
    assert!(!first.to_string().contains("os:private"));
    assert_eq!(inventory(&mut c), id);
    assert_eq!(c.snapshot()["inventoryRevision"], 1);
    f.metrics.lock().unwrap().rows[0].1 = "renamed".into();
    assert_eq!(inventory(&mut c), id);
    assert_eq!(c.snapshot()["inventoryRevision"], 2);
    let before = c.snapshot()["devices"].clone();
    f.metrics
        .lock()
        .unwrap()
        .rows
        .push(("os:private-a".into(), "duplicate".into(), false, true));
    assert!(!request(&mut c, json!({"op":"inventory"}))["error"].is_null());
    assert_eq!(c.snapshot()["devices"], before);
    f.metrics.lock().unwrap().rows = (0..65)
        .map(|i| (format!("private:{i}"), "label".into(), i == 0, true))
        .collect();
    assert!(!request(&mut c, json!({"op":"inventory"}))["error"].is_null());
    assert_eq!(c.snapshot()["inventoryRevision"], 2);
    close(&mut c);
}
#[test]
fn player_device_v2_retirement_failure_retains_owner_and_close_can_retry() {
    let f = Fixture::new();
    let mut c = f.controller();
    let id = inventory(&mut c);
    request(&mut c, json!({"op":"select","device":id}));
    ready(&mut c);
    let old = f.metrics.lock().unwrap().signals[0].clone();
    f.metrics.lock().unwrap().fail_close = true;
    let r = request(&mut c, json!({"op":"recover","device":id}));
    assert_eq!(r["status"], "failed");
    assert_eq!(r["generation"], 1);
    assert!(c.output.device.endpoint.is_some());
    assert_eq!(f.metrics.lock().unwrap().active, 1);
    assert!(!old.live());
    f.metrics.lock().unwrap().fail_close = false;
    let r = request(&mut c, json!({"op":"recover","device":id}));
    assert_eq!(r["generation"], 2);
    ready(&mut c);
    assert_eq!(c.output.cache.work.loads, 4);
    old.lose();
    c.poll().unwrap();
    assert_eq!(c.snapshot()["status"], "ready");
    assert_eq!(c.output.active_count(), 32);
    f.metrics.lock().unwrap().fail_close = true;
    assert_eq!(request(&mut c, json!({"op":"close"}))["status"], "failed");
    assert_eq!(
        request(&mut c, json!({"op":"select","device":id}))["error"]["code"],
        "NATIVE_AUDIO_DEVICE_CLOSED"
    );
    f.metrics.lock().unwrap().fail_close = false;
    close(&mut c);
    assert_eq!(f.metrics.lock().unwrap().active, 0);
}
#[test]
fn player_device_v2_loss_stops_sources_and_explicit_recovery_uses_current_phase() {
    let f = Fixture::new();
    let mut c = f.controller();
    let id = inventory(&mut c);
    request(&mut c, json!({"op":"select","device":id}));
    ready(&mut c);
    let signal = f.metrics.lock().unwrap().signals[0].clone();
    let mut cursor = f.metrics.lock().unwrap().voices["voice:neutral-00"]
        .0
        .clone();
    signal.lose();
    assert!(cursor.next().is_none());
    c.poll().unwrap();
    assert_eq!(c.snapshot()["status"], "unavailable");
    assert_eq!(c.output.active_count(), 0);
    for _ in 0..20 {
        c.poll().unwrap();
    }
    assert_eq!(f.metrics.lock().unwrap().starts, 32);
    f.state.clock.tick.store(31, Ordering::Release);
    let expected = c
        .output
        .cache
        .poll("clip:tone-0")
        .unwrap()
        .unwrap()
        .samples()[24800 * 2];
    assert_eq!(
        request(&mut c, json!({"op":"recover","device":id}))["status"],
        "ready"
    );
    ready(&mut c);
    assert_eq!(f.metrics.lock().unwrap().first[32], expected);
    assert_eq!(f.metrics.lock().unwrap().starts, 64);
    assert_eq!(c.output.cache.work.loads, 4);
    drop(cursor);
    close(&mut c);
}
#[test]
fn player_device_v2_cancelled_activation_cannot_publish_or_overlap() {
    let f = Fixture::new();
    let mut c = f.controller();
    let id = inventory(&mut c);
    let (entered, ready_rx) = mpsc::channel();
    let (release, held) = mpsc::channel();
    f.metrics.lock().unwrap().block = Some((entered, held));
    let control = Arc::new(Control::default());
    let worker_control = control.clone();
    let target = id.clone();
    let worker = std::thread::spawn(move || {
        let reply=c.request(json!({"protocol":"native-audio-device/1","requestId":"r","hostSession":"host:test","inventoryRevision":1,"operation":{"op":"select","device":target}}),&worker_control);
        (c, reply)
    });
    ready_rx.recv_timeout(Duration::from_secs(10)).unwrap();
    control.cancel();
    assert!(!f.metrics.lock().unwrap().signals[0].live());
    assert_eq!(f.metrics.lock().unwrap().active, 1);
    release.send(()).unwrap();
    let (mut c, r) = worker.join().unwrap();
    assert_eq!(r["error"]["code"], "NATIVE_AUDIO_DEVICE_TIMEOUT");
    assert_eq!(r["generation"], 0);
    assert_eq!(f.metrics.lock().unwrap().starts, 0);
    assert!(c.output.device.endpoint.is_some());
    assert_eq!(
        request(&mut c, json!({"op":"recover","device":id}))["generation"],
        1
    );
    ready(&mut c);
    close(&mut c);
}
#[test]
fn player_device_v2_failed_activation_preserves_owner_until_retired() {
    let f = Fixture::new();
    let mut c = f.controller();
    let id = inventory(&mut c);
    f.metrics.lock().unwrap().fail_activate = true;
    assert_eq!(
        request(&mut c, json!({"op":"select","device":id}))["status"],
        "failed"
    );
    assert_eq!(f.metrics.lock().unwrap().active, 1);
    assert!(c.output.device.endpoint.is_some());
    f.metrics.lock().unwrap().fail_activate = false;
    assert_eq!(
        request(&mut c, json!({"op":"recover","device":id}))["generation"],
        1
    );
    ready(&mut c);
    close(&mut c);
}
