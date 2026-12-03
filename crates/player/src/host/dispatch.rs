//! Schedule and VM share the native-simulation owner; no window ACK
//! participates in ordinary Tick admission. Reliable deliveries are bounded.
use crate::delivery_budget as budget;
use crate::execution_host::SimulationRunner;
use ai_game_presentation::frame::AudioCommit;
use ai_game_presentation::frame::{CommittedFrame, PersistenceReceipt, ProjectionRefresh};

use ai_game_interaction::audit::NativeInputAudit;
#[cfg(test)]
#[path="game_pause_tests.rs"]
mod game_pause_tests;
use ai_game_runtime::host_schedule::{Decision, HostSchedule, MAX_DEBT_NS, PERIOD_NS};
use serde_json::{Value, json};
#[cfg(test)]
use std::thread;
use std::{
    collections::VecDeque,
    sync::{Arc, Condvar, Mutex},
    thread::JoinHandle,
    time::{Duration, Instant},
};

const DELIVERY_LIMIT: usize = 8;
// Cancellation has one reserved terminal slot even if the consumer stops reading.
const NORMAL_LIMIT: usize = DELIVERY_LIMIT - 1;
const INPUT_LIMIT: usize = 256;
const SAVE_LIMIT: usize = 16;

use ai_game_presentation::frame::Delivery;
// The slot and charge stay in the reliable queue while its frame is prepared.
struct QueuedDelivery {
    applied_inputs: u64,
    source_bytes: usize,
    audio: Option<Result<AudioCommit, String>>,
    key: u64,
    value: Option<Result<Delivery, String>>,
    ready: bool,
    has_inputs: bool,
}
impl QueuedDelivery {
    fn new(key: u64, mut value: Result<Delivery, String>, audio_lane: bool) -> Self {
        let audio = if audio_lane {
            if let Ok(Delivery::Frame(frame)) = &mut value {
                Some(
                    frame
                        .identity
                        .validate()
                        .map_err(str::to_owned)
                        .map(|()| AudioCommit {
                            identity: frame.identity.clone(),
                            packet: frame.audio.take(),
                        }),
                )
            } else {
                None
            }
        } else {
            None
        };
        if let Ok(Delivery::Frame(frame)) = &value {
            crate::render_timeline::point("preparation.queued", frame.identity.tick);
        }
        let has_inputs = matches!(&value, Ok(Delivery::Frame(_)));
        let ready = !matches!(&value,Ok(Delivery::Frame(f)) if f.preparation.is_some() || f.shared_snapshot.is_some())
            && !matches!(&value, Ok(Delivery::ProjectionRefresh(r)) if r.pending_scene.is_some());
        Self {
            key,
            value: Some(value),
            ready,
            has_inputs,
            audio,
            applied_inputs: 0,
            source_bytes: 0,
        }
    }
}
#[path = "preparation.rs"]
mod preparation;

enum Save {
    Host {
        id: String,
        slot: String,
        load: bool,
    },
    Sdk {
        session: String,
        id: String,
        replacing: bool,
    },
}
impl Save {
    fn id(&self) -> &str {
        match self {
            Self::Host { id, .. } | Self::Sdk { id, .. } => id,
        }
    }
}
enum Flight {
    ProjectionRefresh,
    Tick(Vec<Value>),
    Save {
        was_paused: bool,
        blocks_input: bool,
    },
}
#[derive(Clone, Copy, PartialEq)]
enum RefreshStage {
    Requested,
    InFlight,
    Preparing,
    Ready,
}
struct Refresh {
    request: u64,
    stage: RefreshStage,
    resume: bool,
}
// A single save borrows the existing reliable preparation frontier. This is not
// a second visual owner or a renderer readback; only the preparer captures it.
struct HistoryCapture {
    serial: u64,
    frontier: u64,
    origin: ai_game_application::persistence::jobs::Origin,
}
struct State {
    frame_limit: usize,
    game_route: Option<ai_game_runtime::input::GameRoute>,
    audio_direct: Option<crate::audio::direct::Channel>,
    pending_save: Option<ai_game_application::persistence::jobs::Origin>,
    pending_replacing: bool,
    replacement_last: Value,
    replacement_capture_ns: u128,
    replacement_io_count: u64,
    replacement_io_total: i128,
    replacement_io_max: i128,
    io_started: i128,
    io_ready: bool,
    history_request: Option<HistoryCapture>,
    history_result: Option<(
        u64,
        Result<crate::projection::detached_history::History, String>,
    )>,
    history_pending: Option<u64>,
    history_serial: u64,
    history_started: i128,
    history_capture_ns: i128,
    history_capture_tick: Option<u64>,
    io_count: u64,
    io_total: i128,
    io_max: i128,
    inputs_during_io: u64,
    execution_wait: crate::native_host_wait::Observation,
    #[cfg(test)]
    completion_thread: Option<std::thread::ThreadId>,
    delivery_charges: VecDeque<(i128, usize)>,
    delivery_bytes: usize,
    delivery_peak: usize,
    delivery_stalled: bool,
    delivery_failed: bool,
    refresh: Option<Refresh>,
    origin: Instant,
    core: HostSchedule,
    tick: u64,
    // Session-control progress is monotonic even when a load rewinds world Tick.
    completed_steps: u64,
    inputs: Vec<Value>,
    initial_inputs_admitted: bool,
    saves: VecDeque<Save>,
    flight: Option<Flight>,
    committed_inputs: VecDeque<Vec<Value>>,
    delivered_inputs: Vec<Value>,
    stop_tick: Option<u64>,
    restore_was_paused: bool,
    deliveries: VecDeque<QueuedDelivery>,
    next_delivery: u64,
    audio_lane: bool,
    audio_delivered: u64,
    preparation_count: u64,
    display_batches: u64,
    display_objects: u64,
    display_seeds: u64,
    preparation_elapsed: Duration,
    preparation_max: Duration,
    audit: NativeInputAudit,
    cancelled: bool,
    ended: bool,
    awaiting_restore: bool,
    failed: bool,
    terminal_failure: Option<String>,
    wake_epoch: u64,
    visual_enabled: bool,
}
impl State {
    fn sync_audio(&self) {
        if let Some(audio) = &self.audio_direct {
            audio.policy(
                self.core.paused()
                    || self.core.overloaded()
                    || self.delivery_stalled
                    || self.failed
                    || self.awaiting_restore
                    || self.refresh.is_some()
                    || matches!(
                        self.flight,
                        Some(Flight::Save {
                            blocks_input: true,
                            ..
                        })
                    ),
                self.cancelled || self.ended,
            );
        }
    }
    fn queue(&mut self, mut value: Result<Delivery, String>) {
        let has_inputs = matches!(&value, Ok(Delivery::Frame(_)));
        if let Some(audio) = &self.audio_direct {
            use ai_game_runtime::commit::CommitKind;
            let result = match &mut value {
                Ok(Delivery::Frame(frame)) => frame
                    .identity
                    .validate()
                    .map_err(str::to_owned)
                    .and_then(|()| {
                        audio.publish(
                            frame.identity.clone(),
                            CommitKind::Tick,
                            frame.audio.take(),
                            None,
                        )
                    }),
                Ok(Delivery::Persistence(receipt)) => {
                    let kind = if receipt.snapshot.is_some() {
                        CommitKind::Replacement
                    } else {
                        CommitKind::Control
                    };
                    let resources = receipt.audio.as_ref().map(|_| {
                        receipt
                            .snapshot
                            .as_ref()
                            .and_then(|s| s["payload"]["resources"].as_array())
                            .cloned()
                            .unwrap_or_default()
                    });
                    audio.publish(
                        receipt.identity.clone(),
                        kind,
                        receipt.audio.clone(),
                        resources,
                    )
                }
                _ => Ok(()),
            };
            if let Err(error) = result {
                audio.fail(error.clone());
                self.delivery_failed = true;
                self.failed = true;
                self.core.fail();
                value = Err(error);
            }
        }
        self.sync_audio();
        self.next_delivery = self.next_delivery.wrapping_add(1);
        let mut slot = QueuedDelivery::new(
            self.next_delivery,
            value,
            self.audio_lane && self.audio_direct.is_none(),
        );
        slot.has_inputs |= has_inputs;
        if self.visual_enabled {
            slot.ready = false;
            slot.applied_inputs = self.audit.applied_count();
        }
        self.deliveries.push_back(slot);
    }

    fn begin_flight(&mut self, flight: Flight) {
        use crate::native_host_wait::Kind;
        let kind = match &flight {
            Flight::Tick(_) => Kind::Tick,
            Flight::Save { .. } => Kind::Persistence,
            Flight::ProjectionRefresh => Kind::ProjectionRefresh,
        };
        self.execution_wait.begin(kind, self.now());
        self.flight = Some(flight);
        self.sync_audio();
    }
    fn take_flight(&mut self) -> Option<Flight> {
        #[cfg(test)]
        if self.flight.is_some() {
            self.completion_thread = Some(std::thread::current().id());
        }
        self.execution_wait.finish(self.now());
        self.flight.take()
    }
    fn wait_boundary(&self) -> &'static str {
        if self.ended {
            "ended"
        } else if self.cancelled {
            "cancelling"
        } else if self.failed {
            "failed"
        } else if self.pending_replacing && !self.io_ready {
            "replacement-prepare"
        } else if self.flight.is_some() {
            "worker"
        } else if self.awaiting_restore {
            "restore-consumer"
        } else if self.refresh.is_some() {
            "projection-refresh"
        } else if !self.can_deliver() {
            "reliable-delivery-backpressure"
        } else if self.core.overloaded() {
            "overloaded"
        } else if self.core.paused() {
            "paused"
        } else {
            "fixed-period"
        }
    }

    fn io_reservation(&self) -> usize {
        usize::from(
            self.pending_save.is_some() && !matches!(self.flight, Some(Flight::Save { .. })),
        )
    }
    fn reservation(&self) -> usize {
        budget::reservation_for(self.frame_limit)
    }
    fn delivery_reserved(&self) -> usize {
        self.delivery_bytes
            + (usize::from(self.flight.is_some()) + self.io_reservation()) * self.reservation()
            + budget::TERMINAL_BYTES
            + 2 * budget::INPUT_BYTES
    }
    fn can_deliver(&self) -> bool {
        self.audio_direct
            .as_ref()
            .is_none_or(|a| a.can_reserve_count(1 + usize::from(self.pending_save.is_some())))
            && self.deliveries.len() + usize::from(self.pending_save.is_some()) < NORMAL_LIMIT
            && !self.delivery_stalled
            && !self.delivery_failed
            && self.delivery_bytes
                + (1 + usize::from(self.pending_save.is_some())) * self.reservation()
                + budget::TERMINAL_BYTES
                + 2 * budget::INPUT_BYTES
                <= budget::queue_limit_for(self.frame_limit)
    }
    fn delivery_report(&self) -> Value {
        let now = self.now();
        json!({"version":"player-delivery-bounds/1","queuedBytes":self.delivery_bytes,
        "reservedBytes":self.delivery_reserved(),"peakQueuedBytes":self.delivery_peak,"capacityBytes":budget::queue_limit_for(self.frame_limit),
        "messageCapacityBytes":self.frame_limit,"oldestAgeMs":self.delivery_charges.front().map(|(at,_)|(now-at).max(0)as f64/1e6).unwrap_or(0.),
        "overload":if self.delivery_stalled{Some("NATIVE_DELIVERY_TIMEOUT")}else if !self.can_deliver()&&!self.delivery_failed&&self.deliveries.len()<NORMAL_LIMIT{Some("NATIVE_DELIVERY_BYTES_BACKPRESSURE")}else{None},"failed":self.delivery_failed})
    }
    fn enqueue(&mut self, mut value: Result<Delivery, String>, inputs: usize) -> bool {
        let mut admitted = true;
        let bytes = match budget::delivery_bytes(&value, inputs) {
            Ok(n) => n,
            Err(error) => {
                admitted = false;
                value = Err(budget::rejected_delivery(&value, &error));
                self.delivery_failed = true;
                self.failed = true;
                self.core.fail();
                budget::delivery_bytes(&value, 0).expect("bounded terminal descriptor")
            }
        };
        self.delivery_bytes += bytes;
        self.delivery_peak = self.delivery_peak.max(self.delivery_bytes);
        self.delivery_charges.push_back((self.now(), bytes));
        self.queue(value);
        admitted
    }
    fn enqueue_measured_frame(
        &mut self,
        frame: crate::execution_host::MeasuredFrame,
        inputs: usize,
    ) {
        // The worker admitted this exact owned frame. Nothing can mutate it before here.
        let (delivery, bytes) = frame
            .into_delivery(inputs)
            .expect("admitted frame and bounded input reservation");
        // A small no-change receipt can retain a full shared visual state after
        // preparation. Reserve its existing worst-case bound before admission.
        let source_bytes = bytes;
        let bytes = if self.visual_enabled {
            self.reservation()
        } else {
            bytes
        };
        self.delivery_bytes += bytes;
        self.delivery_peak = self.delivery_peak.max(self.delivery_bytes);
        self.delivery_charges.push_back((self.now(), bytes));
        self.queue(Ok(delivery));
        self.deliveries.back_mut().unwrap().source_bytes = source_bytes;
    }
    fn expire_delivery(&mut self) -> bool {
        if !self.delivery_stalled
            && self
                .delivery_charges
                .front()
                .is_some_and(|(at, _)| self.now() - at >= budget::AGE_NS)
        {
            self.delivery_stalled = true;
            let now = self.now();
            self.core.pause(now);
            true
        } else {
            false
        }
    }
    fn clear_delivery_stall(&mut self) -> Result<(), &'static str> {
        if self.delivery_failed {
            return Err("NATIVE_DELIVERY_REOPEN_REQUIRED");
        }
        if self.delivery_stalled {
            if !self.deliveries.is_empty() || self.flight.is_some() {
                return Err("NATIVE_DELIVERY_TIMEOUT");
            }
            self.delivery_stalled = false;
        }
        Ok(())
    }
    fn now(&self) -> i128 {
        self.origin.elapsed().as_nanos() as i128
    }
    fn reserved(&self) -> usize {
        self.deliveries.len() + usize::from(self.flight.is_some()) + self.io_reservation()
    }
    fn input_count(&self) -> usize {
        self.inputs.len()
            + match &self.flight {
                Some(Flight::Tick(v)) => v.len(),
                _ => 0,
            }
    }
}
struct Shared {
    visual: Mutex<Option<crate::visual_delivery::Channel>>,
    cancellation: Arc<crate::execution_host::Cancellation>,
    owner_thread: Mutex<Option<std::thread::ThreadId>>,
    notify: Mutex<Option<Box<dyn Fn() + Send>>>,
    #[cfg(test)]
    preparation_probe: Mutex<Option<Box<dyn FnMut() + Send>>>,
    state: Mutex<State>,
    wake: Condvar,
    simulation_wake: ai_game_platform_wait::Sender<()>,
}
impl Shared {
    fn wake_all(&self) {
        self.wake.notify_all();
        // One retained token means "recheck state", never a Tick or reliable
        // output. Full already retains it; disconnected means the owner retired.
        // OS notification errors are latched for the receiver's failure path.
        let _ = self.simulation_wake.try_send(());
    }
}
#[derive(Clone)]
pub(crate) struct Control(Arc<Shared>);
impl Control {
    pub(crate) fn enable_direct_audio(
        &self,
        audio: crate::audio::direct::Channel,
    ) -> Result<(), String> {
        let mut s = self.0.state.lock().unwrap();
        if !s.core.paused()
            || s.flight.is_some()
            || !s.deliveries.is_empty()
            || s.audio_direct.is_some()
        {
            return Err("NATIVE_AUDIO_LANE_START_BUSY".into());
        }
        let weak = Arc::downgrade(&self.0);
        audio.on_progress(Box::new(move || {
            if let Some(shared) = weak.upgrade() {
                let mut s = shared.state.lock().unwrap();
                s.wake_epoch = s.wake_epoch.wrapping_add(1);
                shared.wake_all();
            }
        }));
        s.audio_direct = Some(audio);
        s.audio_lane = true;
        s.sync_audio();
        Ok(())
    }
    pub(crate) fn direct_audio(&self) -> bool {
        self.0.state.lock().unwrap().audio_direct.is_some()
    }
    pub(crate) fn visual(&self) -> Option<crate::visual_delivery::Channel> {
        self.0.visual.lock().unwrap().clone()
    }
    pub(crate) fn enable_visual(
        &self,
        channel: crate::visual_delivery::Channel,
    ) -> Result<(), String> {
        let mut s = self.0.state.lock().unwrap();
        if !s.core.paused() || s.flight.is_some() || !s.deliveries.is_empty() {
            return Err("VISUAL_LANE_START_BUSY".into());
        }
        *self.0.visual.lock().unwrap() = Some(channel);
        s.visual_enabled = true;
        Ok(())
    }
    pub(crate) fn enable_audio_lane(&self) -> Result<(), String> {
        let mut s = self.0.state.lock().expect("host audio lane");
        if !s.core.paused() || s.flight.is_some() || !s.deliveries.is_empty() {
            return Err("NATIVE_AUDIO_LANE_START_BUSY".into());
        }
        s.audio_lane = true;
        Ok(())
    }
    pub(crate) fn poll_audio(&self) -> Result<Option<AudioCommit>, String> {
        let mut s = self.0.state.lock().expect("host audio lane");
        if s.audio_direct.is_some() {
            return Ok(None);
        }
        if !s.audio_lane {
            return Ok(None);
        }
        if s.delivery_failed {
            return Err("NATIVE_DELIVERY_REOPEN_REQUIRED".into());
        }
        for slot in &mut s.deliveries {
            // Reliable controls/replacement/refresh remain explicit boundaries.
            if !slot.has_inputs {
                return Ok(None);
            }
            if let Some(audio) = slot.audio.take() {
                s.audio_delivered += 1;
                return audio.map(Some);
            }
        }
        Ok(None)
    }
    pub(crate) fn install_notify(&self, notify: Option<Box<dyn Fn() + Send>>) {
        *self.0.notify.lock().expect("window notify") = notify;
    }
    fn notify_window(&self) {
        let lock = crate::render_timeline::scope("window.notify-lock");
        let guard = self.0.notify.lock().unwrap_or_else(|e| e.into_inner());
        drop(lock);
        let _send = crate::render_timeline::scope("window.notify-send");
        if let Some(notify) = &*guard {
            notify();
        }
    }

