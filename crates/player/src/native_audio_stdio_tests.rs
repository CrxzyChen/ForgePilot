use super::*;
use crate::{
    ai_game_audio::device::{Backend, Endpoint, Signal},
    ai_game_audio::device_port::Device,
    ai_game_audio::residency::PcmSource,
    audio::device_session::Host,
    audio::port::AudioPort,
};
use ai_game_platform_api::audio::EndpointInfo;
use std::{
    io::Cursor,
    sync::{Arc, Mutex, mpsc},
    time::{Duration, Instant},
};
type Block = (mpsc::Sender<()>, mpsc::Receiver<()>);
#[derive(Default)]
struct Metrics {
    inventories: usize,
    creates: usize,
    active: usize,
    fail_close: bool,
    inventory_block: Option<Block>,
}
struct BackendFixture(Arc<Mutex<Metrics>>);
struct EndpointFixture {
    metrics: Arc<Mutex<Metrics>>,
    active: bool,
}
impl Backend for BackendFixture {
    type Output = EndpointFixture;
    fn inventory(&mut self) -> Result<Vec<EndpointInfo>, String> {
        let wait = {
            let mut m = self.0.lock().unwrap();
            m.inventories += 1;
            m.inventory_block.take()
        };
        if let Some((entered, release)) = wait {
            entered.send(()).unwrap();
            release.recv_timeout(Duration::from_secs(10)).unwrap();
        }
        Ok(vec![EndpointInfo {
            key: "private:stdio".into(),
            label: "fixture endpoint".into(),
            is_default: true,
            available: true,
        }])
    }
    fn create(&mut self, _: &str, _: Signal) -> Result<EndpointFixture, String> {
        self.0.lock().unwrap().creates += 1;
        Ok(EndpointFixture {
            metrics: self.0.clone(),
            active: false,
        })
    }
}
impl Endpoint for EndpointFixture {
    fn activate(&mut self) -> Result<(), String> {
        let mut m = self.metrics.lock().unwrap();
        assert_eq!(m.active, 0);
        m.active = 1;
        self.active = true;
        Ok(())
    }
    fn retire(&mut self) -> Result<(), String> {
        let mut m = self.metrics.lock().unwrap();
        if m.fail_close {
            return Err("injected close failure".into());
        }
        if self.active {
            m.active = 0;
            self.active = false;
        }
        Ok(())
    }
}
impl Device for EndpointFixture {
    fn start(&mut self, _: &str, _: PcmSource, _: f32) -> Result<(), String> {
        panic!("empty fixture has no voices")
    }
    fn stop(&mut self, _: &str) {}
    fn gain(&mut self, _: &str, _: f32) {}
}
fn fixture() -> (AudioPort, Arc<Mutex<Metrics>>) {
    let m = Arc::new(Mutex::new(Metrics::default()));
    let backend = m.clone();
    (
        AudioPort::with_backend(
            std::env::current_dir().unwrap(),
            "host:stdio".into(),
            move || BackendFixture(backend),
        )
        .unwrap(),
        m,
    )
}
fn request(control: &DeviceControl, id: &str, operation: Value) -> Value {
    let s = control.snapshot();
    json!({"protocol":"native-audio-device/1","requestId":id,"hostSession":s["hostSession"],"inventoryRevision":s["inventoryRevision"],"operation":operation})
}
fn exchange(control: &DeviceControl, raw: &[u8]) -> (Result<(), String>, Vec<Value>) {
    let mut output = vec![];
    let result = serve(control, Cursor::new(raw), &mut output);
    let replies = output
        .split(|b| *b == b'\n')
        .filter(|b| !b.is_empty())
        .map(|line| serde_json::from_slice(line).unwrap())
        .collect();
    (result, replies)
}
fn line(raw: Value) -> Vec<u8> {
    let mut data = serde_json::to_vec(&raw).unwrap();
    data.push(b'\n');
    data
}
fn operation(control: &DeviceControl, op: Value) -> Value {
    let (result, replies) = exchange(control, &line(request(control, "request:stream", op)));
    result.unwrap();
    assert_eq!(replies.len(), 2);
    assert_eq!(replies[0]["requestId"], "device:attached");
    assert_eq!(replies[1].as_object().unwrap().len(), 9);
    replies[1].clone()
}
fn until(test: impl Fn() -> bool) {
    let deadline = Instant::now() + Duration::from_secs(7);
    while !test() {
        assert!(Instant::now() < deadline);
        thread::sleep(Duration::from_millis(2));
    }
}
fn finish(port: &mut AudioPort) {
    port.request_shutdown();
    until(|| port.is_finished());
    port.finish().unwrap();
}

