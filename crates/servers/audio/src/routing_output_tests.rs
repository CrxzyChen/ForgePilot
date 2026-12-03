use super::*;
use crate::{
    device::{Backend, Endpoint as EndpointPort, Signal},
    stream::DeviceBackend,
};
use ai_game_platform_api::audio::{self, OutputStream, PcmStream, StreamFormat};
use std::sync::Mutex;
#[derive(Default)]
struct Hardware {
    pcm: Option<Box<dyn PcmStream>>,
    active: bool,
    retired: usize,
    signals: Vec<Signal>,
    fail_retire: bool,
}
#[derive(Clone)]
struct BackendPort(Arc<Mutex<Hardware>>);
struct Stream(Arc<Mutex<Hardware>>);
impl audio::Backend for BackendPort {
    type Stream = Stream;
    fn inventory(&mut self) -> Result<Vec<audio::EndpointInfo>, String> {
        Ok((0..2)
            .map(|i| audio::EndpointInfo {
                key: format!("endpoint:{i}"),
                label: format!("Neutral {i}"),
                is_default: i == 0,
                available: true,
            })
            .collect())
    }
    fn create(&mut self, _: &str, signal: Signal) -> Result<Stream, String> {
        self.0.lock().unwrap().signals.push(signal);
        Ok(Stream(self.0.clone()))
    }
}
impl OutputStream for Stream {
    fn activate(&mut self) -> Result<(), String> {
        let mut h = self.0.lock().unwrap();
        assert!(!h.active, "No overlapping device streams");
        h.active = true;
        Ok(())
    }
    fn format(&self) -> Option<StreamFormat> {
        Some(StreamFormat {
            channels: 2,
            sample_rate: 48000,
        })
    }
    fn attach(&mut self, pcm: Box<dyn PcmStream>) -> Result<(), String> {
        self.0.lock().unwrap().pcm = Some(pcm);
        Ok(())
    }
    fn retire(&mut self) -> Result<(), String> {
        let mut h = self.0.lock().unwrap();
        if h.fail_retire {
            return Err("INJECTED_RETIRE_FAILURE".into());
        }
        h.pcm = None;
        h.active = false;
        h.retired += 1;
        Ok(())
    }
}
struct Counting<D> {
    inner: D,
    starts: usize,
    stops: usize,
}
impl<D: Device> Device for Counting<D> {
    fn flush_retirements(&mut self) { self.inner.flush_retirements(); }
    fn start(&mut self, id: &str, source: PcmSource, gain: f32) -> Result<(), String> {
        self.starts += 1;
        self.inner.start(id, source, gain)
    }
    fn stop(&mut self, id: &str) {
        self.stops += 1;
        self.inner.stop(id)
    }
    fn gain(&mut self, id: &str, gain: f32) {
        self.inner.gain(id, gain)
    }
    fn routing(&mut self, plan: Option<&crate::buses::RoutingPlan>) -> Result<(), String> {
        self.inner.routing(plan)
    }
    fn voice_mix(&mut self, id: &str, mix: &crate::buses::VoiceMix) -> Result<(), String> {
        self.inner.voice_mix(id, mix)
    }
    fn prepare(&mut self) -> Result<(), String> {
        self.inner.prepare()
    }
    fn commit(&mut self) -> Result<(), String> {
        self.inner.commit()
    }
}
fn upgrade(mut p: Value) -> Value {
    p["source"]["version"] = json!("native-audio-controls/3");
    for row in p["buses"].as_array_mut().unwrap() {
        let b = &mut row["state"];
        b["schemaVersion"] = json!("native-audio-bus/2");
        b["solo"] = json!(false);
        b["bypass"] = json!(false);
        b["send"] = json!(if b["busId"] == "bus:master" {
            ""
        } else {
            "bus:master"
        });
        b["sendGain"] = json!(1);
        b["filterEnabled"] = json!(false);
        b["cutoffHz"] = json!(1000);
    }
    p["listener"]["state"]["schemaVersion"] = json!("native-audio-listener/2");
    p["listener"]["state"]["right"] = json!({"x":1,"y":0,"z":0});
    p["listener"]["state"]["spatialModel"] = json!("equal-power-stereo");
    p
}
fn delta(state: &State, buses: Value) -> Value {
    json!({"version":"native-audio-presentation/2","session":state.session,"execution":state.execution,"tick":state.clock.tick.load(Ordering::Acquire),"revision":state.revision+1,"baseRevision":state.revision,"reset":false,"voices":[],"buses":buses,"listener":null,"emitters":[]})
}
fn energy(h: &Arc<Mutex<Hardware>>) -> f32 {
    let mut h = h.lock().unwrap();
    (0..4096)
        .map(|_| h.pcm.as_mut().unwrap().next_sample().unwrap().powi(2))
        .sum::<f32>()
}
#[test]
fn selected_output_graph_updates_never_restart_or_redecode_and_pause_loss_retire() {
    let files = Files::new();
    let packet = upgrade(files.packet());
    let resources = files.reference["resources"].as_array().unwrap().clone();
    let mut state = Arc::new(State::admit(None, packet.clone(), Some(resources)).unwrap());
    state.clock.paused.store(false, Ordering::Release);
    let hardware = Arc::new(Mutex::new(Hardware::default()));
    let signal = Signal::new(Arc::new(|| {}));
    let mut backend = DeviceBackend(BackendPort(hardware.clone()));
    let mut device = backend.create("device:test", signal.clone()).unwrap();
    device.activate().unwrap();
    let mut output = Output::new(
        &files.root,
        Counting {
            inner: device,
            starts: 0,
            stops: 0,
        },
        BTreeMap::new(),
    )
    .unwrap();
    output.replace(state.clone()).unwrap();
    wait(|| {
        output.poll().unwrap();
        output.active_count() == 32
    });
    assert!(energy(&hardware) > 0.01);
    let loads = output.cache.work.loads;
    assert_eq!(output.device.starts, 32);
    let mut buses = packet["buses"].clone();
    for r in buses.as_array_mut().unwrap() {
        r["state"]["muted"] = json!(true);
    }
    state = Arc::new(State::admit(Some(&state), delta(&state, buses.clone()), None).unwrap());
    output.replace(state.clone()).unwrap();
    output.poll().unwrap();
    assert_eq!(energy(&hardware), 0.);
    for r in buses.as_array_mut().unwrap() {
        r["state"]["muted"] = json!(false);
        r["state"]["filterEnabled"] = json!(true);
        r["state"]["cutoffHz"] = json!(500);
    }
    state = Arc::new(State::admit(Some(&state), delta(&state, buses), None).unwrap());
    output.replace(state.clone()).unwrap();
    output.poll().unwrap();
    assert!(energy(&hardware) > 0.01);
    assert_eq!(output.device.starts, 32);
    assert_eq!(output.device.stops, 0);
    assert_eq!(output.cache.work.loads, loads);
    state.clock.paused.store(true, Ordering::Release);
    output.poll().unwrap();
    assert_eq!(energy(&hardware), 0.);
    assert_eq!(output.active_count(), 0);
    state.clock.paused.store(false, Ordering::Release);
    output.poll().unwrap();
    assert!(energy(&hardware) > 0.01);
    assert_eq!(output.device.starts, 64);
    assert_eq!(output.cache.work.loads, loads);
    signal.lose();
    assert!(output.poll().is_err());
    output.stop();
    assert_eq!(energy(&hardware), 0.);
    assert_eq!(output.active_count(), 0);
    output.device.inner.retire().unwrap();
    assert!(!hardware.lock().unwrap().active);
    assert_eq!(hardware.lock().unwrap().retired, 1);
}
#[test]
fn selected_consumer_rejects_untrusted_route_delta_without_clock_or_state_publication() {
    let files = Files::new();
    let p = upgrade(files.packet());
    let state = State::admit(
        None,
        p.clone(),
        Some(files.reference["resources"].as_array().unwrap().clone()),
    )
    .unwrap();
    let revision = state.clock.revision.load(Ordering::Acquire);
    let mut buses = p["buses"].clone();
    let b = buses
        .as_array_mut()
        .unwrap()
        .iter_mut()
        .find(|r| r["id"] != "bus:master")
        .unwrap();
    b["state"]["send"] = json!("bus:unknown");
    assert!(State::admit(Some(&state), delta(&state, buses), None).is_err());
    assert_eq!(state.clock.revision.load(Ordering::Acquire), revision);
    let mut old = p.clone();
    old["source"]["version"] = json!("native-audio-controls/2");
    assert!(
        State::admit(
            None,
            old,
            Some(files.reference["resources"].as_array().unwrap().clone())
        )
        .is_err()
    );
    let mut invalid = p;
    invalid["listener"]["state"]["right"] = json!({"x":0,"y":0,"z":0});
    assert!(
        State::admit(
            None,
            invalid,
            Some(files.reference["resources"].as_array().unwrap().clone())
        )
        .is_err()
    );
}

