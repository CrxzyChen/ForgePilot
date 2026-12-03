//! Nonblocking audio2 host port. One native owner and an independent deadline
//! supervisor; timing out a caller never releases a still-running native owner.
#![allow(dead_code)]
use crate::audio::assembly::Controller;
use crate::{
    ai_game_audio::device::{Backend, Control, Signal, validate_request},
    ai_game_audio::state::State,
    audio::assembly::NativeBackend as Wasapi,
};
use serde_json::{Value, json};
use std::{
    collections::VecDeque,
    path::PathBuf,
    sync::{
        Arc, Condvar, Mutex, OnceLock,
        atomic::{AtomicU64, Ordering},
        mpsc::{self, Receiver, SyncSender},
    },
    thread::{self, JoinHandle},
    time::{Duration, Instant},
};
const TIMEOUT: Duration = Duration::from_millis(5000);
#[path = "port_direct.rs"]
mod direct;
#[cfg(test)]
#[path = "../native_audio_port_v2_tests.rs"]
mod tests;
struct Ticket {
    interruption: Option<bool>,
    raw: Value,
    id: String,
    target: Option<String>,
    deadline: Instant,
    control: Control,
    explicit_delivery_retry: bool,
    reply: Mutex<Option<SyncSender<Value>>>,
}
impl Ticket {
    fn respond(&self, value: Value) {
        if let Some(reply) = self.reply.lock().unwrap().take() {
            let _ = reply.try_send(value);
        }
    }
}
struct Data {
    direct: Option<crate::audio::direct::Channel>,
    direct_failure: Option<String>,
    snapshot: Value,
    queue: VecDeque<Arc<Ticket>>,
    active: Option<Arc<Ticket>>,
    latest: Option<Arc<State>>,
    current: Option<Arc<State>>,
    signal: Option<Signal>,
    closing: bool,
    shutdown: bool,
    shutdown_active: bool,
    finished: bool,
    epoch: u64,
    metrics: Value,
    diagnostic: Option<String>,
    explicit_control: bool,
}
struct Shared {
    owner_thread: OnceLock<thread::Thread>,
    notifications: AtomicU64,
    data: Mutex<Data>,
    delivery: Arc<ai_game_audio::ledger::Ledger>,
    changed: Condvar,
    wake: Arc<dyn Fn() + Send + Sync>,
}
impl Shared {
    fn poke(&self) {
        self.notifications.fetch_add(1, Ordering::AcqRel);
        if let Some(owner) = self.owner_thread.get() {
            owner.unpark();
        }
    }
    // The host callback only posts an event; it must not synchronously re-enter.
    fn notify(&self) {
        self.poke();
        self.changed.notify_all();
        (self.wake)();
    }
}
fn reply(snapshot: &Value, id: &str, code: Option<&str>, target: Option<&str>) -> Value {
    let mut r = snapshot.clone();
    r["requestId"] = json!(id);
    r["error"] = code.map_or(
        Value::Null,
        |code| json!({"code":code,"device":target,"generation":r["generation"]}),
    );
    r
}
fn revoke(data: &Data) {
    if let Some(signal) = &data.signal {
        signal.permit.store(false, Ordering::Release);
    }
}
fn silence(data: &Data) {
    if let Some(signal) = &data.signal {
        signal.playback.store(false, Ordering::Release);
    }
}
fn expire(data: &mut Data, now: Instant) {
    if let Some(active) = &data.active {
        if now >= active.deadline {
            active.control.cancel();
            revoke(data);
            data.snapshot["status"] = json!("failed");
            active.respond(reply(
                &data.snapshot,
                &active.id,
                Some("NATIVE_AUDIO_DEVICE_TIMEOUT"),
                active.target.as_deref(),
            ));
        }
    }
    let mut keep = VecDeque::new();
    while let Some(ticket) = data.queue.pop_front() {
        if now >= ticket.deadline {
            ticket.control.cancel();
            ticket.respond(reply(
                &data.snapshot,
                &ticket.id,
                Some("NATIVE_AUDIO_DEVICE_TIMEOUT"),
                ticket.target.as_deref(),
            ));
        } else {
            keep.push_back(ticket);
        }
    }
    data.queue = keep;
}
fn supervisor(shared: Arc<Shared>) {
    let mut data = shared.data.lock().unwrap();
    loop {
        let pending_before = (
            data.queue.len(),
            data.active
                .as_ref()
                .is_some_and(|t| t.reply.lock().unwrap().is_some()),
        );
        expire(&mut data, Instant::now());
        let delivery_changed = shared.delivery.expire(Instant::now());
        if let Some(channel) = data.direct.clone().filter(|c| c.expire(Instant::now())) {
            silence(&data);
            data.direct_failure = Some("NATIVE_AUDIO_DIRECT_TIMEOUT".into());
            shared.notify();
            drop(data);
            channel.notify_progress();
            data = shared.data.lock().unwrap();
            continue;
        }
        let pending_after = (
            data.queue.len(),
            data.active
                .as_ref()
                .is_some_and(|t| t.reply.lock().unwrap().is_some()),
        );
        if pending_before != pending_after || delivery_changed {
            data.epoch = data.epoch.wrapping_add(1);
            shared.notify();
        }
        if data.finished {
            return;
        }
        let deadline = data
            .queue
            .iter()
            .map(|t| t.deadline)
            .chain(
                data.active
                    .iter()
                    .filter(|t| t.reply.lock().unwrap().is_some())
                    .map(|t| t.deadline),
            )
            .chain(shared.delivery.deadline())
            .chain(data.direct.as_ref().and_then(|c| c.deadline()))
            .min();
        data = if let Some(deadline) = deadline {
            shared
                .changed
                .wait_timeout(data, deadline.saturating_duration_since(Instant::now()))
                .unwrap()
                .0
        } else {
            if data.direct.is_some() {
                // Direct producers never acquire this device mutex. A bounded
                // watchdog wait closes the notification-before-wait race.
                shared
                    .changed
                    .wait_timeout(data, Duration::from_millis(250))
                    .unwrap()
                    .0
            } else {
                shared.changed.wait(data).unwrap()
            }
        };
    }
}
fn diagnostic(data: &mut Data, error: String) {
    data.diagnostic = Some(error.chars().take(512).collect());
}
fn complete_owner(shared: &Shared, error: Option<String>) {
    let mut data = shared.data.lock().unwrap();
    if let Some(channel) = &data.direct {
        if let Some(error) = &error {
            channel.fail(error.clone());
        } else {
            channel.policy(true, true);
        }
    }
    shared
        .delivery
        .cancel_all("NATIVE_AUDIO_DELIVERY_OWNER_STOPPED");
    data.finished = true;
    data.shutdown_active = false;
    if let Some(error) = error {
        revoke(&data);
        data.snapshot["status"] = json!("failed");
        diagnostic(&mut data, error);
    }
    if let Some(active) = data.active.take() {
        active.control.cancel();
        active.respond(reply(
            &data.snapshot,
            &active.id,
            Some("NATIVE_AUDIO_OWNER_STOPPED"),
            active.target.as_deref(),
        ));
    }
    while let Some(ticket) = data.queue.pop_front() {
        ticket.respond(reply(
            &data.snapshot,
            &ticket.id,
            Some("NATIVE_AUDIO_DEVICE_CLOSED"),
            ticket.target.as_deref(),
        ));
    }
    data.latest = None;
    shared.notify();
    let direct = data.direct.clone();
    drop(data);
    if let Some(channel) = direct {
        channel.notify_progress();
    }
}
fn owner<B: Backend + 'static>(
    shared: Arc<Shared>,
    root: PathBuf,
    host: String,
    factory: impl FnOnce() -> B,
    observation: crate::native_audio_cursor_trace::Observation,
) -> Result<(), String> {
    let _ = shared.owner_thread.set(thread::current());
    let weak = Arc::downgrade(&shared);
    let wake: Arc<dyn Fn() + Send + Sync> = Arc::new(move || {
        if let Some(shared) = weak.upgrade() {
            let mut data = shared.data.lock().unwrap();
            data.epoch = data.epoch.wrapping_add(1);
            shared.notify();
        }
    });
    let mut core = Controller::new(
        &root,
        &host,
        factory(),
        wake,
        crate::audio::assembly::identity,
    )?;
    core.output.observation = observation.clone();
    core.output.delivery = Some(shared.delivery.clone());
    let mut seen = u64::MAX;
    let mut shutdown_attempted = false;
    'owner: loop {
        let (ticket, latest, shutdown) = {
            let mut data = shared.data.lock().unwrap();
            loop {
                expire(&mut data, Instant::now());
                let notified = shared.notifications.load(Ordering::Acquire);
                if !data.queue.is_empty()
                    || data.latest.is_some()
                    || notified != seen
                    || data
                        .direct
                        .as_ref()
                        .is_some_and(|channel| channel.has_work())
                    || (data.shutdown && !shutdown_attempted)
                {
                    seen = notified;
                    break;
                }
                drop(data);
                // The persistent unpark token plus notification count covers races
                // and native calls that consume a thread parking token themselves.
                thread::park_timeout(Duration::from_secs(60));
                continue 'owner;
            }
            let ticket = data.queue.pop_front();
            if let Some(ticket) = &ticket {
                if ticket.raw["operation"]["op"] == "close"
                    && validate_request(&ticket.raw, &data.snapshot, data.closing).is_ok()
                {
                    data.closing = true;
                    shared.delivery.cancel_all("NATIVE_AUDIO_DELIVERY_CLOSED");
                }
                data.active = Some(ticket.clone());
            }
            let shutdown = ticket.is_none() && data.shutdown && !shutdown_attempted;
            if shutdown {
                data.shutdown_active = true;
                shutdown_attempted = true;
            }
            (ticket, data.latest.take(), shutdown)
        };
        if let Some(state) = latest {
            if !shared.data.lock().unwrap().closing {
                if let Err(error) = core.replace(state) {
                    shared
                        .delivery
                        .cancel_all("NATIVE_AUDIO_DELIVERY_OUTPUT_FAILED");
                    diagnostic(&mut shared.data.lock().unwrap(), error);
                }
            }
        }
        if let Some(ticket) = ticket {
            let response = match ticket.interruption {
                Some(value)=>core.interrupt(value,&ticket.control),
                None=>core.request(ticket.raw.clone(), &ticket.control),
            };
            let snapshot = core.snapshot();
            let mut data = shared.data.lock().unwrap();
            if ticket
                .control
                .publish(|| {
                    data.snapshot = response.clone();
                    ticket.respond(response);
                })
                .is_none()
            {
                ticket.control.cancel();
                data.snapshot = snapshot;
                data.snapshot["status"] = json!("failed");
                ticket.respond(reply(
                    &data.snapshot,
                    &ticket.id,
                    Some("NATIVE_AUDIO_DEVICE_TIMEOUT"),
                    ticket.target.as_deref(),
                ));
            }
            data.active = None;
            data.signal = core.output.device.signal.clone();
            if ticket.explicit_delivery_retry
                && data.snapshot["error"].is_null()
                && data.snapshot["status"] == "ready"
                && matches!(
                    ticket.raw["operation"]["op"].as_str(),
                    Some("select" | "recover")
                )
            {
                if let Some(state) = &data.current {
                    if let Err(error) =
                        shared
                            .delivery
                            .admit(state, state.clock.tick.load(Ordering::Acquire), true)
                    {
                        diagnostic(&mut data, error);
                    }
                }
            }
            shared.notify();
        } else if shutdown {
            let snapshot = core.snapshot();
            let response=core.request(json!({"protocol":"native-audio-device/1","requestId":"device:shutdown","hostSession":host,"inventoryRevision":snapshot["inventoryRevision"],"operation":{"op":"close"}}),&Control::default());
            let mut data = shared.data.lock().unwrap();
            data.snapshot = response;
            data.signal = core.output.device.signal.clone();
            data.shutdown_active = false;
            shared.notify();
            // Failed retirement keeps this native owner parked until an explicit
            // close retry. Dropping the front door never fabricates a close ack.
        }
        // Apply the most recent committed intent before a freshly selected
        // generation can start. Intermediate presentation packets may coalesce.
        if let Err(error) = direct::pump(&shared, &observation) {
            diagnostic(&mut shared.data.lock().unwrap(), error);
        }
        let latest = { shared.data.lock().unwrap().latest.take() };
        if let Some(state) = latest {
            if !shared.data.lock().unwrap().closing {
                if let Err(error) = core.replace(state) {
                    shared
                        .delivery
                        .cancel_all("NATIVE_AUDIO_DELIVERY_OUTPUT_FAILED");
                    diagnostic(&mut shared.data.lock().unwrap(), error);
                }
            }
        }
        let delivery_before = shared.delivery.summary();
        if let Err(error) = core.poll() {
            shared
                .delivery
                .cancel_all("NATIVE_AUDIO_DELIVERY_OUTPUT_FAILED");
            diagnostic(&mut shared.data.lock().unwrap(), error);
        }
        let snapshot = core.snapshot();
        let mut data = shared.data.lock().unwrap();
        let prior_snapshot = data.snapshot.clone();
        let prior_metrics = data.metrics.clone();
        // Keep operation diagnostics in the public observation until another
        // completed operation replaces them; ordinary idle wakes don't erase it.
        let prior_error = data.snapshot["error"].clone();
        data.snapshot = snapshot;
        if data.snapshot["status"] != "ready" {
            data.snapshot["error"] = prior_error;
        }
        data.signal = core.output.device.signal.clone();
        data.metrics = json!({"voices":core.output.active_count(),"decodes":core.output.cache.work.loads,"residentBytes":core.output.cache.resident_bytes()});
        if data.snapshot != prior_snapshot
            || data.metrics != prior_metrics
            || shared.delivery.summary() != delivery_before
        {
            shared.notify();
        }
        if data.snapshot["status"] == "closed" {
            return Ok(());
        }
    }
}
pub struct AudioPort {
    shared: Arc<Shared>,
    owner: Option<JoinHandle<()>>,
    supervisor: Option<JoinHandle<()>>,
    state: Option<Arc<State>>,
    observation: crate::native_audio_cursor_trace::Observation,
}
impl AudioPort {
    pub fn new(root: PathBuf, host: String) -> Result<Self, String> {
        Self::with_backend(root, host, crate::audio::assembly::native_backend)
    }
    pub fn with_backend<B: Backend + 'static>(
        root: PathBuf,
        host: String,
        factory: impl FnOnce() -> B + Send + 'static,
    ) -> Result<Self, String> {
        Self::with_backend_and_wake(root, host, factory, Arc::new(|| {}))
    }
    pub fn with_backend_and_wake<B: Backend + 'static>(
        root: PathBuf,
        host: String,
        factory: impl FnOnce() -> B + Send + 'static,
        wake: Arc<dyn Fn() + Send + Sync>,
    ) -> Result<Self, String> {
        Self::with_backend_and_observation(root, host, factory, wake, None)
    }
    pub fn with_backend_and_observation<B: Backend + 'static>(
        root: PathBuf,
        host: String,
        factory: impl FnOnce() -> B + Send + 'static,
        wake: Arc<dyn Fn() + Send + Sync>,
        observation: crate::native_audio_cursor_trace::Observation,
    ) -> Result<Self, String> {
        if host.is_empty() || host.len() > 256 {
            return Err("NATIVE_AUDIO_HOST_SESSION".into());
        }
        let shared = Arc::new(Shared {
            owner_thread: OnceLock::new(),
            notifications: AtomicU64::new(0),
            data: Mutex::new(Data {
                direct: None,
                direct_failure: None,
                snapshot: json!({"protocol":"native-audio-device/1","requestId":"device:snapshot","hostSession":host,"inventoryRevision":0,"generation":0,"status":"unavailable","selected":null,"devices":[],"error":null}),
                queue: VecDeque::new(),
                active: None,
                latest: None,
                current: None,
                signal: None,
                closing: false,
                shutdown: false,
                shutdown_active: false,
                finished: false,
                epoch: 0,
                metrics: json!({"voices":0,"decodes":0,"residentBytes":0}),
                diagnostic: None,
                explicit_control: false,
            }),
            delivery: Arc::new(ai_game_audio::ledger::Ledger::default()),
            changed: Condvar::new(),
            wake,
        });
        let watcher = shared.clone();
        let supervisor = thread::Builder::new()
            .name("native-audio-deadlines".into())
            .spawn(move || supervisor(watcher))
            .map_err(|e| e.to_string())?;
        let worker = shared.clone();
        let observed = observation.clone();
        let decode_context = crate::resource_decode_live::capture();
        let owner = match thread::Builder::new()
            .name("native-audio-owner-v2".into())
            .spawn(move || {
                let _decode_scope = crate::resource_decode_live::enter(decode_context);
                let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                    owner(worker.clone(), root, host, factory, observed)
                }))
                .unwrap_or_else(|_| Err("NATIVE_AUDIO_OWNER_PANIC".into()));
                complete_owner(&worker, result.err());
            }) {
            Ok(owner) => owner,
            Err(error) => {
                complete_owner(&shared, Some("NATIVE_AUDIO_OWNER_START".into()));
                let _ = supervisor.join();
                return Err(error.to_string());
            }
        };
        Ok(Self {
            shared,
            owner: Some(owner),
            supervisor: Some(supervisor),
            state: None,
            observation,
        })
    }
    pub fn control(&self) -> DeviceControl {
        DeviceControl {
            shared: self.shared.clone(),
        }
    }
    pub fn request(&self, raw: Value) -> Receiver<Value> {
        self.control().request(raw)
    }
    pub fn startup_request(&self, raw: Value) -> Receiver<Value> {
        self.control().request_kind(raw, true)
    }
    pub fn apply(&mut self, packet: Value, resources: Option<Vec<Value>>) -> Result<(), String> {
        if self.direct() {
            return Err("NATIVE_AUDIO_DIRECT_OWNER_REQUIRED".into());
        }
        self.state = Some(direct::apply(
            &self.shared,
            packet,
            resources,
            &self.observation,
        )?);
        Ok(())
    }
    pub fn clock(&self, tick: u64, paused: bool) -> Result<(), String> {
        if self.direct() {
            return Ok(());
        }
        direct::clock(&self.shared, tick, paused)
    }
    pub fn snapshot(&self) -> Value {
        self.control().snapshot()
    }
    pub fn work(&self) -> Value {
        let data = self.shared.data.lock().unwrap();
        json!({"activeOperations":usize::from(data.active.is_some()||data.shutdown_active),"queuedOperations":data.queue.len(),"pendingPresentations":usize::from(data.latest.is_some()),"ownerFinished":data.finished,"output":data.metrics,"diagnostic":data.diagnostic,"directFailure":data.direct_failure,"directAudio":data.direct.as_ref().map(|c|c.report()),"delivery":self.shared.delivery.summary()})
    }
    pub fn take_delivery_receipts(&self) -> Vec<Value> {
        self.shared.delivery.take_receipts()
    }
    pub fn request_shutdown(&self) {
        let mut data = self.shared.data.lock().unwrap();
        if let Some(channel) = &data.direct {
            channel.policy(true, true);
        }
        data.shutdown = true;
        data.closing = true;
        self.shared
            .delivery
            .cancel_all("NATIVE_AUDIO_DELIVERY_CLOSED");
        silence(&data);
        if let Some(state) = &data.current {
            state.clock.paused.store(true, Ordering::Release);
        }
        if let Some(active) = &data.active {
            active.control.cancel();
        }
        while let Some(ticket) = data.queue.pop_front() {
            ticket.control.cancel();
            ticket.respond(reply(
                &data.snapshot,
                &ticket.id,
                Some("NATIVE_AUDIO_DEVICE_CLOSED"),
                ticket.target.as_deref(),
            ));
        }
        data.epoch = data.epoch.wrapping_add(1);
        self.shared.notify();
    }
    pub fn finish(&mut self) -> Result<(), String> {
        self.request_shutdown();
        if self.owner.as_ref().is_some_and(|h| !h.is_finished())
            || self.supervisor.as_ref().is_some_and(|h| !h.is_finished())
        {
            return Err("NATIVE_AUDIO_CLOSE_PENDING".into());
        }
        if let Some(h) = self.owner.take() {
            h.join().map_err(|_| "NATIVE_AUDIO_OWNER_PANIC")?;
        }
        if let Some(h) = self.supervisor.take() {
            h.join().map_err(|_| "NATIVE_AUDIO_SUPERVISOR_PANIC")?;
        }
        Ok(())
    }
    pub fn is_finished(&self) -> bool {
        self.owner.as_ref().is_none_or(JoinHandle::is_finished)
            && self.supervisor.as_ref().is_none_or(JoinHandle::is_finished)
    }
}
impl Drop for AudioPort {
    fn drop(&mut self) {
        self.request_shutdown();
    }
}