    fn changed(&self, s: &mut State) {
        s.sync_audio();
        if let Some(visual) = self.0.visual.lock().unwrap().as_ref() {
            visual.set_presentation_paused(
                s.core.paused()
                    || s.cancelled
                    || s.failed
                    || s.awaiting_restore
                    || s.refresh.is_some(),
            );
        }
        s.wake_epoch = s.wake_epoch.wrapping_add(1);
        self.0.wake_all();
    }
    fn schedule_wait_failed(&self, error: ai_game_platform_wait::ReceiveError) {
        self.0.cancellation.cancel();
        let mut s = self.0.state.lock().expect("host dispatch");
        s.cancelled = true;
        s.failed = true;
        s.core.fail();
        // No additional reliable slot: the one reserved terminal delivery must
        // carry both cancellation outcomes and this failure, even at capacity.
        s.terminal_failure.get_or_insert_with(|| {
            budget::bound_error(format!("NATIVE_SCHEDULE_WAIT_FAILED: {error:?}"))
        });
        self.changed(&mut s);
        drop(s);
        self.notify_window();
    }
    pub(crate) fn pause(&self) {
        let mut s = self.0.state.lock().expect("host dispatch");
        if let Some(refresh) = &mut s.refresh {
            refresh.resume = false;
        }
        if let Some(Flight::Save { was_paused, .. }) = &mut s.flight {
            *was_paused = true;
        }
        if s.awaiting_restore {
            s.restore_was_paused = true;
        }
        let now = s.now();
        s.core.pause(now);
        self.changed(&mut s);
    }
    pub(crate) fn resume(&self) -> Result<(), &'static str> {
        let mut s = self.0.state.lock().expect("host dispatch");
        if s.cancelled || s.ended {
            return Err("NATIVE_WORKER_CLOSED".into());
        }
        if s.awaiting_restore || s.refresh.is_some() {
            return Err("NATIVE_WORLD_TRANSITION".into());
        }
        s.clear_delivery_stall()?;
        let now = s.now();
        s.core.resume(now)?;
        if let Some(Flight::Save { was_paused, .. }) = &mut s.flight {
            *was_paused = false;
        }
        self.changed(&mut s);
        Ok(())
    }
    pub(crate) fn step(&self) -> Result<(), &'static str> {
        let mut s = self.0.state.lock().expect("host dispatch");
        if s.cancelled || s.ended {
            return Err("NATIVE_WORKER_CLOSED".into());
        }
        if s.awaiting_restore || s.flight.is_some() || s.refresh.is_some() {
            return Err("NATIVE_CONTROL_BUSY".into());
        }
        s.clear_delivery_stall()?;
        s.core.request_step()?;
        self.changed(&mut s);
        Ok(())
    }
    pub(crate) fn completed_steps(&self) -> u64 {
        self.0.state.lock().expect("host dispatch").completed_steps
    }
    pub(crate) fn input(&self, action: &str, value: f64, origin: &str) -> Result<u64, String> {
        self.input_batch(
            &[ai_game_interaction::actions::Action {
                action: action.into(),
                value,
                ui: None,
            }],
            origin,
        )
        .map(|ids| ids[0])
    }
    pub(crate) fn input_batch(
        &self,
        actions: &[ai_game_interaction::actions::Action],
        origin: &str,
    ) -> Result<Vec<u64>, String> {
        let mut s = self.0.state.lock().expect("host dispatch");
        let code = if s.cancelled || s.ended {
            Some("NATIVE_WORKER_CLOSED")
        } else if s.failed || s.delivery_failed {
            Some("SDK_SESSION_FAILED")
        } else if (s.awaiting_restore && origin != "restore_sync")
            || matches!(
                s.flight,
                Some(Flight::Save {
                    blocks_input: true,
                    ..
                })
            )
        {
            Some("NATIVE_WORLD_TRANSITION")
        } else if actions.is_empty() || s.input_count() + actions.len() > INPUT_LIMIT {
            Some("NATIVE_INPUT_QUEUE_LIMIT")
        } else if actions
            .iter()
            .any(|a| a.action.is_empty() || a.action.len() > 256)
        {
            Some("NATIVE_INPUT_ACTION_BYTES")
        } else if actions.iter().any(|a| !a.value.is_finite()) {
            Some("NATIVE_INPUT_VALUE_INVALID")
        } else if actions.iter().any(|a| {
            a.ui.as_ref().is_some_and(|u| {
                u.session.is_empty()
                    || u.session.len() > 256
                    || u.document.is_empty()
                    || u.document.len() > 256
                    || u.node.is_empty()
                    || u.node.len() > 256
                    || u.view == 0
            })
        }) {
            Some("NATIVE_UI_TARGET_INVALID")
        } else {
            None
        };
        let tick = s.tick + u64::from(matches!(s.flight, Some(Flight::Tick(_))));
        if let Some(code) = code {
            if origin != "focus_release"
                && let Some(a) = actions.first()
            {
                s.audit.reject(&a.action, a.value, tick, code);
            }
            return Err(code.into());
        }
        if s.game_route.is_some() || actions.iter().any(|a| a.ui.is_some()) {
            let prospective: Vec<_> = actions
                .iter()
                .map(|a| {
                    let mut v = serde_json::to_value(a).expect("finite action");
                    if let Some(route) = &s.game_route { v["gameRoute"] = json!(route); }
                    v["tick"] = json!(tick);
                    v["auditSequence"] = json!(u64::MAX);
                    v
                })
                .collect();
            let fits = budget::input_bytes(&s.inputs)
                .and_then(|old| {
                    budget::input_bytes(&prospective).map(|new| old + new <= budget::INPUT_BYTES)
                })
                .unwrap_or(false);
            if !fits {
                if let Some(a) = actions.first() {
                    s.audit
                        .reject(&a.action, a.value, tick, "NATIVE_INPUT_QUEUE_LIMIT");
                }
                return Err("NATIVE_INPUT_QUEUE_LIMIT".into());
            }
        }
        let mut ids = Vec::with_capacity(actions.len());
        for action in actions {
            let count = s.input_count() + 1;
            let sequence = s
                .audit
                .accept(&action.action, action.value, tick, count, origin);
            if s.pending_save.is_some() {
                s.inputs_during_io = s.inputs_during_io.saturating_add(1);
            }
            let mut input = serde_json::to_value(action).expect("finite admitted action");
            if let Some(route) = &s.game_route { input["gameRoute"] = json!(route); }
            input["tick"] = json!(tick);
            input["auditSequence"] = json!(sequence);
            s.inputs.push(input);
            ids.push(sequence);
        }
        self.changed(&mut s);
        Ok(ids)
    }
    /// Move already accepted startup inputs before the paused owner is resumed.
    /// Preserve audit IDs and order; these are not new input admissions.
    pub(crate) fn adopt_initial_inputs(&self, inputs: &mut Vec<Value>) -> Result<(), String> {
        let mut s = self.0.state.lock().expect("host dispatch");
        if s.cancelled || s.ended {
            return Err("NATIVE_WORKER_CLOSED".into());
        }
        if s.failed || s.delivery_failed {
            return Err("SDK_SESSION_FAILED".into());
        }
        if s.initial_inputs_admitted
            || !s.core.paused()
            || s.flight.is_some()
            || !s.inputs.is_empty()
            || !s.deliveries.is_empty()
        {
            return Err("NATIVE_INITIAL_INPUT_STATE".into());
        }
        if inputs.len() > INPUT_LIMIT {
            return Err("NATIVE_INPUT_QUEUE_LIMIT".into());
        }
        let mut sequence = 0;
        for input in inputs.iter() {
            if input["tick"].as_u64() != Some(s.tick)
                || !input["action"]
                    .as_str()
                    .is_some_and(|a| !a.is_empty() && a.len() <= 256)
                || !input["value"].as_f64().is_some_and(f64::is_finite)
                || !input["auditSequence"]
                    .as_u64()
                    .is_some_and(|id| id > sequence)
            {
                return Err("NATIVE_INITIAL_INPUT_INVALID".into());
            }
            sequence = input["auditSequence"].as_u64().unwrap();
        }
        if let Some(route) = &s.game_route {
            // Cold startup admission preserves the caller's batch on rejection.
            let mut routed = inputs.clone();
            for input in &mut routed { if input.get("gameRoute").is_none() { input["gameRoute"] = json!(route); } }
            budget::input_bytes(&routed).map_err(|_|"NATIVE_INPUT_QUEUE_LIMIT")?;
            *inputs = routed;
        }
        s.inputs = std::mem::take(inputs);
        s.initial_inputs_admitted = true;
        self.changed(&mut s);
        Ok(())
    }
    pub(crate) fn save(&self, id: &str, slot: &str, load: bool) -> Result<(), String> {
        if !ai_game_storage::container::valid_request_identity(id, slot) {
            return Err("SAVE_REQUEST_INVALID".into());
        }
        let mut s = self.0.state.lock().expect("host dispatch");
        if s.cancelled || s.ended {
            return Err("NATIVE_WORKER_CLOSED".into());
        }
        if s.delivery_failed {
            return Err("NATIVE_DELIVERY_REOPEN_REQUIRED".into());
        }
        if s.flight.is_some() || s.refresh.is_some() {
            return Err("NATIVE_WORKER_BUSY".into());
        }
        if s.saves.len() >= SAVE_LIMIT || s.reserved() + s.saves.len() >= NORMAL_LIMIT {
            return Err("NATIVE_SAVE_QUEUE_LIMIT".into());
        }
        if s.failed && !load {
            return Err("SDK_SESSION_FAILED".into());
        }
        s.saves.push_back(Save::Host {
            id: id.into(),
            slot: slot.into(),
            load,
        });
        self.changed(&mut s);
        Ok(())
    }
    pub(crate) fn cancel(&self) {
        if let Some(visual) = self.visual() {
            visual.close();
        }
        self.0.cancellation.cancel();
        let mut s = self.0.state.lock().expect("host dispatch");
        s.cancelled = true;
        self.changed(&mut s);
    }
    pub(crate) fn request_projection_refresh(&self, request: u64) -> Result<(), String> {
        if request == 0 || request > ((1_u64 << 53) - 1) {
            return Err("NATIVE_REFRESH_REQUEST_INVALID".into());
        }
        let mut s = self.0.state.lock().expect("host dispatch");
        if s.cancelled || s.ended {
            return Err("NATIVE_WORKER_CLOSED".into());
        }
        if s.failed {
            return Err("NATIVE_PROJECTION_REFRESH_FAILED".into());
        }
        if let Some(refresh) = &s.refresh {
            return if refresh.request == request {
                Ok(())
            } else {
                Err("NATIVE_REFRESH_BUSY".into())
            };
        }
        let resume = if s.awaiting_restore {
            !s.restore_was_paused
        } else {
            !s.core.paused()
        };
        let now = s.now();
        s.core.pause(now);
        s.refresh = Some(Refresh {
            request,
            stage: RefreshStage::Requested,
            resume,
        });
        if let Some(visual) = self.visual() {
            visual.hold();
        }
        self.changed(&mut s);
        Ok(())
    }
    pub(crate) fn projection_refreshed(&self, request: u64) -> Result<(), String> {
        let mut s = self.0.state.lock().expect("host dispatch");
        let refresh = s.refresh.as_ref().ok_or("NATIVE_REFRESH_NOT_REQUESTED")?;
        if refresh.request != request || refresh.stage != RefreshStage::Ready || s.awaiting_restore
        {
            return Err("NATIVE_REFRESH_ACK_IDENTITY".into());
        }
        let resume = refresh.resume;
        s.refresh = None;
        if resume && !s.cancelled && !s.failed && !s.delivery_stalled {
            let now = s.now();
            match s.core.resume(now) {
                Ok(()) | Err("HOST_SCHEDULE_OVERLOAD_DEBT") => {}
                Err(code) => return Err(code.into()),
            }
        }
        self.changed(&mut s);
        Ok(())
    }
    pub(crate) fn paused(&self) -> bool {
        self.0.state.lock().expect("host dispatch").core.paused()
    }
    pub(crate) fn overloaded(&self) -> bool {
        let s = self.0.state.lock().expect("host dispatch");
        s.core.overloaded() || s.delivery_stalled
    }
    pub(crate) fn busy(&self) -> bool {
        let s = self.0.state.lock().expect("host dispatch");
        s.flight.is_some()
            || s.pending_save.is_some()
            || s.refresh.is_some()
            || !s.saves.is_empty()
            || !s.deliveries.is_empty()
    }
    pub(crate) fn tick_in_flight(&self) -> bool {
        matches!(
            self.0.state.lock().expect("host dispatch").flight,
            Some(Flight::Tick(_))
        )
    }
    pub(crate) fn stop_at(&self, tick: Option<u64>) {
        let mut s = self.0.state.lock().expect("host dispatch");
        s.stop_tick = tick;
    }
    // Presentation explicitly acknowledges replacement only after admission and
    // resource replacement succeed. Ordinary frames never require this ACK.
    pub(crate) fn restored(&self) -> Result<(), String> {
        let mut s = self.0.state.lock().expect("host dispatch");
        if !s.awaiting_restore {
            return Err("NATIVE_WORLD_TRANSITION_MISSING".into());
        }
        if let Some(audio) = &s.audio_direct {
            // This is the lifecycle release, never an ordinary Tick acknowledgment.
            audio.release_frontier()?;
        }
        s.awaiting_restore = false;
        let now = s.now();
        if !s.restore_was_paused && !s.cancelled && s.refresh.is_none() && !s.delivery_stalled {
            s.core.resume(now).map_err(str::to_owned)?;
        }
        self.changed(&mut s);
        Ok(())
    }
    pub(crate) fn report(&self) -> Value {
        let s = self.0.state.lock().expect("host dispatch");
        json!({"version":"player-host-dispatch/1","audioLane":{"enabled":s.audio_lane,"direct":s.audio_direct.as_ref().map(|a|a.report()),"delivered":s.audio_delivered,"pending":s.deliveries.iter().filter(|slot|slot.audio.is_some()).count()},"preparation":{"displayBatches":s.display_batches,"displayCapturedObjects":s.display_objects,"displaySeeds":s.display_seeds,"count":s.preparation_count,"elapsedMs":s.preparation_elapsed.as_secs_f64()*1000.,"maxElapsedMs":s.preparation_max.as_secs_f64()*1000.,"pending":s.deliveries.iter().filter(|slot|!slot.ready).count(),"owner":"native-presentation-prepare"},"executionWait":s.execution_wait.report(s.now(),s.wait_boundary()),"replacementPreparation":{"last":s.replacement_last,"ownerCaptureNs":s.replacement_capture_ns,"pending":if s.pending_replacing {s.pending_save.as_ref().map(|o|json!({"requestId":o.id,"captureTick":o.tick,"stage":if s.io_ready{"completion"}else{"io"}}))}else{None},"completedIo":s.replacement_io_count,"totalIoMs":s.replacement_io_total as f64/1e6,"maxIoMs":s.replacement_io_max as f64/1e6},"asyncSave":{"pending":s.pending_save.as_ref().filter(|_|!s.pending_replacing).map(|o|json!({"requestId":o.id,"captureTick":o.tick,"replacing":s.pending_replacing,"stage":if s.io_ready{"completion"}else{"io"}})),"completedIo":s.io_count,"acceptedInputsDuringIo":s.inputs_during_io,"totalIoMs":s.io_total as f64/1e6,"maxIoMs":s.io_max as f64/1e6},"deliveryBudget":s.delivery_report(),"projectionRefresh":s.refresh.as_ref().map(|r|json!({"request":r.request,"ready":r.stage==RefreshStage::Ready})),"tick":s.tick,"paused":s.core.paused(),"overloaded":s.core.overloaded()||s.delivery_stalled,"failed":s.failed,
            "visualHistorySave":{"pending":s.history_pending.is_some(),"captureTick":s.history_capture_tick,"captureMs":s.history_capture_ns as f64/1e6},
            "inFlight":s.flight.is_some(),"pendingInputs":s.inputs.len(),"ownedInputs":s.input_count(),"queuedDeliveries":s.deliveries.len(),
            "deliveryLimit":DELIVERY_LIMIT,"awaitingRestore":s.awaiting_restore,"cancelled":s.cancelled,"ended":s.ended})
    }
}
pub(crate) struct SimulationDispatch {
    control: Control,
    thread: Option<JoinHandle<()>>,
    preparation_thread: Option<JoinHandle<()>>,
}
impl SimulationDispatch {
    /// Initial DTOs must already have been taken by the caller. Starts paused;
    /// the ordinary host resumes only once its initial presentation is ready.
    pub(crate) fn start(
        worker: SimulationRunner,
        tick: u64,
        audit: NativeInputAudit,
    ) -> Result<Self, String> {
        #[cfg(target_os = "android")]
        let pacing = crate::entry::mobile::clock_pacing()?;
        #[cfg(not(target_os = "android"))]
        let pacing = ai_game_runtime::host_schedule::ClockPacing::Strict;
        Self::start_configured(worker, tick, audit, ai_game_application::persistence::jobs::Options::default(), pacing)
    }
    #[cfg(test)]
    fn start_with_io_options(
        worker: SimulationRunner,
        tick: u64,
        audit: NativeInputAudit,
        options: ai_game_application::persistence::jobs::Options,
    ) -> Result<Self, String> {
        Self::start_configured(worker, tick, audit, options, ai_game_runtime::host_schedule::ClockPacing::Strict)
    }
    fn start_configured(
        mut worker: SimulationRunner,
        tick: u64,
        audit: NativeInputAudit,
        options: ai_game_application::persistence::jobs::Options,
        pacing: ai_game_runtime::host_schedule::ClockPacing,
    ) -> Result<Self, String> {
        if worker.in_flight() {
            return Err("NATIVE_WORKER_BUSY".into());
        }
        let mut core = HostSchedule::with_pacing(0, PERIOD_NS, pacing).map_err(str::to_owned)?;
        core.pause(0);
        let (simulation_wake, simulation_wait) = ai_game_platform_wait::bounded(1)
            .map_err(|e| format!("NATIVE_SCHEDULE_WAIT_CREATE: {e}"))?;
        let control = Control(Arc::new(Shared {
            visual: Mutex::new(None),
            cancellation: worker.cancellation(),
            owner_thread: Mutex::new(None),
            notify: Mutex::new(None),
            #[cfg(test)]
            preparation_probe: Mutex::new(None),
            state: Mutex::new(State {
                frame_limit: budget::frame_limit(),
                game_route: worker.initial_game_pause().map(|c|ai_game_runtime::input::GameRoute {session:worker.initial_identity().session.clone(),revision:c.route_revision}),
                audio_direct: None,
                pending_save: None,
                pending_replacing: false,
                replacement_last: Value::Null,
                replacement_capture_ns: 0,
                replacement_io_count: 0,
                replacement_io_total: 0,
                replacement_io_max: 0,
                io_started: 0,
                io_ready: false,
                history_request: None,
                history_result: None,
                history_pending: None,
                history_serial: 0,
                history_started: 0,
                history_capture_ns: 0,
                history_capture_tick: None,
                io_count: 0,
                io_total: 0,
                io_max: 0,
                inputs_during_io: 0,
                execution_wait: Default::default(),
                #[cfg(test)]
                completion_thread: None,
                delivery_charges: VecDeque::new(),
                delivery_bytes: 0,
                delivery_peak: 0,
                delivery_stalled: false,
                delivery_failed: false,
                refresh: None,
                origin: Instant::now(),
                core,
                tick,
                completed_steps: 0,
                inputs: Vec::new(),
                initial_inputs_admitted: false,
                saves: VecDeque::new(),
                flight: None,
                committed_inputs: VecDeque::new(),
                delivered_inputs: Vec::new(),
                stop_tick: None,
                restore_was_paused: true,
                deliveries: VecDeque::new(),
                next_delivery: 0,
                audio_lane: false,
                audio_delivered: 0,
                preparation_count: 0,
                display_batches: 0,
                display_objects: 0,
                display_seeds: 0,
                preparation_elapsed: Duration::ZERO,
                preparation_max: Duration::ZERO,
                audit,
                cancelled: false,
                ended: false,
                awaiting_restore: false,
                failed: false,
                terminal_failure: None,
                wake_epoch: 0,
                visual_enabled: false,
            }),
            wake: Condvar::new(),
            simulation_wake,
        }));
        let thread = worker.start_schedule(control.clone(), options, simulation_wait)?;
        let preparation_thread = match preparation::PresentationPreparer::start(control.clone()) {
            Ok(thread) => thread,
            Err(error) => {
                control.cancel();
                let _ = thread.join();
                return Err(error);
            }
        };
        Ok(Self {
            control,
            thread: Some(thread),
            preparation_thread: Some(preparation_thread),
        })
    }
    pub(crate) fn control(&self) -> Control {
        self.control.clone()
    }
    pub(crate) fn poll(&mut self) -> Option<Result<Delivery, String>> {
        let lock = crate::render_timeline::scope("window.delivery-lock");
        let mut s = self.control.0.state.lock().expect("host dispatch");
        drop(lock);
        if s.deliveries.front().is_none_or(|slot| {
            !slot.ready || (s.audio_lane && !s.cancelled && slot.audio.is_some())
        }) {
            return None;
        }
        let slot = s.deliveries.pop_front().expect("ready head");
        let (_, bytes) = s
            .delivery_charges
            .pop_front()
            .expect("one charge per delivery");
        s.delivery_bytes -= bytes;
        if slot.has_inputs {
            s.delivered_inputs = s
                .committed_inputs
                .pop_front()
                .expect("ordered input receipt");
        }
        let failed = s.delivery_failed;
        self.control.changed(&mut s);
        drop(s);
        let result = slot.value.expect("ready delivery");
        if let Ok(Delivery::Frame(frame)) = &result {
            crate::render_timeline::tick(frame.identity.tick);
            crate::render_timeline::point("window.delivered", frame.identity.tick);
        }
        Some(result.and_then(|delivery| {
            if failed
                && matches!(
                    &delivery,
                    Delivery::Frame(_) | Delivery::ProjectionRefresh(_)
                )
            {
                return Err("NATIVE_DELIVERY_REOPEN_REQUIRED".into());
            }
            Ok(delivery)
        }))
    }
    pub(crate) fn take_inputs(&mut self) -> Vec<Value> {
        std::mem::take(
            &mut self
                .control
                .0
                .state
                .lock()
                .expect("host dispatch")
                .delivered_inputs,
        )
    }
    pub(crate) fn next_kind(&self) -> Option<&'static str> {
        let s = self.control.0.state.lock().expect("host dispatch");
        s.deliveries
            .front()
            .filter(|slot| slot.ready && (!s.audio_lane || s.cancelled || slot.audio.is_none()))
            .and_then(|slot| slot.value.as_ref())
            .map(|r| match r {
                Ok(Delivery::ProjectionRefresh(_)) => "refresh",
                Ok(Delivery::Frame(_)) => "frame",
                Ok(Delivery::Persistence(_)) => "save",
                Ok(Delivery::Cancelled { .. }) => "cancel",
                Err(_) => "error",
            })
    }
    pub(crate) fn is_finished(&self) -> bool {
        self.thread.as_ref().is_none_or(|t| t.is_finished())
            && self
                .preparation_thread
                .as_ref()
                .is_none_or(|t| t.is_finished())
    }
    pub(crate) fn close(&mut self) -> Result<(), String> {
        self.control.cancel();
        let owner = self.thread.take().map_or(Ok(()), |t| {
            t.join().map_err(|_| "NATIVE_DISPATCH_PANIC".to_owned())
        });
        self.control.0.wake_all();
        let preparation = self.preparation_thread.take().map_or(Ok(()), |t| {
            t.join().map_err(|_| "NATIVE_PREPARATION_PANIC".to_owned())
        });
        // Both producers are retired even when either join reports a panic.
        // Controls may outlive this runner for diagnostics, so close alone must
        // not keep the final visual base alive through those handles.
        if let Some(visual) = self.control.visual() {
            visual.retire();
        }
        owner.and(preparation)
    }
}
impl Drop for SimulationDispatch {
    fn drop(&mut self) {
        let _ = self.close();
    }
}

