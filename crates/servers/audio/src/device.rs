//! Internal audio-owner core. Native operations run serially on its owning
//! thread. The external bounded mailbox/deadline supervisor is a separate port;
//! this synchronous core alone does not establish a 5s caller deadline.
#![allow(dead_code)]
use crate::{device_port::Device, output::AudioServer, residency::PcmSource, state::State};
use ai_game_platform_api::audio::EndpointInfo;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    collections::{BTreeMap, BTreeSet},
    path::Path,
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, Ordering},
    },
    time::Instant,
};
const SAFE: u64 = 9_007_199_254_740_991;
#[cfg(test)]
#[path = "device_tests.rs"]
mod tests;
fn token(s: &str) -> bool {
    !s.is_empty() && s.len() <= 256
}

pub use ai_game_platform_api::audio::Signal;
#[derive(Default)]
struct ControlState {
    started: bool,
    cancelled: bool,
    finished: bool,
    permit: Option<Arc<AtomicBool>>,
}
#[derive(Default)]
pub struct Control {
    state: Mutex<ControlState>,
    deadline: Option<Instant>,
    deferred: bool,
}
impl Control {
    pub fn until(deadline: Instant) -> Self {
        Self {
            deadline: Some(deadline),
            deferred: true,
            ..Self::default()
        }
    }
    fn expired(&self) -> bool {
        self.deadline
            .is_some_and(|deadline| Instant::now() >= deadline)
    }
    fn begin(&self) -> bool {
        let mut state = self.state.lock().unwrap();
        if state.started || state.finished || state.cancelled || self.expired() {
            return false;
        }
        state.started = true;
        true
    }
    /// Safe for a deadline supervisor while the native owner is still blocked.
    /// Ownership stays on that thread; cancellation does not mean close finished.
    pub fn cancel(&self) {
        let mut s = self.state.lock().unwrap();
        if !s.finished {
            s.cancelled = true;
            if let Some(p) = &s.permit {
                p.store(false, Ordering::Release);
            }
        }
    }
    fn attach(&self, p: Arc<AtomicBool>) {
        let mut s = self.state.lock().unwrap();
        if s.cancelled || self.expired() {
            p.store(false, Ordering::Release);
        }
        s.permit = Some(p);
    }
    fn cancelled(&self) -> bool {
        self.state.lock().unwrap().cancelled || self.expired()
    }
    fn complete<T>(&self, commit: impl FnOnce() -> T) -> Option<T> {
        let mut s = self.state.lock().unwrap();
        if s.cancelled || self.expired() {
            return None;
        }
        if !self.deferred {
            s.finished = true;
            s.permit = None;
        }
        Some(commit())
    }
    /// The mailbox publishes under this final fence. A completed native call
    /// that missed its caller deadline cannot acknowledge ready later.
    pub fn publish<T>(&self, commit: impl FnOnce() -> T) -> Option<T> {
        let mut s = self.state.lock().unwrap();
        if s.cancelled || self.expired() {
            if let Some(p) = &s.permit {
                p.store(false, Ordering::Release);
            }
            return None;
        }
        s.finished = true;
        s.permit = None;
        Some(commit())
    }
}
pub trait Endpoint: Device {
    fn activate(&mut self) -> Result<(), String>;
    /// Failure must leave the owner available for a later retirement attempt.
    fn retire(&mut self) -> Result<(), String>;
}
pub trait Backend {
    type Output: Endpoint;
    fn inventory(&mut self) -> Result<Vec<EndpointInfo>, String>;
    fn create(&mut self, key: &str, signal: Signal) -> Result<Self::Output, String>;
}
pub struct Selected<E: Endpoint> {
    pub endpoint: Option<E>,
    pub signal: Option<Signal>,
}
impl<E: Endpoint> Device for Selected<E> {
    fn flush_retirements(&mut self) { if let Some(endpoint) = &mut self.endpoint { endpoint.flush_retirements(); } }
    fn routing(&mut self, plan: Option<&crate::buses::RoutingPlan>) -> Result<(), String> {
        self.prepare()?;
        self.endpoint.as_mut().ok_or("NATIVE_AUDIO_DEVICE_UNAVAILABLE")?.routing(plan)
    }
    fn voice_mix(&mut self, id: &str, mix: &crate::buses::VoiceMix) -> Result<(), String> {
        self.prepare()?;
        self.endpoint.as_mut().ok_or("NATIVE_AUDIO_DEVICE_UNAVAILABLE")?.voice_mix(id, mix)
    }
    fn commit(&mut self) -> Result<(), String> {
        self.prepare()?;
        self.endpoint.as_mut().unwrap().commit()
    }
    fn prepare(&mut self) -> Result<(), String> {
        if self.signal.as_ref().is_some_and(Signal::live) && self.endpoint.is_some() {
            Ok(())
        } else {
            Err("NATIVE_AUDIO_DEVICE_UNAVAILABLE".into())
        }
    }
    fn start(&mut self, id: &str, source: PcmSource, volume: f32) -> Result<(), String> {
        self.prepare()?;
        self.endpoint.as_mut().unwrap().start(
            id,
            source
                .with_permit(self.signal.as_ref().unwrap().permit.clone())
                .with_playback_permit(self.signal.as_ref().unwrap().playback.clone()),
            volume,
        )
    }
    fn stop(&mut self, id: &str) {
        if let Some(e) = &mut self.endpoint {
            e.stop(id);
        }
    }
    fn gain(&mut self, id: &str, volume: f32) {
        if self.signal.as_ref().is_some_and(Signal::live) {
            if let Some(e) = &mut self.endpoint {
                e.gain(id, volume);
            }
        }
    }
}
#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Request {
    protocol: String,
    request_id: String,
    host_session: String,
    inventory_revision: u64,
    operation: Operation,
}
#[derive(Clone, Deserialize, Serialize)]
#[serde(tag = "op", rename_all = "lowercase", deny_unknown_fields)]
enum Operation {
    Inventory {},
    Select { device: String },
    Recover { device: String },
    Close {},
}
impl Operation {
    fn target(&self) -> Option<&str> {
        match self {
            Self::Select { device } | Self::Recover { device } => Some(device),
            _ => None,
        }
    }
}
/// Cheap front-door validation against the last published owner snapshot.
/// The owner repeats admission after dequeue, so queued revisions cannot drift.
pub fn decode_request(bytes: &[u8]) -> Result<Value, &'static str> {
    // Deserialize the exact typed envelope first so duplicate fields are rejected
    // before Value would collapse them. The bounded transport supplies the size cap.
    let _: Request = serde_json::from_slice(bytes).map_err(|_| "NATIVE_AUDIO_DEVICE_REQUEST")?;
    serde_json::from_slice(bytes).map_err(|_| "NATIVE_AUDIO_DEVICE_REQUEST")
}
pub fn validate_request(
    raw: &Value,
    snapshot: &Value,
    closing: bool,
) -> Result<(String, Option<String>), &'static str> {
    let r: Request =
        serde_json::from_value(raw.clone()).map_err(|_| "NATIVE_AUDIO_DEVICE_REQUEST")?;
    if r.protocol != "native-audio-device/1"
        || !token(&r.request_id)
        || !token(&r.host_session)
        || r.inventory_revision > SAFE
        || r.operation.target().is_some_and(|d| !token(d))
    {
        return Err("NATIVE_AUDIO_DEVICE_REQUEST");
    }
    if snapshot["hostSession"] != r.host_session {
        return Err("NATIVE_AUDIO_HOST_SESSION");
    }
    if snapshot["inventoryRevision"].as_u64() != Some(r.inventory_revision) {
        return Err("NATIVE_AUDIO_INVENTORY_STALE");
    }
    if closing && !matches!(r.operation, Operation::Close {}) {
        return Err("NATIVE_AUDIO_DEVICE_CLOSED");
    }
    if let Some(id) = r.operation.target() {
        if !snapshot["devices"].as_array().is_some_and(|rows| {
            rows.iter()
                .any(|row| row["id"] == id && row["available"] == true)
        }) {
            return Err("NATIVE_AUDIO_DEVICE_UNKNOWN");
        }
    }
    Ok((
        r.request_id.clone(),
        r.operation.target().map(str::to_owned),
    ))
}
enum Completion {
    Inventory(Vec<Value>, BTreeMap<String, String>),
    Selected(String),
    Closed,
}
pub struct Controller<B: Backend, C: crate::context::AudioContext> {
    pub output: AudioServer<Selected<B::Output>, C>,
    backend: B,
    host: String,
    rows: Vec<Value>,
    keys: BTreeMap<String, String>,
    revision: u64,
    generation: u64,
    selected: Option<String>,
    status: &'static str,
    closing: bool,
    interrupted: bool,
    interruption_restore: Option<String>,
    wake: Arc<dyn Fn() + Send + Sync>,
    identity: fn() -> Result<String, String>,
}
impl<B: Backend, C: crate::context::AudioContext> Controller<B, C> {
    pub fn new(
        root: &Path,
        host: &str,
        backend: B,
        wake: Arc<dyn Fn() + Send + Sync>,
        identity: fn() -> Result<String, String>,
    ) -> Result<Self, String> {
        if !token(host) {
            return Err("NATIVE_AUDIO_HOST_SESSION".into());
        }
        let mut output = AudioServer::new(
            root,
            Selected {
                endpoint: None,
                signal: None,
            },
            BTreeMap::new(),
        )?;
        output.cache.set_wake(wake.clone());
        Ok(Self {
            output,
            backend,
            host: host.into(),
            rows: vec![],
            keys: BTreeMap::new(),
            revision: 0,
            generation: 0,
            selected: None,
            status: "unavailable",
            closing: false,
            interrupted: false,
            interruption_restore: None,
            wake,
            identity,
        })
    }
    pub fn replace(&mut self, state: Arc<State>) -> Result<(), String> {
        if self.closing {
            return Err("NATIVE_AUDIO_DEVICE_CLOSED".into());
        }
        if state.audio2.is_none() {
            return Err("NATIVE_AUDIO2_RESET_REQUIRED".into());
        }
        self.output.replace(state)
    }
    /// Internal application policy, deliberately absent from the external device
    /// request grammar. Retains the selected identity and logical playback state.
    pub fn interrupt(&mut self, interrupted:bool, control:&Control) -> Value {
        let id="device:lifecycle";
        if self.closing {return self.reply(id,Some("NATIVE_AUDIO_DEVICE_CLOSED"),None);}
        if !control.begin() {return self.reply(id,Some("NATIVE_AUDIO_DEVICE_TIMEOUT"),None);}
        let result=(|| -> Result<(),String> {
            if interrupted==self.interrupted {return Ok(());}
            if interrupted {
                self.interruption_restore=(self.status=="ready").then(||self.selected.clone()).flatten();
                self.interrupted=true;
                self.retire()?;self.status="unavailable";
            } else {
                self.interrupted=false;
                if let Some(device)=self.interruption_restore.take() {
                    if self.selected.as_ref()!=Some(&device) || !self.rows.iter().any(|r|r["id"]==device && r["available"]==true) {
                        return Err("NATIVE_AUDIO_DEVICE_UNKNOWN".into());
                    }
                    let completion=self.run(&Operation::Recover{device},control)?;
                    if control.cancelled() {return Err("NATIVE_AUDIO_DEVICE_TIMEOUT".into());}
                    self.commit(completion);
                }
            }
            Ok(())
        })();
        let error=if control.complete(||()).is_none() {Some("NATIVE_AUDIO_DEVICE_TIMEOUT".to_owned())} else {result.err()};
        if error.is_some() {self.unavailable("failed");}
        self.reply(id,error.as_deref(),self.selected.as_deref())
    }
    fn unavailable(&mut self, status: &'static str) {
        if let Some(s) = &self.output.device.signal {
            s.permit.store(false, Ordering::Release);
        }
        self.output.stop();
        self.status = status;
    }
    fn observe_loss(&mut self) {
        if self.status == "ready" && self.output.device.signal.as_ref().is_none_or(|s| !s.live()) {
            self.unavailable("unavailable");
        }
    }
    pub fn poll(&mut self) -> Result<(), String> {
        self.observe_loss();
        if self.status != "ready" {
            return Ok(());
        }
        if self
            .output
            .device
            .signal
            .as_ref()
            .is_some_and(|signal| !signal.playback.load(Ordering::Acquire))
        {
            self.output.stop();
            self.output.device.signal.as_mut().unwrap().playback = Arc::new(AtomicBool::new(true));
        }
        if let Err(e) = self.output.poll() {
            self.unavailable("failed");
            return Err(e);
        }
        Ok(())
    }
    pub fn snapshot(&mut self) -> Value {
        self.observe_loss();
        self.reply("device:snapshot", None, None)
    }
    fn reply(&self, id: &str, code: Option<&str>, device: Option<&str>) -> Value {
        json!({"protocol":"native-audio-device/1","requestId":id,"hostSession":self.host,"inventoryRevision":self.revision,"generation":self.generation,"status":self.status,"selected":self.selected,"devices":self.rows,"error":code.map(|code|json!({"code":code,"device":device,"generation":self.generation}))})
    }
    fn admit(&self, r: &Request) -> Result<(), &'static str> {
        if r.protocol != "native-audio-device/1"
            || !token(&r.request_id)
            || !token(&r.host_session)
            || r.inventory_revision > SAFE
            || r.operation.target().is_some_and(|d| !token(d))
        {
            return Err("NATIVE_AUDIO_DEVICE_REQUEST");
        }
        if r.host_session != self.host {
            return Err("NATIVE_AUDIO_HOST_SESSION");
        }
        if r.inventory_revision != self.revision {
            return Err("NATIVE_AUDIO_INVENTORY_STALE");
        }
        if self.closing && !matches!(r.operation, Operation::Close {}) {
            return Err("NATIVE_AUDIO_DEVICE_CLOSED");
        }
        if self.interrupted && matches!(r.operation, Operation::Select {..}|Operation::Recover {..}) {
            return Err("NATIVE_AUDIO_DEVICE_SUSPENDED");
        }
        if let Some(target) = r.operation.target() {
            if !self
                .rows
                .iter()
                .any(|r| r["id"] == target && r["available"] == true)
            {
                return Err("NATIVE_AUDIO_DEVICE_UNKNOWN");
            }
        }
        Ok(())
    }
    pub fn request(&mut self, raw: Value, control: &Control) -> Value {
        self.observe_loss();
        let Ok(r) = serde_json::from_value::<Request>(raw) else {
            return self.reply("invalid", Some("NATIVE_AUDIO_DEVICE_REQUEST"), None);
        };
        if let Err(e) = self.admit(&r) {
            return self.reply(&r.request_id, Some(e), r.operation.target());
        }
        if !control.begin() {
            return self.reply(
                &r.request_id,
                Some("NATIVE_AUDIO_DEVICE_TIMEOUT"),
                r.operation.target(),
            );
        }
        if let Some(signal) = &self.output.device.signal {
            control.attach(signal.permit.clone());
        }
        let result = self.run(&r.operation, control);
        let code = match result {
            Ok(completion) => {
                if control.complete(|| self.commit(completion)).is_some() {
                    None
                } else {
                    self.unavailable("failed");
                    Some("NATIVE_AUDIO_DEVICE_TIMEOUT")
                }
            }
            Err(_) => {
                self.unavailable("failed");
                if control.cancelled() {
                    Some("NATIVE_AUDIO_DEVICE_TIMEOUT")
                } else {
                    control.complete(|| ());
                    Some("NATIVE_AUDIO_DEVICE_OPERATION_FAILED")
                }
            }
        };
        self.reply(&r.request_id, code, r.operation.target())
    }
    fn retire(&mut self) -> Result<(), String> {
        self.output.stop();
        if let Some(signal) = &self.output.device.signal {
            signal.permit.store(false, Ordering::Release);
        }
        if let Some(endpoint) = &mut self.output.device.endpoint {
            endpoint.retire()?;
        }
        self.output.device.endpoint = None;
        self.output.device.signal = None;
        Ok(())
    }
    fn run(&mut self, op: &Operation, control: &Control) -> Result<Completion, String> {
        if matches!(op, Operation::Inventory {}) {
            let endpoints = self.backend.inventory()?;
            if endpoints.len() > 64 || endpoints.iter().filter(|e| e.is_default).count() > 1 {
                return Err("NATIVE_AUDIO_INVENTORY_INVALID".into());
            }
            let previous: BTreeMap<_, _> = self.keys.iter().map(|(id, key)| (key, id)).collect();
            let mut keys = BTreeMap::new();
            let mut rows = vec![];
            let mut unique = BTreeSet::new();
            for e in endpoints {
                if !token(&e.key) || e.label.len() > 256 || !unique.insert(e.key.clone()) {
                    return Err("NATIVE_AUDIO_INVENTORY_INVALID".into());
                }
                let id = match previous.get(&e.key) {
                    Some(id) => (*id).clone(),
                    None => {
                        let nonce = (self.identity)().map_err(|_| "NATIVE_AUDIO_DEVICE_ID")?;
                        format!(
                            "audio-device:{}",
                            nonce
                                .strip_prefix("session:")
                                .ok_or("NATIVE_AUDIO_DEVICE_ID")?
                        )
                    }
                };
                keys.insert(id.clone(), e.key);
                rows.push(json!({"id":id,"label":e.label,"isDefault":e.is_default,"available":e.available}));
            }
            rows.sort_by(|a, b| a["id"].as_str().cmp(&b["id"].as_str()));
            if rows != self.rows && self.revision == SAFE {
                return Err("NATIVE_AUDIO_INVENTORY_OVERFLOW".into());
            }
            return Ok(Completion::Inventory(rows, keys));
        }
        if matches!(op, Operation::Close {}) {
            self.closing = true;
            self.retire()?;
            self.output.cache.replace_audio2_catalog(&[])?;
            return Ok(Completion::Closed);
        }
        if self.generation == SAFE {
            return Err("NATIVE_AUDIO_DEVICE_GENERATION_OVERFLOW".into());
        }
        self.retire()?;
        if control.cancelled() {
            return Err("NATIVE_AUDIO_DEVICE_TIMEOUT".into());
        }
        let id = op.target().unwrap();
        let key = &self.keys[id];
        let signal = Signal::new(self.wake.clone());
        control.attach(signal.permit.clone());
        self.output.device.endpoint = Some(self.backend.create(key, signal.clone())?);
        self.output.device.signal = Some(signal);
        self.output.device.endpoint.as_mut().unwrap().activate()?;
        if !self.output.device.signal.as_ref().unwrap().live() {
            return Err("NATIVE_AUDIO_DEVICE_LOST".into());
        }
        Ok(Completion::Selected(id.into()))
    }
    fn commit(&mut self, completion: Completion) {
        match completion {
            Completion::Inventory(rows, keys) => {
                if rows != self.rows {
                    self.revision += 1;
                    self.rows = rows;
                    self.keys = keys;
                }
                if self.selected.as_ref().is_some_and(|id| {
                    !self
                        .rows
                        .iter()
                        .any(|r| r["id"] == *id && r["available"] == true)
                }) {
                    self.unavailable("unavailable");
                }
            }
            Completion::Selected(id) => {
                self.generation += 1;
                self.selected = Some(id);
                self.status = "ready";
            }
            Completion::Closed => {
                self.selected = None;
                self.status = "closed";
            }
        }
    }
}