/// Detached command capability. It cannot publish presentation state, touch
/// authoritative clocks, join threads or relinquish the native device owner.
#[derive(Clone)]
pub struct DeviceControl {
    shared: Arc<Shared>,
}
impl DeviceControl {
    /// Reliable bounded policy transition; owns neither clocks nor device state.
    pub(crate) fn interrupt(&self, interrupted:bool) -> Result<Receiver<Value>,String> {
        let (sent,received)=mpsc::sync_channel(1);
        let mut data=self.shared.data.lock().unwrap();
        if data.closing || data.shutdown || data.finished {return Err("NATIVE_AUDIO_DEVICE_CLOSED".into());}
        if data.queue.len()>=4 {return Err("NATIVE_AUDIO_DEVICE_QUEUE_FULL".into());}
        let deadline=Instant::now()+TIMEOUT;
        let target=data.snapshot["selected"].as_str().map(str::to_owned);
        data.queue.push_back(Arc::new(Ticket{interruption:Some(interrupted),raw:Value::Null,id:"device:lifecycle".into(),target,deadline,
            control:Control::until(deadline),explicit_delivery_retry:false,reply:Mutex::new(Some(sent))}));
        data.epoch=data.epoch.wrapping_add(1);self.shared.notify();Ok(received)
    }
    pub fn request(&self, raw: Value) -> Receiver<Value> {
        self.request_kind(raw, false)
    }
    pub fn explicit_requested(&self) -> bool {
        self.shared.data.lock().unwrap().explicit_control
    }
    pub fn closing(&self) -> bool {
        let data = self.shared.data.lock().unwrap();
        data.closing || data.shutdown
    }
    fn request_kind(&self, raw: Value, automatic: bool) -> Receiver<Value> {
        let (sent, received) = mpsc::sync_channel(1);
        let mut data = self.shared.data.lock().unwrap();
        expire(&mut data, Instant::now());
        if automatic && data.explicit_control {
            let _ = sent.try_send(reply(
                &data.snapshot,
                raw["requestId"].as_str().unwrap_or("invalid"),
                Some("NATIVE_AUDIO_STARTUP_CANCELLED"),
                None,
            ));
            return received;
        }
        if !automatic {
            data.explicit_control = true;
        }
        let request = validate_request(&raw, &data.snapshot, data.closing || data.shutdown);
        let (id, target) = match request {
            Ok(value) => value,
            Err(code) => {
                let id = raw["requestId"]
                    .as_str()
                    .filter(|s| s.len() <= 256)
                    .unwrap_or("invalid");
                let _ = sent.try_send(reply(&data.snapshot, id, Some(code), None));
                return received;
            }
        };
        if data.finished {
            let code = if data.snapshot["status"] == "closed" && raw["operation"]["op"] == "close" {
                None
            } else {
                Some("NATIVE_AUDIO_OWNER_STOPPED")
            };
            let _ = sent.try_send(reply(&data.snapshot, &id, code, target.as_deref()));
            return received;
        }
        if data.queue.len() >= 4 {
            let _ = sent.try_send(reply(
                &data.snapshot,
                &id,
                Some("NATIVE_AUDIO_DEVICE_QUEUE_FULL"),
                target.as_deref(),
            ));
            return received;
        }
        let deadline = Instant::now() + TIMEOUT;
        data.queue.push_back(Arc::new(Ticket {
            interruption: None,
            raw,
            id,
            target,
            deadline,
            control: Control::until(deadline),
            explicit_delivery_retry: !automatic,
            reply: Mutex::new(Some(sent)),
        }));
        data.epoch = data.epoch.wrapping_add(1);
        self.shared.notify();
        received
    }
    pub fn snapshot(&self) -> Value {
        let data = self.shared.data.lock().unwrap();
        let mut r = data.snapshot.clone();
        if r["status"] == "ready" && data.signal.as_ref().is_some_and(|s| !s.live()) {
            r["status"] = json!("unavailable");
        }
        r
    }
}