fn fail(s: &mut State, error: String) {
    // Requested cancellation is terminal, but is not a new session fault in
    // read-state. Preserve any earlier fault and the original reliable receipt.
    let requested_cancel = s.cancelled && ai_game_presentation::frame::execution_cancelled(&error);
    let rejected = budget::rejection(&error);
    if rejected.is_some() {
        s.delivery_failed = true;
    }
    if let Some(Flight::Tick(inputs)) = s.take_flight() {
        let now = s.now();
        let committed = rejected
            .as_ref()
            .filter(|r| r["simulationCommitted"] == true)
            .and_then(|r| r["identity"]["tick"].as_u64())
            .filter(|t| *t == s.tick + 1);
        if let Some(tick) = committed {
            let _ = s.core.complete(now, true);
            s.tick = tick;
            let outcomes = rejected
                .as_ref()
                .and_then(|r| {
                    serde_json::from_value::<Vec<ai_game_runtime::input::InputRejection>>(
                        r["inputRejections"].clone(),
                    )
                    .ok()
                })
                .unwrap_or_default();
            s.audit.committed(&inputs, tick, &outcomes);
        } else {
            let _ = s.core.complete(now, false);
            let tick = s.tick;
            s.audit.cancelled(&inputs, tick);
        }
    }
    if let Some(tick) = rejected
        .as_ref()
        .filter(|r| r["operation"] == "persistence")
        .and_then(|r| r["identity"]["tick"].as_u64())
    {
        s.tick = tick;
    }
    let inputs = std::mem::take(&mut s.inputs);
    let tick = s.tick;
    s.audit.cancelled(&inputs, tick);
    s.failed |= !requested_cancel;
    s.core.fail();
    s.enqueue(Err(error), 0);
}
pub(crate) fn run(
    worker: crate::execution_host::LocalWorker<'_>,
    control: Control,
    options: ai_game_application::persistence::jobs::Options,
    simulation_wait: ai_game_platform_wait::Receiver<()>,
) {
    let _timeline = crate::render_timeline::Owner::new("simulation");
    let notify = || {
        control
            .0
            .state
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .sync_audio();
        control.0.wake_all();
        control.notify_window();
    };
    // There is no second dispatcher thread to notice a disconnected VM now.
    // Publish terminal failure before preserving the actual thread panic.
    let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        run_local(worker, control.clone(), &notify, options, simulation_wait)
    }));
    if let Err(panic) = result {
        control.0.cancellation.cancel();
        {
            let mut s = control
                .0
                .state
                .lock()
                .unwrap_or_else(|error| error.into_inner());
            fail(&mut s, "NATIVE_WORKER_EXIT".into());
            s.delivery_failed = true;
            s.cancelled = true;
            s.ended = true;
            control.changed(&mut s);
        }
        let _ = std::panic::catch_unwind(std::panic::AssertUnwindSafe(notify));
        std::panic::resume_unwind(panic);
    }
}
fn submit_storage_work(
    control: &Control,
    options: &ai_game_application::persistence::jobs::Options,
    io: &mut Option<ai_game_application::persistence::jobs::SaveService<crate::persistence::Context>>,
    io_failure: &mut Option<ai_game_application::persistence::jobs::Output>,
    completed: &mut Option<ai_game_application::persistence::jobs::Output>,
    job: ai_game_application::persistence::jobs::Work,
) {
    {
        let mut s = control.0.state.lock().expect("storage admission");
        s.io_started = s.now();
    }
    let opened = if io.is_none() {
        let ready = control.clone();
        ai_game_application::persistence::jobs::SaveService::<crate::persistence::Context>::start(
            Box::new(move || {
                let mut s = ready.0.state.lock().expect("host dispatch");
                ready.changed(&mut s);
            }),
            options.clone(),
        )
        .map(|worker| {
            *io = Some(worker);
        })
    } else {
        Ok(())
    };
    *io_failure = Some(job.failed("NATIVE_SAVE_IO_EXIT".into()));
    if let Err(error) = opened.and_then(|()| io.as_mut().unwrap().submit(job.bind::<crate::persistence::Context>())) {
        let mut completion = io_failure.take().unwrap();
        completion.fail(error);
        *completed = Some(completion);
        control.0.state.lock().expect("host dispatch").io_ready = true;
    }
}
fn run_local(
    mut worker: crate::execution_host::LocalWorker<'_>,
    control: Control,
    notify: &dyn Fn(),
    options: ai_game_application::persistence::jobs::Options,
    mut simulation_wait: ai_game_platform_wait::Receiver<()>,
) {
    *control.0.owner_thread.lock().expect("owner thread") = Some(std::thread::current().id());
    let mut io: Option<ai_game_application::persistence::jobs::SaveService<crate::persistence::Context>> = None;
    let mut completed: Option<ai_game_application::persistence::jobs::Output> = None;
    let mut io_failure: Option<ai_game_application::persistence::jobs::Output> = None;
    let mut awaiting_history: Option<ai_game_application::persistence::jobs::Work> = None;
    let mut finishing: Option<Value> = None;
    let mut save_outcomes = Vec::new();
    loop {
        {
            let mut s = control.0.state.lock().expect("host dispatch");
            if !s.delivery_failed
                && let Some(error) = s.audio_direct.as_ref().and_then(|a| a.failure())
            {
                s.delivery_failed = true;
                fail(&mut s, error);
                drop(s);
                notify();
                continue;
            }
        }
        let seen = control.0.state.lock().expect("host dispatch").wake_epoch;
        if awaiting_history.is_some() {
            let mut s = control.0.state.lock().expect("save preparation frontier");
            let result = if s.cancelled || s.delivery_failed {
                Some(Err("NATIVE_SAVE_CANCELLED".to_owned()))
            } else if let Some((serial, result)) = s.history_result.take() {
                Some(if s.history_pending == Some(serial) {
                    result
                } else {
                    Err("NATIVE_SAVE_VISUAL_ORIGIN_CONFLICT".into())
                })
            } else if s.now() - s.history_started >= budget::AGE_NS {
                Some(Err("NATIVE_SAVE_VISUAL_CAPTURE_TIMEOUT".into()))
            } else {
                None
            };
            if let Some(result) = result {
                s.history_capture_ns = (s.now() - s.history_started).max(0);
                s.history_pending = None;
                s.history_request = None;
                s.history_result = None;
                drop(s);
                let mut job = awaiting_history.take().unwrap();
                match result {
                    Ok(history) => {
                        control
                            .0
                            .state
                            .lock()
                            .expect("history capture tick")
                            .history_capture_tick = Some(history.capture_tick());
                        let ai_game_application::persistence::jobs::Work::Save(save) = &mut job else {
                            unreachable!("only non-replacing saves capture history");
                        };
                        save.saved.history = Some(history);
                        submit_storage_work(
                            &control,
                            &options,
                            &mut io,
                            &mut io_failure,
                            &mut completed,
                            job,
                        );
                    }
                    Err(error) => {
                        completed = Some(job.failed(error));
                        control.0.state.lock().expect("host dispatch").io_ready = true;
                    }
                }
            }
        }
        if completed.is_none() && finishing.is_none() {
            if let Some(storage) = &mut io {
                let polled = storage.poll();
                if !matches!(&polled, Ok(None)) {
                    let mut s = control.0.state.lock().expect("host dispatch");
                    if s.pending_save.is_some() {
                        completed = Some(match polled {
                            Ok(Some(completion)) => completion,
                            Err(error) => {
                                let mut completion =
                                    io_failure.take().expect("admitted storage failure context");
                                completion.fail(error);
                                completion
                            }
                            Ok(None) => unreachable!(),
                        });
                        io_failure = None;
                        if let Some(measured) = completed.as_ref().unwrap().measurements() {
                            s.replacement_last = measured;
                        }
                        let elapsed = (s.now() - s.io_started).max(0);
                        if s.pending_replacing {
                            s.replacement_io_count += 1;
                            s.replacement_io_total += elapsed;
                            s.replacement_io_max = s.replacement_io_max.max(elapsed);
                        } else {
                            s.io_count += 1;
                            s.io_total += elapsed;
                            s.io_max = s.io_max.max(elapsed);
                        }
                        s.io_ready = true;
                        if completed.as_ref().unwrap().origin() != s.pending_save.as_ref().unwrap()
                        {
                            s.delivery_failed = true;
                            fail(&mut s, "NATIVE_STORAGE_COMPLETION_ORIGIN_CONFLICT".into());
                        }
                    } else {
                        fail(&mut s, "NATIVE_SAVE_IO_UNOWNED".into());
                    }
                }
            }
        }
        let result = worker.poll_measured_tick();
        match result {
            Ok(Some(measured)) => {
                let frame = measured.frame();
                let mut s = control.0.state.lock().expect("host dispatch");
                let Some(Flight::Tick(inputs)) = s.take_flight() else {
                    fail(&mut s, "NATIVE_DISPATCH_RECEIPT_KIND".into());
                    drop(s);
                    notify();
                    continue;
                };
                let now = s.now();
                s.core.complete(now, true).expect("owned Tick");
                s.tick = frame.identity.tick;
                s.game_route = frame.reliable.game_pause.map(|c|ai_game_runtime::input::GameRoute {session:frame.identity.session.clone(),revision:c.route_revision});
                s.completed_steps = s
                    .completed_steps
                    .checked_add(1)
                    .expect("control progress overflow");
                s.audit.committed(
                    &inputs,
                    frame.identity.tick,
                    &frame.reliable.input_rejections,
                );
                let input_bytes = budget::input_bytes(&inputs).expect("admitted input batch");
                if s.stop_tick.is_some_and(|target| s.tick >= target) {
                    s.core.pause(now);
                    if let Some(refresh) = &mut s.refresh {
                        refresh.resume = false;
                    }
                }
                let requests: Vec<_> = frame
                    .reliable
                    .persistence_requests
                    .iter()
                    .map(|r| {
                        (
                            r.id.clone(),
                            r.operation
                                != ai_game_runtime::native_execution::PersistenceOperation::Save,
                        )
                    })
                    .collect();
                let session = frame.identity.session.clone();
                s.enqueue_measured_frame(measured, input_bytes);
                s.committed_inputs.push_back(inputs);
                for (id, replacing) in requests {
                    if !s.saves.iter().any(|r| r.id() == id)
                        && s.pending_save
                            .as_ref()
                            .is_none_or(|o| o.id != id || o.session != session)
                    {
                        s.saves.push_back(Save::Sdk {
                            session: session.clone(),
                            id,
                            replacing,
                        });
                    }
                }
                drop(s);
                notify();
                continue;
            }
            Err(error) => {
                let mut s = control.0.state.lock().expect("host dispatch");
                fail(&mut s, error);
                drop(s);
                notify();
                continue;
            }
            Ok(None) => {}
        }
        match worker.poll_persistence_progress() {
            Ok(Some(crate::execution_host::PersistenceProgress::Prepared(job))) => {
                options.before_admission(job.origin());
                let mut s = control.0.state.lock().expect("host dispatch");
                let replacing = job.replacing();
                if !matches!(s.flight,Some(Flight::Save{blocks_input,..}) if blocks_input==replacing)
                    || s.pending_save.is_some()
                {
                    fail(&mut s, "NATIVE_SAVE_CAPTURE_OWNER".into());
                    drop(s);
                    notify();
                    continue;
                }
                if s.cancelled {
                    save_outcomes.push(job.failed("NATIVE_SAVE_CANCELLED".into()).outcome());
                    s.take_flight();
                    drop(s);
                    continue;
                }
                if !replacing {
                    s.take_flight();
                }
                s.pending_save = Some(job.origin().clone());
                s.pending_replacing = replacing;
                s.io_started = s.now();
                s.io_ready = false;
                s.history_capture_ns = 0;
                s.history_capture_tick = match &job {
                    ai_game_application::persistence::jobs::Work::Save(save) => {
                        save.saved.history.as_ref().map(|h| h.capture_tick())
                    }
                    _ => None,
                };
                let needs_history = matches!(&job, ai_game_application::persistence::jobs::Work::Save(save) if save.saved.history.is_none());
                if needs_history {
                    if !s.visual_enabled {
                        completed = Some(job.failed("NATIVE_SAVE_VISUAL_OWNER_REQUIRED".into()));
                        s.io_ready = true;
                    } else {
                        s.history_serial = s
                            .history_serial
                            .checked_add(1)
                            .expect("history capture serial");
                        s.history_pending = Some(s.history_serial);
                        s.history_started = s.now();
                        s.history_request = Some(HistoryCapture {
                            serial: s.history_serial,
                            frontier: s.next_delivery,
                            origin: job.origin().clone(),
                        });
                        awaiting_history = Some(job);
                    }
                    drop(s);
                    notify();
                } else {
                    drop(s);
                    submit_storage_work(
                        &control,
                        &options,
                        &mut io,
                        &mut io_failure,
                        &mut completed,
                        job,
                    );
                }
                notify();
                continue;
            }
            Ok(Some(crate::execution_host::PersistenceProgress::Complete(mut receipt))) => {
                let mut s = control.0.state.lock().expect("host dispatch");
                let Some(Flight::Save { was_paused, .. }) = s.take_flight() else {
                    fail(&mut s, "NATIVE_DISPATCH_RECEIPT_KIND".into());
                    drop(s);
                    notify();
                    continue;
                };
                s.tick = receipt.tick;
                if finishing.take().is_some() {
                    s.pending_save = None;
                    s.pending_replacing = false;
                    s.io_ready = false;
                }
                if receipt.snapshot.is_some() {
                    let inputs = std::mem::take(&mut s.inputs);
                    let tick = s.tick;
                    s.audit.cancelled(&inputs, tick);
                    receipt.receipt["cancelledInputs"] = json!(inputs);
                    let mut cancelled = receipt.receipt["cancelled"]
                        .as_array()
                        .cloned()
                        .unwrap_or_default();
                    for request in s.saves.drain(..) {
                        if !cancelled.iter().any(|r| r["requestId"] == request.id()) {
                            cancelled.push(match request {
                                Save::Sdk{session,id,..}=>json!({"originSession":session,"requestId":id,"status":"failed","code":"NATIVE_SAVE_CANCELLED"}),
                                Save::Host{id,..}=>json!({"requestId":id,"status":"failed","code":"NATIVE_SAVE_CANCELLED"}),
                            });
                        }
                    }
                    receipt.receipt["cancelled"] = json!(cancelled);
                    let now = s.now();
                    s.restore_was_paused = s.refresh.as_ref().map_or(was_paused, |r| !r.resume);
                    s.game_route = receipt.game_pause.map(|c|ai_game_runtime::input::GameRoute {session:receipt.identity.session.clone(),revision:c.route_revision});
                    s.core.restored(now);
                    s.core.pause(now);
                    s.failed = false;
                    s.awaiting_restore = true;
                    crate::render_timeline::point(
                        "simulation.restore-delivery-ready",
                        receipt.tick,
                    );
                }
                s.enqueue(Ok(Delivery::Persistence(receipt)), 0);
                drop(s);
                notify();
                continue;
            }
            Err(error) => {
                let mut s = control.0.state.lock().expect("host dispatch");
                if let Some(mut outcome) = finishing.take() {
                    outcome["sdkDelivery"] = json!("rejected");
                    save_outcomes.push(outcome);
                    s.pending_save = None;
                    s.delivery_failed = true;
                }
                fail(&mut s, error);
                drop(s);
                notify();
                continue;
            }
            Ok(None) => {}
        }
        match worker.poll_projection_refresh() {
            Ok(Some(refresh)) => {
                let mut s = control.0.state.lock().expect("host dispatch");
                if !matches!(s.flight, Some(Flight::ProjectionRefresh))
                    || s.refresh
                        .as_ref()
                        .is_none_or(|r| r.request != refresh.request)
                {
                    fail(&mut s, "NATIVE_REFRESH_RESPONSE_IDENTITY".into());
                } else {
                    s.take_flight();
                    s.refresh.as_mut().unwrap().stage = if refresh.pending_scene.is_some() {
                        RefreshStage::Preparing
                    } else {
                        RefreshStage::Ready
                    };
                    s.enqueue(Ok(Delivery::ProjectionRefresh(refresh)), 0);
                }
                drop(s);
                notify();
                continue;
            }
            Err(error) => {
                let mut s = control.0.state.lock().expect("host dispatch");
                s.take_flight();
                fail(
                    &mut s,
                    if error == "SDK_EXECUTION_CANCELLED" || budget::rejection(&error).is_some() {
                        error
                    } else {
                        format!("NATIVE_PROJECTION_REFRESH_FAILED: {error}")
                    },
                );
                drop(s);
                notify();
                continue;
            }
            Ok(None) => {}
        }
        let mut s = control.0.state.lock().expect("host dispatch");
        if s.cancelled {
            drop(s);
            worker.request_cancel();
            if worker.in_flight() {
                let s = control.0.state.lock().expect("host dispatch");
                if s.wake_epoch == seen {
                    drop(
                        control
                            .0
                            .wake
                            .wait_timeout(s, Duration::from_secs(1))
                            .expect("host wake"),
                    );
                }
                continue;
            }
            {
                let mut s = control.0.state.lock().expect("host dispatch");
                if s.pending_save.is_some() {
                    if let Some(completion) = completed.take() {
                        let mut outcome = completion.outcome();
                        outcome["sdkDelivery"] = json!("cancelled");
                        save_outcomes.push(outcome);
                        s.pending_save = None;
                        s.pending_replacing = false;
                        s.take_flight();
                        drop(s);
                        drop(completion);
                    } else {
                        if s.wake_epoch == seen {
                            drop(
                                control
                                    .0
                                    .wake
                                    .wait_timeout(s, Duration::from_secs(1))
                                    .expect("host IO wake"),
                            );
                        }
                        continue;
                    }
                }
            }
            let io_closed = io.as_mut().map_or(Ok(()), |worker| worker.close());
            let closed = worker.close().and(io_closed);
            let mut s = control.0.state.lock().expect("host dispatch");
            let inputs = std::mem::take(&mut s.inputs);
            let tick = s.tick;
            s.audit.cancelled(&inputs, tick);
            let requests = s.saves.drain(..).map(|r| r.id().to_owned()).collect();
            s.refresh = None;
            s.ended = true;
            let failure = s.terminal_failure.take();
            s.enqueue(
                closed.map(|()| Delivery::Cancelled {
                    inputs,
                    requests,
                    save_outcomes,
                    failure,
                }),
                0,
            );
            drop(s);
            notify();
            return;
        }
        if (s.flight.is_none() || s.pending_replacing)
            && completed.is_some()
            && !s.delivery_failed
            && s.audio_direct.as_ref().is_none_or(|a| a.can_reserve())
            && s.deliveries.len() < NORMAL_LIMIT
            && s.delivery_bytes
                + s.reservation()
                + budget::TERMINAL_BYTES
                + 2 * budget::INPUT_BYTES
                <= budget::queue_limit_for(s.frame_limit)
        {
            let completion = completed.take().unwrap();
            finishing = Some(completion.outcome());
            let restore_tick = s.tick;
            if !s.pending_replacing {
                let was_paused = s.core.paused();
                s.begin_flight(Flight::Save {
                    was_paused,
                    blocks_input: false,
                });
            }
            drop(s);
            let replacing = matches!(&completion, ai_game_application::persistence::jobs::Output::Replacement(_));
            let _restore_profile = replacing.then(|| {
                ai_game_application::observation::restore::Scope::start(
                    finishing
                        .as_ref()
                        .and_then(|v| v["requestId"].as_str())
                        .unwrap_or("unknown"),
                    restore_tick,
                    "owner",
                )
            });
            let start = Instant::now();
            let result = worker.finish_save(completion);
            ai_game_application::observation::restore::mark("owner-receipt-and-output-admission");
            if replacing {
                control
                    .0
                    .state
                    .lock()
                    .expect("host dispatch")
                    .replacement_last["ownerFinishNs"] = json!(start.elapsed().as_nanos());
            }
            if let Err(error) = result {
                let mut s = control.0.state.lock().expect("host dispatch");
                let mut outcome = finishing.take().unwrap();
                outcome["sdkDelivery"] = json!("rejected");
                save_outcomes.push(outcome);
                s.pending_save = None;
                s.delivery_failed = true;
                fail(&mut s, error);
                drop(s);
                notify();
            }
            continue;
        }
        if s.expire_delivery() {
            drop(s);
            notify();
            continue;
        }
        if s.flight.is_none()
            && !s.delivery_failed
            && s.deliveries.len() < NORMAL_LIMIT
            && s.delivery_bytes
                + (1 + usize::from(s.pending_save.is_some())) * s.reservation()
                + budget::TERMINAL_BYTES
                + 2 * budget::INPUT_BYTES
                <= budget::queue_limit_for(s.frame_limit)
            && s.refresh
                .as_ref()
                .is_some_and(|r| r.stage == RefreshStage::Requested)
        {
            let refresh = s.refresh.as_mut().unwrap();
            let request = refresh.request;
            refresh.stage = RefreshStage::InFlight;
            s.begin_flight(Flight::ProjectionRefresh);
            drop(s);
            if let Err(error) = worker.submit_projection_refresh(request) {
                let mut s = control.0.state.lock().expect("host dispatch");
                s.take_flight();
                fail(&mut s, error);
                drop(s);
                notify();
            }
            continue;
        }
        if s.flight.is_none()
            && s.pending_save.is_none()
            && s.can_deliver()
            && !s.awaiting_restore
            && s.refresh.is_none()
        {
            if let Some(save) = s.saves.pop_front() {
                // Retain user intent before slow I/O/new-world construction can accrue old-world debt.
                let was_paused = s.core.paused();
                let blocks_input = match &save {
                    Save::Host { load, .. } => *load,
                    Save::Sdk { replacing, .. } => *replacing,
                };
                s.begin_flight(Flight::Save {
                    was_paused,
                    blocks_input,
                });
                drop(s);
                let start = Instant::now();
                let result = match save {
                    Save::Host { id, slot, load } => {
                        worker.prepare_persistence(&id, Some(&slot), None, load)
                    }
                    Save::Sdk { session, id, .. } => {
                        worker.prepare_persistence(&id, None, Some(&session), false)
                    }
                };
                if blocks_input {
                    control
                        .0
                        .state
                        .lock()
                        .expect("host dispatch")
                        .replacement_capture_ns = start.elapsed().as_nanos();
                }
                if let Err(error) = result {
                    let mut s = control.0.state.lock().expect("host dispatch");
                    fail(&mut s, error);
                    drop(s);
                    notify();
                }
                continue;
            }
        }
        let now = s.now();
        let was_overloaded = s.core.overloaded();
        // Replacement owns the ordering boundary until its actual completion.
        // Do not run the old world's Tick-debt transition while waiting for I/O.
        // A failed replacement still leaves its debt/failure policy unchanged.
        let decision = if s.pending_replacing {
            Decision::InFlight
        } else {
            s.core.decision(now)
        };
        if decision == Decision::Tick
            && s.flight.is_none()
            && s.can_deliver()
            && !s.awaiting_restore
            && s.refresh.is_none()
        {
            crate::render_timeline::tick(s.tick + 1);
            if let Some((planned, eligible)) = s.core.next_start_deadlines() {
                crate::render_timeline::at(
                    "simulation.planned",
                    s.tick + 1,
                    s.origin + Duration::from_nanos(planned.max(0) as u64),
                );
                crate::render_timeline::at(
                    "simulation.eligible",
                    s.tick + 1,
                    s.origin + Duration::from_nanos(eligible.max(0) as u64),
                );
            } else {
                crate::render_timeline::point("simulation.manual-step", s.tick + 1);
            }
            crate::render_timeline::point("simulation.admitted", s.tick + 1);
            s.core.admit(now).expect("owned host admission");
            let inputs = std::mem::take(&mut s.inputs);
            let tick = s.tick;
            s.audit.submitted(&inputs, tick);
            s.begin_flight(Flight::Tick(inputs.clone()));
            let prepare_display = s.visual_enabled;
            drop(s);
            let execution = crate::render_timeline::scope("simulation.execute");
            if let Err(error) = worker.submit(inputs, prepare_display) {
                let mut s = control.0.state.lock().expect("host dispatch");
                fail(&mut s, error);
                drop(s);
                notify();
            }
            crate::render_timeline::point("simulation.local-return", tick + 1);
            drop(execution);
            continue;
        }
        if !was_overloaded && s.core.overloaded() {
            drop(s);
            notify();
            continue;
        }
        let mut timeout = match decision {
            Decision::WaitUntil(due) => Duration::from_nanos((due - now).max(1) as u64),
            Decision::Tick if !s.core.paused() => {
                Duration::from_nanos((MAX_DEBT_NS - s.core.debt(now) + 1).max(1) as u64)
            }
            _ => Duration::from_secs(60),
        };
        if s.history_pending.is_some() {
            timeout = timeout.min(Duration::from_nanos(
                (budget::AGE_NS - (now - s.history_started)).max(1) as u64,
            ));
        }
        if !s.delivery_stalled {
            if let Some((at, _)) = s.delivery_charges.front() {
                timeout = timeout.min(Duration::from_nanos(
                    (budget::AGE_NS - (now - at)).max(1) as u64
                ));
            }
        }
        if s.wake_epoch == seen {
            let next_tick = s.tick + 1;
            let deadline = s.origin + Duration::from_nanos(now.max(0) as u64) + timeout;
            if let Decision::WaitUntil(due) = decision {
                crate::render_timeline::at(
                    "simulation.due",
                    next_tick,
                    s.origin + Duration::from_nanos(due.max(0) as u64),
                );
            }
            crate::render_timeline::point("simulation.wait-enter", next_tick);
            // State publication precedes the retained token. Unlocking before
            // receive cannot lose a notification; all policy is checked again.
            drop(s);
            match simulation_wait.recv_deadline(deadline) {
                Ok(()) => crate::render_timeline::point("simulation.notified", next_tick),
                Err(ai_game_platform_wait::ReceiveError::Timeout) => {
                    crate::render_timeline::point("simulation.timeout", next_tick)
                }
                Err(error) => control.schedule_wait_failed(error),
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn schedule_wait_failure_on_full_queue_keeps_reserved_terminal_capacity() {
        let (mut host, audit, _) = start();
        let control = host.control();
        control.resume().unwrap();
        wait(|| control.report()["overloaded"] == true);
        assert_eq!(control.report()["queuedDeliveries"], NORMAL_LIMIT);
        for _ in 0..INPUT_LIMIT {
            control.input("input:move", 1., "test").unwrap();
        }
        control.schedule_wait_failed(ai_game_platform_wait::ReceiveError::Platform(
            std::io::Error::other("full queue wait failure"),
        ));
        wait(|| host.is_finished());
        host.close().unwrap();
        assert_eq!(control.report()["queuedDeliveries"], DELIVERY_LIMIT);
        assert_eq!(audit.report()["cancelled"], INPUT_LIMIT);
        for expected in 1..=NORMAL_LIMIT {
            let Delivery::Frame(frame) = ready(&mut host).unwrap() else {
                panic!("ordered frame")
            };
            assert_eq!(frame.identity.tick, expected as u64);
        }
        let terminal = ready(&mut host).unwrap();
        assert!(
            matches!(&terminal,Delivery::Cancelled{failure:Some(error),inputs,..}
            if error.starts_with("NATIVE_SCHEDULE_WAIT_FAILED:") && inputs.len()==INPUT_LIMIT)
        );
        assert!(budget::delivery_bytes(&Ok(terminal), 0).unwrap() <= budget::TERMINAL_BYTES);
        assert!(host.poll().is_none());
    }
    #[test]
    fn schedule_wait_failure_cancels_inputs_and_retires_without_reopening() {
        for error in [
            ai_game_platform_wait::ReceiveError::Disconnected,
            ai_game_platform_wait::ReceiveError::Platform(std::io::Error::other(
                "injected wait failure",
            )),
        ] {
            let (mut host, audit, _) = start();
            let control = host.control();
            control.input("input:move", 1., "test").unwrap();
            control.schedule_wait_failed(error);
            wait(|| host.is_finished());
            host.close().unwrap();
            assert!(control.resume().is_err());
            assert_eq!(control.report()["failed"], true);
            assert_eq!(control.report()["ended"], true);
            assert_eq!(audit.report()["accepted"], 1);
            assert_eq!(audit.report()["cancelled"], 1);
            assert_eq!(audit.report()["applied"], 0);
            assert!(
                matches!(ready(&mut host).unwrap(),Delivery::Cancelled{failure:Some(error),inputs,..}
                if error.starts_with("NATIVE_SCHEDULE_WAIT_FAILED:") && inputs.len()==1)
            );
            assert!(host.poll().is_none());
        }
    }
    #[test]
    fn schedule_wait_failure_adapter_keeps_terminal_details_and_propagates_error() {
        let (program, scene) = crate::application_execution_tests::tests::fixture();
        let mut worker = SimulationRunner::open(program, scene).unwrap();
        worker.take_initial();
        worker.take_initial_audio();
        worker.take_initial_ui();
        worker.take_initial_controller();
        let control = worker
            .activate_dispatch(0, NativeInputAudit::default())
            .unwrap();
        control.input("input:move", 1., "test").unwrap();
        control.schedule_wait_failed(ai_game_platform_wait::ReceiveError::Disconnected);
        wait(|| worker.is_finished());
        let error = worker
            .poll()
            .err()
            .expect("terminal error reaches ordinary host");
        assert!(error.starts_with("NATIVE_SCHEDULE_WAIT_FAILED:"));
        let terminal = worker.dispatch_terminal().unwrap();
        assert_eq!(terminal["failure"], error);
        assert_eq!(terminal["inputs"].as_array().unwrap().len(), 1);
        assert_eq!(terminal["status"], "cancelled");
        worker.close().unwrap();
    }
    #[test]
    fn scheduled_ui_stale_batch_has_cancelled_receipts_and_keeps_session_running() {
        use ai_game_runtime::input::{DeviceAction, UiTarget};
        let (mut host, audit, _) = start();
        let c = host.control();
        let target = UiTarget {
            session: "session:obsolete".into(),
            document: "ui:obsolete".into(),
            node: "button:obsolete".into(),
            view: 1,
        };
        c.input_batch(
            &[1., 0.].map(|value| DeviceAction {
                action: "input:move".into(),
                value,
                ui: Some(target.clone()),
            }),
            "ui",
        )
        .unwrap();
        c.input("input:move", 0.5, "key").unwrap();
        c.step().unwrap();
        let frame = match ready(&mut host).unwrap() {
            Delivery::Frame(frame) => frame,
            _ => panic!("committed frame"),
        };
        assert_eq!(frame.identity.tick, 1);
        assert_eq!(frame.reliable.input_rejections.len(), 2);
        for (index, rejection) in frame.reliable.input_rejections.iter().enumerate() {
            assert_eq!(rejection.index, index);
            assert_eq!(rejection.code, "NATIVE_INPUT_SESSION_STALE");
        }
        assert_eq!(host.take_inputs().len(), 3);
        assert_eq!(audit.report()["accepted"], 3);
        assert_eq!(audit.report()["cancelled"], 2);
        assert_eq!(audit.report()["applied"], 1);
        assert_eq!(c.report()["failed"], false);
        c.step().unwrap();
        assert!(
            matches!(ready(&mut host).unwrap(), Delivery::Frame(f) if f.identity.tick == 2 && f.reliable.input_rejections.is_empty())
        );
        host.take_inputs();
        host.close().unwrap();
        assert!(host.is_finished());
    }
    #[test]
    fn player_delivery_initial_handoff_rejects_invalid_before_move() {
        let (mut host, _, _) = start();
        let c = host.control();
        for malformed in [
            json!({"tick":1,"action":"input:move","value":1.,"auditSequence":1}),
            json!({"tick":0,"action":"input:move","value":"invalid","auditSequence":1}),
            json!({"tick":0,"action":"input:move","value":1.,"auditSequence":0}),
        ] {
            let mut inputs = vec![malformed];
            let before = inputs.clone();
            assert_eq!(
                c.adopt_initial_inputs(&mut inputs).unwrap_err(),
                "NATIVE_INITIAL_INPUT_INVALID"
            );
            assert_eq!(inputs, before);
            assert_eq!(c.report()["pendingInputs"], 0);
        }
        let mut over =
            vec![json!({"tick":0,"action":"input:move","value":1.,"auditSequence":1}); 257];
        assert_eq!(
            c.adopt_initial_inputs(&mut over).unwrap_err(),
            "NATIVE_INPUT_QUEUE_LIMIT"
        );
        assert_eq!(over.len(), 257);
        c.adopt_initial_inputs(&mut vec![]).unwrap();
        assert_eq!(
            c.adopt_initial_inputs(&mut vec![]).unwrap_err(),
            "NATIVE_INITIAL_INPUT_STATE"
        );
        host.close().unwrap();
    }
    use std::thread;
    #[test]
    fn pending_preparation_keeps_credit_and_fifo_without_blocking_window_or_ticks() {
        use std::sync::atomic::{AtomicBool, Ordering};
        struct Release(Arc<AtomicBool>);
        impl Drop for Release {
            fn drop(&mut self) {
                self.0.store(true, Ordering::SeqCst);
            }
        }
        let (mut host, _, _) = start();
        let c = host.control();
        c.enable_audio_lane().unwrap();
        let released = Arc::new(AtomicBool::new(false));
        let release = Release(released.clone());
        let entered = Arc::new(AtomicBool::new(false));
        let hit = entered.clone();
        let owner = Arc::new(Mutex::new(None));
        let seen = owner.clone();
        *c.0.preparation_probe.lock().unwrap() = Some(Box::new(move || {
            *seen.lock().unwrap() = Some(thread::current().id());
            if !hit.swap(true, Ordering::SeqCst) {
                let end = Instant::now() + Duration::from_secs(3);
                while !released.load(Ordering::SeqCst) {
                    assert!(Instant::now() < end);
                    thread::sleep(Duration::from_millis(1));
                }
            }
        }));
        c.stop_at(Some(3));
        c.input("input:move", 1., "test").unwrap();
        c.resume().unwrap();
        wait(|| entered.load(Ordering::SeqCst));
        wait(|| c.report()["tick"] == 3);
        assert!(c.paused());
        assert!(host.poll().is_none());
        let before = c.report();
        assert_eq!(before["queuedDeliveries"], 3);
        assert!(before["preparation"]["pending"].as_u64().unwrap() > 0);
        assert!(before["deliveryBudget"]["queuedBytes"].as_u64().unwrap() > 0);
        assert!(
            before["deliveryBudget"]["reservedBytes"].as_u64().unwrap()
                <= budget::QUEUE_BYTES as u64
        );
        for tick in 1..=3 {
            let audio = c
                .poll_audio()
                .unwrap()
                .expect("audio before visual readiness");
            assert_eq!(audio.identity.tick, tick);
            assert_eq!(audio.identity.sequence, tick);
            if let Some(packet) = audio.packet {
                assert_eq!(packet["tick"], tick);
            }
        }
        assert!(c.poll_audio().unwrap().is_none());
        assert!(host.poll().is_none());
        assert_eq!(c.report()["audioLane"]["delivered"], 3);
        assert_eq!(
            c.report()["deliveryBudget"]["queuedBytes"],
            before["deliveryBudget"]["queuedBytes"]
        );
        c.input("input:move", 0., "test-release").unwrap();
        assert_eq!(c.report()["pendingInputs"], 1);
        assert_ne!(*owner.lock().unwrap(), *c.0.owner_thread.lock().unwrap());
        assert_ne!(*owner.lock().unwrap(), Some(thread::current().id()));
        drop(release);
        for tick in 1..=3 {
            assert!(
                matches!(ready(&mut host).unwrap(),Delivery::Frame(f) if f.identity.tick==tick && f.preparation.is_none() && f.shared_snapshot.is_none() && f.audio.is_none())
            );
            let inputs = host.take_inputs();
            assert_eq!(inputs.len(), usize::from(tick == 1));
        }
        assert_eq!(c.report()["deliveryBudget"]["queuedBytes"], 0);
        host.close().unwrap();
        assert!(host.is_finished());
        assert!(
            matches!(ready(&mut host).unwrap(),Delivery::Cancelled{inputs,..} if inputs.len()==1)
        );
    }
    #[test]
    fn ready_visual_cannot_drop_unconsumed_audio_and_controls_are_barriers() {
        let (mut host, _, _) = start();
        let c = host.control();
        c.enable_audio_lane().unwrap();
        c.step().unwrap();
        wait(|| c.report()["tick"] == 1 && c.report()["preparation"]["pending"] == 0);
        assert!(host.next_kind().is_none());
        assert!(host.poll().is_none());
        let audio = c.poll_audio().unwrap().unwrap();
        assert_eq!(audio.identity.tick, 1);
        let frame = match ready(&mut host).unwrap() {
            Delivery::Frame(f) => f,
            _ => panic!("frame"),
        };
        host.take_inputs();
        assert!(frame.audio.is_none());
        assert!(c.poll_audio().unwrap().is_none());
        // The same queue rule covers every reliable control, including restore.
        {
            let mut s = c.0.state.lock().unwrap();
            assert!(s.enqueue(
                Ok(Delivery::Cancelled {
                    inputs: vec![],
                    requests: vec![],
                    save_outcomes: vec![],
                    failure: None
                }),
                0
            ));
            assert!(s.enqueue(Ok(Delivery::Frame(frame)), 0));
            s.committed_inputs.push_back(vec![]);
        }
        assert!(c.poll_audio().unwrap().is_none());
        assert!(matches!(host.poll(), Some(Ok(Delivery::Cancelled { .. }))));
        assert_eq!(c.poll_audio().unwrap().unwrap().identity.tick, 1);
        assert!(matches!(host.poll(), Some(Ok(Delivery::Frame(_)))));
        host.take_inputs();
        host.close().unwrap();
        assert!(host.is_finished());
    }
    #[test]
    fn display_preparation_ordinary_schedule_runs_ahead_and_retires_without_window_relay() {
        use std::sync::atomic::{AtomicBool, Ordering};
        struct Release(Arc<AtomicBool>);
        impl Drop for Release {
            fn drop(&mut self) {
                self.0.store(true, Ordering::SeqCst);
            }
        }
        let (program, scene) = crate::application_execution_tests::tests::fixture();
        let mut worker = SimulationRunner::open(program, scene).unwrap();
        let visual = crate::visual_delivery::Channel::new(
            worker.take_initial().unwrap().into(),
            worker.take_initial_controller().map(Arc::new),
            Arc::default(),
            Arc::new(|| {}),
        )
        .unwrap();
        worker.take_initial_audio();
        worker.take_initial_ui();
        let mut host = SimulationDispatch::start(worker, 0, NativeInputAudit::default()).unwrap();
        let c = host.control();
        c.enable_visual(visual.clone()).unwrap();
        let released = Arc::new(AtomicBool::new(false));
        let guard = Release(released.clone());
        let entered = Arc::new(AtomicBool::new(false));
        let hit = entered.clone();
        *c.0.preparation_probe.lock().unwrap() = Some(Box::new(move || {
            if !hit.swap(true, Ordering::SeqCst) {
                let end = Instant::now() + Duration::from_secs(3);
                while !released.load(Ordering::SeqCst) {
                    assert!(Instant::now() < end);
                    thread::sleep(Duration::from_millis(1));
                }
            }
        }));
        c.input("input:move", 1., "test").unwrap();
        c.stop_at(Some(3));
        c.resume().unwrap();
        wait(|| entered.load(Ordering::SeqCst));
        wait(|| c.report()["tick"] == 3);
        assert!(host.poll().is_none());
        assert_eq!(visual.report()["published"], 0);
        assert!(
            c.report()["deliveryBudget"]["reservedBytes"]
                .as_u64()
                .unwrap()
                <= budget::QUEUE_BYTES as u64
        );
        c.input("input:move", 0., "test-release").unwrap();
        assert_eq!(c.report()["pendingInputs"], 1);
        drop(guard);
        wait(|| visual.report()["published"] == 3);
        let latest = visual.take().unwrap();
        assert_eq!(latest.identity.tick, 3);
        // Numeric input remains held until the queued release is simulated.
        assert_eq!(
            latest.snapshot.observe()["payload"]["drawables"][0]["transform2d"]["position"][0],
            3.
        );
        for tick in 1..=3 {
            match ready(&mut host).unwrap() {
                Delivery::Frame(f) => {
                    assert_eq!(f.identity.tick, tick);
                    assert!(f.shared_snapshot.is_none());
                    assert!(f.visual.is_some());
                }
                _ => panic!("frame"),
            };
            host.take_inputs();
        }
        let prepared = c.report()["preparation"].clone();
        assert_eq!(prepared["displayBatches"], 3);
        assert_eq!(prepared["displaySeeds"], 1);
        assert_eq!(prepared["displayCapturedObjects"], 3);
        assert_eq!(c.report()["deliveryBudget"]["queuedBytes"], 0);
        host.close().unwrap();
        assert_eq!(visual.report()["closed"], true);
        assert!(
            matches!(ready(&mut host).unwrap(),Delivery::Cancelled{inputs,..} if inputs.len()==1)
        );
    }
    #[test]
    fn preparation_panic_fails_session_and_retires_both_owners() {
        let (mut host, _, _) = start();
        let c = host.control();
        *c.0.preparation_probe.lock().unwrap() =
            Some(Box::new(|| panic!("injected preparation panic")));
        c.input("input:move", 1., "test").unwrap();
        c.step().unwrap();
        wait(|| host.is_finished());
        assert_eq!(c.report()["failed"], true);
        assert_eq!(c.report()["cancelled"], true);
        assert!(matches!(ready(&mut host),Err(ref e) if e=="NATIVE_PREPARATION_PANIC"));
        assert!(c.resume().is_err());
        assert!(c.step().is_err());
        host.close().unwrap();
        assert!(host.is_finished());
        assert!(matches!(
            ready(&mut host).unwrap(),
            Delivery::Cancelled { .. }
        ));
        assert_eq!(c.report()["deliveryBudget"]["queuedBytes"], 0);
    }
    #[test]
    fn owner_panic_wakes_consumer_fails_session_and_joins_the_real_thread() {
        use std::sync::atomic::{AtomicUsize, Ordering};
        let (program, scene) = crate::application_execution_tests::tests::fixture();
        let wakes = Arc::new(AtomicUsize::new(0));
        let notified = wakes.clone();
        let worker = SimulationRunner::open_with_probe(
            program,
            scene,
            Some(Box::new(move || {
                notified.fetch_add(1, Ordering::SeqCst);
            })),
            Some(Box::new(|_, _| panic!("injected owner execution panic"))),
        )
        .unwrap();
        let mut audit = NativeInputAudit::default();
        audit.enable_capture();
        let mut host = SimulationDispatch::start(worker, 0, audit.clone()).unwrap();
        let c = host.control();
        c.input("input:move", 1., "test").unwrap();
        c.step().unwrap();
        wait(|| host.is_finished());
        assert!(wakes.load(Ordering::SeqCst) > 0);
        assert_eq!(c.report()["failed"], true);
        assert_eq!(c.report()["ended"], true);
        assert_eq!(audit.report()["cancelled"], 1);
        assert_eq!(audit.report()["applied"], 0);
        assert!(matches!(host.poll(),Some(Err(ref e)) if e=="NATIVE_WORKER_EXIT"));
        assert!(c.resume().is_err());
        assert!(c.step().is_err());
        assert_eq!(host.close().unwrap_err(), "NATIVE_DISPATCH_PANIC");
        assert!(host.is_finished());
        assert!(host.poll().is_none());
    }
    #[test]
    fn schedule_execution_and_completion_share_the_original_world_thread() {
        let (program, scene) = crate::application_execution_tests::tests::fixture();
        let executions = Arc::new(Mutex::new(Vec::new()));
        let completions = Arc::new(Mutex::new(Vec::new()));
        let seen = executions.clone();
        let notified = completions.clone();
        let mut worker = SimulationRunner::open_with_probe(
            program,
            scene,
            Some(Box::new(move || {
                notified.lock().unwrap().push(thread::current().id())
            })),
            Some(Box::new(move |_, _| {
                seen.lock().unwrap().push(thread::current().id())
            })),
        )
        .unwrap();
        // An explicit Tick before activating the ordinary schedule establishes
        // the original world thread; activation must not recreate/move it.
        worker.submit(&[]).unwrap();
        wait(|| worker.poll().unwrap().is_some());
        let original = executions.lock().unwrap()[0];
        worker.take_initial();
        let mut host = SimulationDispatch::start(worker, 1, NativeInputAudit::default()).unwrap();
        let c = host.control();
        for tick in 2..=5 {
            c.input("input:move", tick as f64, "test").unwrap();
            c.step().unwrap();
            wait(|| c.report()["tick"] == tick);
            assert!(
                matches!(ready(&mut host).unwrap(),Delivery::Frame(f) if f.identity.tick==tick)
            );
            host.take_inputs();
        }
        host.close().unwrap();
        assert_eq!(*c.0.owner_thread.lock().unwrap(), Some(original));
        assert_ne!(original, thread::current().id());
        assert_eq!(executions.lock().unwrap().len(), 5);
        assert!(executions.lock().unwrap().iter().all(|id| *id == original));
        assert!(completions.lock().unwrap().len() >= 5);
        assert_eq!(c.0.state.lock().unwrap().completion_thread, Some(original));
        assert!(completions.lock().unwrap().iter().any(|id| *id == original));
        assert!(completions.lock().unwrap().iter().any(|id| *id != original));
        assert!(
            completions
                .lock()
                .unwrap()
                .iter()
                .all(|id| *id != thread::current().id())
        );
        assert!(c.report()["ended"].as_bool().unwrap());
    }
    #[test]
    fn consumer_preparation_failure_cancels_host_and_requires_reopen() {
        let (mut host, _, _) = start();
        let c = host.control();
        c.step().unwrap();
        wait(|| c.report()["tick"] == 1);
        let mut frame = match ready(&mut host).unwrap() {
            Delivery::Frame(f) => f,
            _ => panic!("frame"),
        };
        host.take_inputs();
        // Admitted ownership, but a missing header fails only at materialization.
        frame.snapshot = None;
        frame.shared_snapshot = Some(crate::projection_packet::Packet {
            prepared: None,
            display: None,
            parts: vec![],
            order: None,
            selected: false,
            attachments: None,
            observer: None,
        });
        {
            let mut s = c.0.state.lock().unwrap();
            assert!(s.enqueue(Ok(Delivery::Frame(frame)), 0));
            s.committed_inputs.push_back(vec![]);
            c.changed(&mut s);
        }
        wait(|| host.next_kind().is_some());
        assert!(matches!(host.poll(),Some(Err(ref e)) if e=="NATIVE_COMMIT_PROJECTION_IDENTITY"));
        assert_eq!(c.report()["failed"], true);
        assert_eq!(c.report()["cancelled"], true);
        assert!(c.resume().is_err());
        assert!(c.step().is_err());
        host.close().unwrap();
        assert_eq!(c.report()["ended"], true);
    }
    #[test]
    fn player_delivery_production_byte_pressure_stops_host_and_preserves_fifo_on_close() {
        let (mut host, _, _) = start();
        let c = host.control();
        c.step().unwrap();
        wait(|| c.report()["tick"] == 1);
        let frame = match ready(&mut host).unwrap() {
            Delivery::Frame(f) => f,
            _ => panic!("expected frame"),
        };
        host.take_inputs();
        let mut count = 0;
        {
            let mut s = c.0.state.lock().unwrap();
            // Full production-sized detached payloads test the real host queue
            // owner; no smaller capacity or game workload is substituted.
            while s.can_deliver() {
                let f = CommittedFrame {
                    reliable: ai_game_presentation::frame::ReliableOutput {
                        game_pause: None,
                        input_rejections: vec![],
                        ui: Default::default(),
                        persistence_requests: vec![],
                        persistence_inputs: vec![],
                    },
                    visual: None,
                    preparation: None,
                    shared_snapshot: None,
                    render_versions: None,
                    identity: frame.identity.clone(),
                    render_base: None,
                    controller: None,
                    audio: None,
                    snapshot: Some(json!({"probe":count,"payload":"x".repeat(7*1024*1024)})),
                };
                assert!(s.enqueue(Ok(Delivery::Frame(f)), 0));
                s.committed_inputs.push_back(vec![]);
                count += 1;
            }
            assert!(count > 1 && count < NORMAL_LIMIT as u64);
            assert!(s.delivery_reserved() <= budget::QUEUE_BYTES);
        }
        c.resume().unwrap();
        wait(|| c.overloaded());
        assert_eq!(c.report()["tick"], 1);
        assert_eq!(c.report()["queuedDeliveries"], count);
        assert_eq!(
            c.report()["deliveryBudget"]["overload"],
            "NATIVE_DELIVERY_BYTES_BACKPRESSURE"
        );
        host.close().unwrap();
        for expected in 0..count {
            match ready(&mut host).unwrap() {
                Delivery::Frame(f) => assert_eq!(f.snapshot.unwrap()["probe"], expected),
                _ => panic!("lost reliable result"),
            }
        }
        assert!(matches!(
            ready(&mut host).unwrap(),
            Delivery::Cancelled { .. }
        ));
        assert!(host.poll().is_none());
        assert_eq!(c.report()["deliveryBudget"]["queuedBytes"], 0);
    }
    #[test]
    fn committed_world_projection_failure_keeps_applied_input_and_terminates_output() {
        let (mut program, scene) = crate::application_execution_tests::tests::fixture();
        program["program"]["systems"][0]["writable"]
            .as_array_mut()
            .unwrap()
            .push(json!({"object":"fixture:camera","component":"instance:camera"}));
        program["program"]["modules"][0]["code"] = json!(
            "exports.movement={onFixedUpdate(ctx){ctx.writeField('fixture:camera','instance:camera','/zoom',0);}};"
        );
        // Registry-valid world data fails only when converted to camera output.
        let mut direct = crate::ExecutionOwner::open(&program, &scene).unwrap();
        assert!(
            direct
                .step(&[json!({"action":"input:move","value":1})])
                .unwrap_err()
                .contains("camera zoom")
        );
        assert_eq!(
            direct.tick(),
            1,
            "authority committed before projection failed"
        );
        let system_calls = direct.runtime().work().system_calls;
        assert_eq!(
            direct.step(&[]).unwrap_err(),
            "SDK_SESSION_FAILED: selected presentation requires rebuild"
        );
        assert_eq!(
            direct
                .step_prepared(&[], &mut Default::default(), true)
                .unwrap_err(),
            "SDK_SESSION_FAILED: selected presentation requires rebuild"
        );
        assert_eq!(
            direct.tick(),
            1,
            "a failed projection cannot advance authority again"
        );
        assert_eq!(direct.runtime().work().system_calls, system_calls);
        assert_eq!(
            direct.visual.snapshot(direct.source())["code"],
            "NATIVE_PLAYER_RENDER_FAILED"
        );
        let (failed_snapshot, packet) = {
            let ports = direct.output_ports();
            ports.visual.shared_display_snapshot(ports.source, false)
        };
        assert_eq!(failed_snapshot["code"], "NATIVE_PLAYER_RENDER_FAILED");
        assert!(
            packet.is_none(),
            "no partial visual packet may escape the failed Tick"
        );
        let mut worker = SimulationRunner::open(program, scene).unwrap();
        worker.take_initial();
        worker.take_initial_audio();
        worker.take_initial_ui();
        worker.take_initial_controller();
        let mut audit = NativeInputAudit::default();
        audit.enable_capture();
        let mut host = SimulationDispatch::start(worker, 0, audit.clone()).unwrap();
        let c = host.control();
        c.input("input:move", 1., "test").unwrap();
        c.resume().unwrap();
        wait(|| c.report()["failed"] == true);
        assert_eq!(c.report()["tick"], 1);
        assert_eq!(audit.report()["applied"], 1);
        assert_eq!(audit.report()["cancelled"], 0);
        let error = match ready(&mut host) {
            Err(e) => e,
            Ok(_) => panic!("failed projection transported"),
        };
        let rejected = budget::rejection(&error).unwrap();
        assert_eq!(rejected["simulationCommitted"], true);
        assert_eq!(rejected["identity"]["tick"], 1);
        assert!(rejected["code"].as_str().unwrap().contains("camera zoom"));
        assert_eq!(c.resume().unwrap_err(), "NATIVE_DELIVERY_REOPEN_REQUIRED");
        host.close().unwrap();
        assert!(matches!(
            ready(&mut host).unwrap(),
            Delivery::Cancelled { .. }
        ));
    }
    #[test]
    fn player_delivery_rejected_output_keeps_real_tick_input_applied_and_requires_reopen() {
        let (program, scene) = crate::application_execution_tests::tests::fixture();
        let mut worker = SimulationRunner::open(program, scene).unwrap();
        worker.take_initial();
        worker.take_initial_audio();
        worker.take_initial_ui();
        worker.take_initial_controller();
        // Same real simulation fixture, stricter output budget to force the
        // production rejection branch after an actually committed Tick.
        worker.limit_output_for_test(1);
        let mut audit = NativeInputAudit::default();
        audit.enable_capture();
        let mut host = SimulationDispatch::start(worker, 0, audit.clone()).unwrap();
        let c = host.control();
        c.input("input:move", 1., "test").unwrap();
        c.resume().unwrap();
        wait(|| c.report()["failed"] == true);
        assert_eq!(c.report()["tick"], 1);
        assert_eq!(audit.report()["applied"], 1);
        assert_eq!(audit.report()["cancelled"], 0);
        let error = match ready(&mut host) {
            Err(e) => e,
            Ok(_) => panic!("oversized output transported"),
        };
        let rejected = budget::rejection(&error).unwrap();
        assert_eq!(rejected["simulationCommitted"], true);
        assert_eq!(rejected["identity"]["tick"], 1);
        assert_eq!(rejected["output"], "rejected-before-transport");
        assert_eq!(c.resume().unwrap_err(), "NATIVE_DELIVERY_REOPEN_REQUIRED");
        assert_eq!(c.step().unwrap_err(), "NATIVE_DELIVERY_REOPEN_REQUIRED");
        assert_eq!(
            c.save("budget:load", "campaign", true).unwrap_err(),
            "NATIVE_DELIVERY_REOPEN_REQUIRED"
        );
        host.close().unwrap();
        assert!(matches!(
            ready(&mut host).unwrap(),
            Delivery::Cancelled { .. }
        ));
    }
    #[test]
    fn player_delivery_input_action_bytes_reject_before_queue_ownership() {
        let (mut host, audit, _) = start();
        let c = host.control();
        assert_eq!(
            c.input(&"x".repeat(257), 1., "test").unwrap_err(),
            "NATIVE_INPUT_ACTION_BYTES"
        );
        assert_eq!(audit.report()["accepted"], 0);
        assert_eq!(audit.report()["rejected"], 1);
        assert_eq!(c.report()["pendingInputs"], 0);
        host.close().unwrap();
    }
    #[test]
    fn player_delivery_budget_reports_bounded_reservation_before_dispatch() {
        let (mut host, _, _) = start();
        let c = host.control();
        c.stop_at(Some(1));
        c.resume().unwrap();
        wait(|| c.report()["tick"] == 1);
        let budget = c.report()["deliveryBudget"].clone();
        assert_eq!(budget["version"], "player-delivery-bounds/1");
        assert!(budget["queuedBytes"].as_u64().unwrap() > 0);
        assert!(budget["reservedBytes"].as_u64().unwrap() <= 32 * 1024 * 1024);
        host.close().unwrap();
    }
    #[test]
    fn player_delivery_paused_consumer_expires_without_polling_or_losing_commit() {
        let (mut host, audit, _) = start();
        let c = host.control();
        c.input("input:move", 1., "test").unwrap();
        c.stop_at(Some(1));
        c.resume().unwrap();
        wait(|| c.report()["tick"] == 1);
        thread::sleep(Duration::from_millis(5100));
        assert_eq!(
            c.report()["deliveryBudget"]["overload"],
            "NATIVE_DELIVERY_TIMEOUT"
        );
        assert!(c.resume().is_err());
        assert_eq!(audit.report()["applied"], 1);
        assert!(matches!(ready(&mut host).unwrap(), Delivery::Frame(_)));
        assert_eq!(c.report()["deliveryBudget"]["queuedBytes"], 0);
        c.step().unwrap();
        wait(|| c.report()["tick"] == 2);
        host.close().unwrap();
    }
    #[test]
    fn projection_refresh_barrier_preserves_pause_and_rejects_wrong_ack() {
        let (mut host, audit, _) = start();
        let control = host.control();
        control.resume().unwrap();
        wait(|| control.report()["tick"].as_u64().unwrap() >= 2);
        control.request_projection_refresh(1).unwrap();
        control.request_projection_refresh(1).unwrap();
        assert!(control.request_projection_refresh(2).is_err());
        wait(|| control.report()["projectionRefresh"]["ready"] == true);
        let tick = control.report()["tick"].as_u64().unwrap();
        assert!(control.resume().is_err() && control.step().is_err());
        assert!(control.projection_refreshed(2).is_err());
        wait(|| control.report()["preparation"]["pending"] == 0);
        let mut refreshed = false;
        let mut count = 0;
        while let Some(delivery) = host.poll() {
            match delivery.unwrap() {
                Delivery::Frame(_) => count += 1,
                Delivery::ProjectionRefresh(r) => {
                    assert_eq!(r.identity.tick, tick);
                    assert_eq!(r.snapshot["tick"], tick);
                    refreshed = true;
                }
                _ => panic!("unexpected refresh delivery"),
            }
        }
        assert!(refreshed);
        assert_eq!(count, tick);
        control.input("input:move", 1., "during-refresh").unwrap();
        control.pause();
        control.projection_refreshed(1).unwrap();
        assert!(control.paused());
        assert_eq!(control.report()["tick"], tick);
        control.step().unwrap();
        wait(|| control.report()["tick"] == tick + 1);
        assert_eq!(audit.report()["accepted"], 1);
        assert_eq!(audit.report()["applied"], 1);
        host.close().unwrap();
    }
    #[test]
    fn prepared_refresh_waits_for_scene_owner_and_cancellation_never_publishes_partial_output() {
        use std::sync::atomic::{AtomicBool, Ordering};
        struct Release(Arc<AtomicBool>);
        impl Drop for Release {
            fn drop(&mut self) {
                self.0.store(true, Ordering::SeqCst);
            }
        }
        for cancel in [false, true] {
            let (program, scene) = crate::application_execution_tests::tests::fixture();
            let mut reference = crate::ExecutionOwner::open(&program, &scene).unwrap();
            let mut worker = SimulationRunner::open(program, scene).unwrap();
            let visual = crate::visual_delivery::Channel::new(
                worker.take_initial().unwrap().into(),
                worker.take_initial_controller().map(Arc::new),
                Arc::default(),
                Arc::new(|| {}),
            )
            .unwrap();
            worker.take_initial_audio();
            worker.take_initial_ui();
            let mut host =
                SimulationDispatch::start(worker, 0, NativeInputAudit::default()).unwrap();
            let c = host.control();
            c.enable_visual(visual).unwrap();
            c.input("input:move", 1., "test").unwrap();
            c.step().unwrap();
            wait(|| c.report()["tick"] == 1 && c.report()["preparation"]["pending"] == 0);
            if !cancel {
                assert!(matches!(ready(&mut host).unwrap(), Delivery::Frame(_)));
            }
            reference
                .step(&[json!({"action":"input:move","value":1})])
                .unwrap();
            let released = Arc::new(AtomicBool::new(false));
            let guard = Release(released.clone());
            let entered = Arc::new(AtomicBool::new(false));
            let hit = entered.clone();
            *c.0.preparation_probe.lock().unwrap() = Some(Box::new(move || {
                if !hit.swap(true, Ordering::SeqCst) {
                    let end = Instant::now() + Duration::from_secs(3);
                    while !released.load(Ordering::SeqCst) {
                        assert!(Instant::now() < end);
                        thread::sleep(Duration::from_millis(1));
                    }
                }
            }));
            c.request_projection_refresh(1).unwrap();
            wait(|| entered.load(Ordering::SeqCst));
            assert_eq!(c.report()["projectionRefresh"]["ready"], false);
            if cancel {
                assert_eq!(
                    host.next_kind(),
                    Some("frame"),
                    "the earlier committed frame remains ready"
                );
                assert!(!c.0.state.lock().unwrap().deliveries.back().unwrap().ready);
            } else {
                assert!(
                    host.poll().is_none(),
                    "unfinished refresh is not a ready delivery"
                );
            }
            assert!(c.projection_refreshed(1).is_err());
            assert!(
                c.report()["deliveryBudget"]["queuedBytes"]
                    .as_u64()
                    .unwrap()
                    >= budget::OUTPUT_BYTES as u64
            );
            if cancel {
                c.cancel();
            }
            drop(guard);
            if cancel {
                host.close().unwrap();
                let mut rejected = false;
                let mut frames = 0;
                let mut terminal = false;
                while let Some(delivery) = host.poll() {
                    match delivery {
                        Err(error) => {
                            assert!(error.contains("SDK_EXECUTION_CANCELLED"));
                            rejected = true;
                        }
                        Ok(Delivery::Frame(frame)) => {
                            frames += 1;
                            assert_eq!(frame.identity.tick, 1);
                            let inputs = host.take_inputs();
                            assert_eq!(inputs.len(), 1);
                            assert_eq!(inputs[0]["action"], "input:move");
                            assert_eq!(inputs[0]["value"], 1.0);
                        }
                        Ok(Delivery::Cancelled { .. }) => terminal = true,
                        _ => panic!("cancelled refresh escaped its owner barrier"),
                    }
                }
                assert!(rejected && terminal);
                assert_eq!(
                    frames, 1,
                    "query cancellation cannot discard an earlier committed receipt"
                );
                assert_eq!(c.report()["failed"], false);
                assert_eq!(c.report()["deliveryBudget"]["failed"], false);
            } else {
                wait(|| c.report()["projectionRefresh"]["ready"] == true);
                let Delivery::ProjectionRefresh(r) = ready(&mut host).unwrap() else {
                    panic!("refresh");
                };
                assert!(r.pending_scene.is_none());
                let mut expected = reference.visual.display_snapshot(reference.source());
                ai_game_presentation::frame::stamp(&mut expected, &r.identity);
                assert_eq!(r.snapshot, expected);
                assert_eq!(
                    serde_json::to_vec(&r.snapshot).unwrap(),
                    serde_json::to_vec(&expected).unwrap()
                );
                assert!(
                    budget::refresh_bytes(&r, budget::OUTPUT_BYTES).unwrap() < budget::OUTPUT_BYTES
                );
                c.projection_refreshed(1).unwrap();
                c.step().unwrap();
                assert!(matches!(ready(&mut host).unwrap(), Delivery::Frame(_)));
                host.close().unwrap();
            }
            assert_eq!(c.report()["tick"], if cancel { 1 } else { 2 });
        }
    }
    fn wait(mut condition: impl FnMut() -> bool) {
        let deadline = Instant::now() + Duration::from_secs(3);
        while !condition() {
            assert!(Instant::now() < deadline, "dispatch transition timed out");
            thread::sleep(Duration::from_millis(1));
        }
    }
    fn ready(host: &mut SimulationDispatch) -> Result<Delivery, String> {
        wait(|| host.next_kind().is_some());
        host.poll().expect("ready delivery")
    }
    fn start() -> (
        SimulationDispatch,
        NativeInputAudit,
        crate::ExecutionOwner,
    ) {
        let (program, scene) = crate::application_execution_tests::tests::fixture();
        let reference = crate::ExecutionOwner::open(&program, &scene).unwrap();
        let mut worker = SimulationRunner::open(program, scene).unwrap();
        worker.take_initial();
        worker.take_initial_audio();
        worker.take_initial_ui();
        worker.take_initial_controller();
        let mut audit = NativeInputAudit::default();
        audit.enable_capture();
        (
            SimulationDispatch::start(worker, 0, audit.clone()).unwrap(),
            audit,
            reference,
        )
    }
    #[test]
    fn independent_host_commits_without_consumer_and_preserves_input_order() {
        let (mut host, audit, mut reference) = start();
        let c = host.control();
        c.input("input:move", 1., "test").unwrap();
        c.resume().unwrap();
        wait(|| c.report()["tick"].as_u64().unwrap() >= 3);
        c.pause();
        wait(|| c.report()["inFlight"] == false);
        wait(|| c.report()["preparation"]["pending"] == 0);
        let count = c.report()["tick"].as_u64().unwrap();
        assert!(count >= 3);
        assert_eq!(c.report()["queuedDeliveries"], count);
        let mut received = 0;
        while let Some(delivery) = host.poll() {
            let Delivery::Frame(frame) = delivery.unwrap() else {
                panic!("expected Tick")
            };
            let inputs = if received == 0 {
                vec![json!({"action":"input:move","value":1})]
            } else {
                vec![]
            };
            reference.step(&inputs).unwrap();
            received += 1;
            assert_eq!(frame.identity.tick, received);
            assert_eq!(
                frame.snapshot.unwrap()["payload"],
                reference.visual.snapshot(reference.source())["payload"]
            );
        }
        assert_eq!(received, count);
        assert_eq!(audit.report()["applied"], 1);
        c.step().unwrap();
        wait(|| c.report()["tick"] == count + 1);
        assert!(c.report()["paused"].as_bool().unwrap());
        assert!(matches!(ready(&mut host).unwrap(), Delivery::Frame(_)));
        c.resume().unwrap();
        wait(|| c.report()["tick"].as_u64().unwrap() > count + 1);
        host.close().unwrap();
        assert!(host.is_finished());
    }
    #[test]
    fn full_consumer_queue_is_bounded_overloads_and_cancel_has_reserved_terminal() {
        let (mut host, audit, _) = start();
        let c = host.control();
        c.resume().unwrap();
        wait(|| c.report()["overloaded"] == true);
        assert_eq!(c.report()["tick"], NORMAL_LIMIT);
        assert_eq!(c.report()["queuedDeliveries"], NORMAL_LIMIT);
        assert_eq!(c.resume().unwrap_err(), "HOST_SCHEDULE_OVERLOAD_DEBT");
        for _ in 0..INPUT_LIMIT {
            c.input("input:move", 1., "test").unwrap();
        }
        assert_eq!(
            c.input("input:move", 1., "test").unwrap_err(),
            "NATIVE_INPUT_QUEUE_LIMIT"
        );
        host.close().unwrap();
        assert_eq!(c.report()["queuedDeliveries"], DELIVERY_LIMIT);
        let mut frames = 0;
        let mut terminal = false;
        while let Some(delivery) = host.poll() {
            match delivery.unwrap() {
                Delivery::Frame(frame) => {
                    frames += 1;
                    assert_eq!(frame.identity.tick, frames);
                }
                Delivery::Cancelled {
                    inputs,
                    requests,
                    save_outcomes,
                    ..
                } => {
                    assert!(save_outcomes.is_empty());
                    assert_eq!(inputs.len(), INPUT_LIMIT);
                    assert!(requests.is_empty());
                    terminal = true;
                }
                _ => panic!("unexpected save"),
            }
        }
        assert!(terminal);
        assert_eq!(frames, NORMAL_LIMIT as u64);
        assert_eq!(audit.report()["accepted"], INPUT_LIMIT);
        assert_eq!(audit.report()["cancelled"], INPUT_LIMIT);
    }
    #[test]
    fn visual_lane_preserves_inflight_cancel_and_terminal_receipt() {
        let (program, scene) = crate::application_execution_tests::tests::fixture();
        let (send, entered) = std::sync::mpsc::sync_channel(1);
        let mut worker = SimulationRunner::open_with_probe(
            program,
            scene,
            None,
            Some(Box::new(move |_, cancellation| {
                send.send(()).unwrap();
                while !cancellation.is_cancelled() {
                    thread::sleep(Duration::from_millis(1));
                }
            })),
        )
        .unwrap();
        let channel = crate::visual_delivery::Channel::new(
            worker.take_initial().unwrap().into(),
            worker.take_initial_controller().map(Arc::new),
            Arc::default(),
            Arc::new(|| {}),
        )
        .unwrap();
        let audit = NativeInputAudit::default();
        let mut host = SimulationDispatch::start(worker, 0, audit.clone()).unwrap();
        let control = host.control();
        control.enable_visual(channel.clone()).unwrap();
        control.input("input:move", 1., "test").unwrap();
        control.resume().unwrap();
        entered.recv_timeout(Duration::from_secs(2)).unwrap();
        control.cancel();
        wait(|| host.is_finished());
        host.close().unwrap();
        let first = host.poll();
        let observed = match &first {
            Some(Err(error)) => error.as_str(),
            Some(Ok(Delivery::Cancelled { .. })) => "cancelled",
            Some(Ok(_)) => "other-delivery",
            None => "empty",
        };
        assert!(matches!(&first, Some(Err(_))), "first result: {observed}");
        let original: Value =
            serde_json::from_str(observed).expect("structured simulation cancellation");
        assert_eq!(
            original,
            json!({"code":"SDK_EXECUTION_CANCELLED","system":null,"source":null,"detail":"execution cancelled"})
        );
        assert!(matches!(host.poll(), Some(Ok(Delivery::Cancelled { .. }))));
        assert!(host.poll().is_none());
        assert_eq!(control.report()["deliveryBudget"]["failed"], false);
        assert_eq!(control.report()["failed"], false);
        assert_eq!(audit.report()["cancelled"], 1);
        assert_eq!(audit.report()["applied"], 0);
        assert_eq!(channel.report()["closed"], true);
    }
    #[test]
    fn requested_cancellation_keeps_receipt_without_hiding_real_or_prior_faults() {
        for mode in 0..6 {
            let (mut host, _, reference) = start();
            let control = host.control();
            let initial = ai_game_runtime::commit::CommitIdentity::initial(
                reference.session_identity(),
                reference.committed_revision(),
                0,
            );
            let mut identity = initial
                .next(
                    &initial.session,
                    &initial.execution_revision,
                    1,
                    ai_game_runtime::commit::CommitKind::Tick,
                )
                .unwrap();
            if mode == 5 {
                identity.version = "invalid".into();
            }
            let cause = if mode == 4 {
                "SDK_EXECUTION_FAILED"
            } else {
                "SDK_EXECUTION_CANCELLED"
            };
            let error = if mode == 1 {
                cause.to_owned()
            } else {
                budget::rejected(&identity, "tick", cause, 0, false, None, vec![])
            };
            {
                let mut state = control.0.state.lock().unwrap();
                state.cancelled = mode != 2;
                state.failed = mode == 3;
                fail(&mut state, error.clone());
                assert_eq!(state.failed, mode >= 2, "mode {mode}");
            }
            assert!(
                control.resume().is_err(),
                "cancelled or failed worlds cannot resume"
            );
            host.close().unwrap();
            assert_eq!(
                ready(&mut host).err().unwrap(),
                error,
                "original rejection is reliable"
            );
            assert!(matches!(
                ready(&mut host).unwrap(),
                Delivery::Cancelled { .. }
            ));
        }
    }
    #[test]
    fn slow_worker_keeps_controls_live_and_cancels_accepted_inputs() {
        let (program, scene) = crate::application_execution_tests::tests::fixture();
        let (send, entered) = std::sync::mpsc::sync_channel(1);
        let mut worker = SimulationRunner::open_with_probe(
            program,
            scene,
            None,
            Some(Box::new(move |_, cancellation| {
                send.send(()).unwrap();
                while !cancellation.is_cancelled() {
                    thread::sleep(Duration::from_millis(1));
                }
            })),
        )
        .unwrap();
        worker.take_initial();
        let audit = NativeInputAudit::default();
        let mut host = SimulationDispatch::start(worker, 0, audit.clone()).unwrap();
        let c = host.control();
        c.input("input:move", 1., "test").unwrap();
        c.resume().unwrap();
        entered.recv_timeout(Duration::from_secs(2)).unwrap();
        c.pause();
        assert_eq!(c.step().unwrap_err(), "NATIVE_CONTROL_BUSY");
        c.input("input:move", 0., "test").unwrap();
        c.cancel();
        wait(|| host.is_finished());
        host.close().unwrap();
        assert_eq!(audit.report()["accepted"], 2);
        assert_eq!(audit.report()["cancelled"], 2);
        assert_eq!(audit.report()["applied"], 0);
        assert!(c.report()["queuedDeliveries"].as_u64().unwrap() <= DELIVERY_LIMIT as u64);
    }
    #[test]
    fn independent_host_save_load_keeps_order_and_requires_restore_consumption() {
        let (program, scene) = crate::application_save_tests::tests::fixture();
        let root = std::env::temp_dir().join(format!(
            "aigame-dispatch-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let mut worker = SimulationRunner::open_with_persistence(
            program,
            scene,
            None,
            None,
            Some(crate::execution_host::SaveConfiguration {
                root: root.clone(),
                game_id: "fixture:dispatch".into(),
            }),
        )
        .unwrap();
        worker.take_initial();
        let audit = NativeInputAudit::default();
        let mut host = SimulationDispatch::start(worker, 0, audit.clone()).unwrap();
        let c = host.control();
        c.step().unwrap();
        wait(|| c.report()["tick"] == 1);
        c.save("host:save", "slot", false).unwrap();
        wait(|| c.report()["queuedDeliveries"] == 2);
        assert!(matches!(ready(&mut host).unwrap(), Delivery::Frame(_)));
        let Delivery::Persistence(saved) = ready(&mut host).unwrap() else {
            panic!("save")
        };
        assert_eq!(saved.receipt["status"], "saved");
        let work = c.report();
        assert_eq!(work["executionWait"]["dispatchToReceipt"][1]["count"], 2);
        assert_eq!(work["asyncSave"]["completedIo"], 1);
        assert!(work["asyncSave"]["pending"].is_null());
        assert!(
            work["executionWait"]["dispatchToReceipt"][1]["totalMs"]
                .as_f64()
                .unwrap()
                > 0.
        );
        assert!(work.to_string().len() < 7000);
        c.step().unwrap();
        wait(|| c.report()["tick"] == 2);
        ready(&mut host).unwrap();
        c.input("input:move", 2., "test").unwrap();
        c.save("host:load", "slot", true).unwrap();
        wait(|| c.report()["awaitingRestore"] == true);
        assert_eq!(c.report()["tick"], 1);
        assert_eq!(
            c.completed_steps(),
            2,
            "replacement cannot rewind acknowledged step progress"
        );
        assert_eq!(c.resume().unwrap_err(), "NATIVE_WORLD_TRANSITION");
        let Delivery::Persistence(loaded) = ready(&mut host).unwrap() else {
            panic!("load")
        };
        assert_eq!(loaded.receipt["status"], "loaded");
        assert_eq!(c.report()["executionWait"]["boundary"], "restore-consumer");
        assert_eq!(
            c.report()["executionWait"]["dispatchToReceipt"][1]["count"],
            3
        );
        assert_eq!(audit.report()["cancelled"], 1);
        assert_eq!(c.resume().unwrap_err(), "NATIVE_WORLD_TRANSITION");
        c.restored().unwrap();
        c.resume().unwrap();
        wait(|| c.report()["tick"].as_u64().unwrap() > 1);
        host.close().unwrap();
        let target = root.canonicalize().unwrap();
        assert!(target.starts_with(std::env::temp_dir().canonicalize().unwrap()));
        assert!(
            target
                .file_name()
                .unwrap()
                .to_str()
                .unwrap()
                .starts_with(&format!("aigame-dispatch-{}-", std::process::id()))
        );
        std::fs::remove_dir_all(target).unwrap();
    }
}

#[cfg(test)]
#[path = "../native_async_save_tests.rs"]
mod async_save_tests;

#[cfg(test)]
#[path = "../native_history_save_tests.rs"]
mod history_save_tests;