#[test]
fn audio_stdio_exact_human_ai_requests_eof_and_failed_close_retry() {
    let (mut port, metrics) = fixture();
    let c = port.control();
    let inventory = operation(&c, json!({"op":"inventory"}));
    let id = inventory["devices"][0]["id"].clone();
    assert!(!inventory.to_string().contains("private:stdio"));
    let human = request(&c, "human:select", json!({"op":"select","device":id}));
    let (result, replies) = exchange(&c, &line(human));
    result.unwrap();
    assert_eq!(replies[1]["requestId"], "human:select");
    assert_eq!(replies[1]["status"], "ready");
    assert_eq!(
        metrics.lock().unwrap().active,
        1,
        "EOF must not stop output"
    );
    let ai = request(&c, "ai:recover", json!({"op":"recover","device":id}));
    let (result, replies) = exchange(&c, &line(ai));
    result.unwrap();
    assert_eq!(replies[1]["generation"], 2);
    assert_eq!(metrics.lock().unwrap().active, 1);
    metrics.lock().unwrap().fail_close = true;
    let failed = operation(&c, json!({"op":"close"}));
    assert_eq!(failed["status"], "failed");
    assert!(!failed["error"].is_null());
    assert_eq!(metrics.lock().unwrap().active, 1);
    metrics.lock().unwrap().fail_close = false;
    assert_eq!(operation(&c, json!({"op":"close"}))["status"], "closed");
    assert_eq!(metrics.lock().unwrap().active, 0);
    finish(&mut port);
}

#[test]
fn audio_stdio_rejects_duplicate_unknown_utf8_and_bounded_frames_before_native_io() {
    let (mut port, metrics) = fixture();
    let c = port.control();
    let valid = request(&c, "request:valid", json!({"op":"inventory"})).to_string();
    for raw in [
        format!("{{\"requestId\":\"duplicate\",{}\n", &valid[1..]),
        valid.replace(
            "\"op\":\"inventory\"",
            "\"op\":\"inventory\",\"op\":\"close\"",
        ) + "\n",
        valid.replace(
            "\"op\":\"inventory\"",
            "\"op\":\"inventory\",\"extra\":true",
        ) + "\n",
        "{broken}\n".into(),
    ] {
        let (result, replies) = exchange(&c, raw.as_bytes());
        result.unwrap();
        assert_eq!(replies.len(), 2);
        assert_eq!(
            replies[1]["error"]["code"], "NATIVE_AUDIO_DEVICE_REQUEST",
            "{raw}"
        );
    }
    assert_eq!(
        exchange(&c, &[0xff, b'\n']).1[1]["error"]["code"],
        "NATIVE_AUDIO_DEVICE_REQUEST"
    );
    let oversized = vec![b' '; MAX_LINE as usize + 2];
    let (result, replies) = exchange(&c, &oversized);
    assert_eq!(result.unwrap_err(), "NATIVE_AUDIO_CONTROL_FRAME_LIMIT");
    assert_eq!(replies.len(), 2);
    let (result, replies) = exchange(&c, valid.as_bytes());
    assert_eq!(result.unwrap_err(), "NATIVE_AUDIO_CONTROL_FRAME_INCOMPLETE");
    assert_eq!(replies.len(), 2);
    assert_eq!(metrics.lock().unwrap().inventories, 0);
    assert!(!c.explicit_requested());
    finish(&mut port);
}

#[test]
fn audio_stdio_stale_requests_and_explicit_control_cancel_later_host_startup() {
    let (port, metrics) = fixture();
    let mut host = Host::from_port(port);
    let c = host.control();
    until(|| c.snapshot()["inventoryRevision"] == 1);
    let mut stale = request(&c, "request:stale", json!({"op":"inventory"}));
    stale["inventoryRevision"] = json!(0);
    assert_eq!(
        exchange(&c, &line(stale)).1[1]["error"]["code"],
        "NATIVE_AUDIO_INVENTORY_STALE"
    );
    host.flush().unwrap();
    assert_eq!(host.observation()["startupPending"], false);
    assert_eq!(metrics.lock().unwrap().creates, 0);
    let mut wrong = request(&c, "request:foreign", json!({"op":"inventory"}));
    wrong["hostSession"] = json!("host:other");
    assert_eq!(
        exchange(&c, &line(wrong)).1[1]["error"]["code"],
        "NATIVE_AUDIO_HOST_SESSION"
    );
    let id = c.snapshot()["devices"][0]["id"].clone();
    assert_eq!(
        operation(&c, json!({"op":"select","device":id}))["status"],
        "ready"
    );
    host.flush().unwrap();
    assert_eq!(metrics.lock().unwrap().creates, 1);
    operation(&c, json!({"op":"close"}));
    until(|| host.is_finished());
    host.finish().unwrap();
}