#[test]
fn selected_graph_device_switch_loss_and_failed_retirement_keep_one_owner() {
    type Controller =
        crate::device::Controller<DeviceBackend<BackendPort>, crate::context::TestContext>;
    fn identity() -> Result<String, String> {
        static NEXT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(1);
        Ok(format!(
            "session:{:032x}",
            NEXT.fetch_add(1, Ordering::Relaxed)
        ))
    }
    fn request(c: &mut Controller, operation: Value) -> Value {
        let s = c.snapshot();
        c.request(json!({"protocol":"native-audio-device/1","hostSession":"host:graph","requestId":"request:graph","inventoryRevision":s["inventoryRevision"],"operation":operation}),&crate::device::Control::default())
    }
    let f = Files::new();
    let state = Arc::new(
        State::admit(
            None,
            upgrade(f.packet()),
            Some(f.reference["resources"].as_array().unwrap().clone()),
        )
        .unwrap(),
    );
    state.clock.paused.store(false, Ordering::Release);
    let hardware = Arc::new(Mutex::new(Hardware::default()));
    let mut c = Controller::new(
        &f.root,
        "host:graph",
        DeviceBackend(BackendPort(hardware.clone())),
        Arc::new(|| {}),
        identity,
    )
    .unwrap();
    c.replace(state).unwrap();
    let devices = request(&mut c, json!({"op":"inventory"}))["devices"].clone();
    let a = devices[0]["id"].clone();
    let b = devices[1]["id"].clone();
    assert!(request(&mut c, json!({"op":"select","device":a}))["error"].is_null());
    wait(|| {
        c.poll().unwrap();
        c.output.active_count() == 32
    });
    assert!(energy(&hardware) > 0.01);
    let loads = c.output.cache.work.loads;
    assert!(request(&mut c, json!({"op":"select","device":b}))["error"].is_null());
    wait(|| {
        c.poll().unwrap();
        c.output.active_count() == 32
    });
    assert!(energy(&hardware) > 0.01);
    assert_eq!(c.output.cache.work.loads, loads);
    assert_eq!(hardware.lock().unwrap().retired, 1);
    hardware.lock().unwrap().signals.last().unwrap().lose();
    c.poll().unwrap();
    assert_eq!(c.output.active_count(), 0);
    assert_eq!(energy(&hardware), 0.);
    assert_eq!(c.snapshot()["status"], "unavailable");
    assert!(request(&mut c, json!({"op":"select","device":a}))["error"].is_null());
    wait(|| {
        c.poll().unwrap();
        c.output.active_count() == 32
    });
    assert!(energy(&hardware) > 0.01);
    hardware.lock().unwrap().fail_retire = true;
    assert!(!request(&mut c, json!({"op":"close"}))["error"].is_null());
    assert_eq!(c.output.active_count(), 0);
    assert_eq!(energy(&hardware), 0.);
    assert!(hardware.lock().unwrap().active);
    hardware.lock().unwrap().fail_retire = false;
    assert_eq!(request(&mut c, json!({"op":"close"}))["status"], "closed");
    assert!(!hardware.lock().unwrap().active);
    assert_eq!(c.output.cache.resident_bytes(), 0);
}