#[test]
fn audio_stdio_native_timeout_reply_keeps_owner_until_original_call_settles() {
    let (mut port, metrics) = fixture();
    let c = port.control();
    let (entered, entered_rx) = mpsc::channel();
    let (release, release_rx) = mpsc::channel();
    metrics.lock().unwrap().inventory_block = Some((entered, release_rx));
    let control = c.clone();
    let raw = line(request(&c, "request:timeout", json!({"op":"inventory"})));
    let stream = thread::spawn(move || exchange(&control, &raw));
    entered_rx.recv_timeout(Duration::from_secs(2)).unwrap();
    let (result, replies) = stream.join().unwrap();
    result.unwrap();
    assert_eq!(replies[1]["error"]["code"], "NATIVE_AUDIO_DEVICE_TIMEOUT");
    assert_eq!(port.work()["activeOperations"], 1);
    assert_eq!(c.snapshot()["generation"], 0);
    release.send(()).unwrap();
    until(|| port.work()["activeOperations"] == 0);
    assert_ne!(c.snapshot()["status"], "ready");
    finish(&mut port);
}

#[test]
fn audio_stdio_blocked_or_broken_output_cannot_hold_device_port_or_shutdown() {
    struct Held {
        entered: mpsc::Sender<()>,
        release: mpsc::Receiver<()>,
    }
    impl Write for Held {
        fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
            self.entered.send(()).unwrap();
            self.release.recv_timeout(Duration::from_secs(3)).unwrap();
            Ok(bytes.len())
        }
        fn flush(&mut self) -> io::Result<()> {
            Ok(())
        }
    }
    let (mut port, metrics) = fixture();
    let c = port.control();
    let (entered, wait) = mpsc::channel();
    let (release, resume) = mpsc::channel();
    let control = c.clone();
    let stream = thread::spawn(move || {
        serve(
            &control,
            Cursor::new([]),
            Held {
                entered,
                release: resume,
            },
        )
    });
    wait.recv_timeout(Duration::from_secs(2)).unwrap();
    assert!(operation(&c, json!({"op":"inventory"}))["error"].is_null());
    finish(&mut port);
    assert_eq!(metrics.lock().unwrap().active, 0);
    release.send(()).unwrap();
    stream.join().unwrap().unwrap();
    struct Broken;
    impl Write for Broken {
        fn write(&mut self, _: &[u8]) -> io::Result<usize> {
            Err(io::Error::from(io::ErrorKind::BrokenPipe))
        }
        fn flush(&mut self) -> io::Result<()> {
            Ok(())
        }
    }
    assert_eq!(
        serve(&c, Cursor::new([]), Broken).unwrap_err(),
        "NATIVE_AUDIO_CONTROL_WRITE"
    );
}

#[test]
fn audio_stdio_explicit_close_keeps_simulation_clock_separate_from_output_failure() {
    let (port, metrics) = fixture();
    let mut host = Host::from_port(port);
    let c = host.control();
    until(|| c.snapshot()["inventoryRevision"] == 1);
    let id = c.snapshot()["devices"][0]["id"].clone();
    operation(&c, json!({"op":"select","device":id}));
    metrics.lock().unwrap().fail_close = true;
    assert_eq!(operation(&c, json!({"op":"close"}))["status"], "failed");
    host.clock(120, false);
    host.flush().unwrap();
    assert!(host.observation()["fatal"].is_null());
    assert_eq!(host.observation()["device"]["status"], "failed");
    metrics.lock().unwrap().fail_close = false;
    assert_eq!(operation(&c, json!({"op":"close"}))["status"], "closed");
    host.clock(240, false);
    host.flush().unwrap();
    assert!(host.observation()["fatal"].is_null());
    assert_eq!(metrics.lock().unwrap().creates, 1);
    until(|| host.is_finished());
    host.finish().unwrap();
}

#[test]
fn audio_stdio_mailbox_lock_orders_explicit_request_before_late_startup() {
    let (mut port, metrics) = fixture();
    let c = port.control();
    let inventory = operation(&c, json!({"op":"inventory"}));
    let id = inventory["devices"][0]["id"].clone();
    let late = port.startup_request(request(
        &c,
        "device:late-startup",
        json!({"op":"select","device":id}),
    ));
    let reply = late.recv_timeout(Duration::from_secs(1)).unwrap();
    assert_eq!(reply["requestId"], "device:late-startup");
    assert_eq!(reply["error"]["code"], "NATIVE_AUDIO_STARTUP_CANCELLED");
    assert_eq!(metrics.lock().unwrap().creates, 0);
    assert_eq!(port.work()["queuedOperations"], 0);
    finish(&mut port);
}
