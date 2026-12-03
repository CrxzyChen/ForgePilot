//! Bounded presentation mailbox. Only immutable audio state crosses threads;
//! pending output may coalesce, while all authoritative simulation Ticks remain.
use crate::{
    ai_game_audio::state::State, audio::assembly::LegacyDevice as RodioDevice,
    audio::assembly::Server as Output,
};
use serde_json::Value;
use std::{
    collections::BTreeMap,
    path::PathBuf,
    sync::{
        Arc,
        atomic::{AtomicBool, AtomicU64, Ordering},
        mpsc::{self, Receiver, SyncSender, TrySendError},
    },
    thread::{self, JoinHandle},
    time::Duration,
};

pub struct AudioService {
    v2: Option<crate::audio::device_session::Host>,
    state: Option<Arc<State>>,
    pending: Option<Arc<State>>,
    sender: Option<SyncSender<Arc<State>>>,
    errors: Receiver<String>,
    closing: Arc<AtomicBool>,
    notifications: Arc<AtomicU64>,
    thread: Option<JoinHandle<()>>,
}
impl AudioService {
    pub(crate) fn attach_direct(
        &mut self,
        initial: ai_game_runtime::commit::CommitIdentity,
    ) -> Result<Option<crate::audio::direct::Channel>, String> {
        self.v2
            .as_mut()
            .map(|host| host.attach_direct(initial))
            .transpose()
    }
    pub(crate) fn direct(&self) -> bool {
        self.v2.as_ref().is_some_and(|host| host.direct())
    }
    pub fn new_selected(
        root: PathBuf,
        buses: BTreeMap<String, f32>,
        wake: Arc<dyn Fn() + Send + Sync>,
        initial: Option<&Value>,
        observation: crate::native_audio_cursor_trace::Observation,
    ) -> Result<Self, String> {
        if ai_game_platform_drivers::mobile::supported() && initial.is_some_and(|p|p["version"]!="native-audio-presentation/2") {
            return Err("MOBILE_REQUIRES_AUDIO2".into());
        }
        if initial.is_some_and(|p| p["version"] == "native-audio-presentation/2") {
            Ok(Self::from_v2(crate::audio::device_session::Host::new(
                root,
                wake,
                observation,
            )?))
        } else {
            if observation.is_some() {
                return Err("NATIVE_AUDIO_CURSOR_TRACE_REQUIRES_AUDIO2".into());
            }
            Self::new(root, buses, wake)
        }
    }
    pub(crate) fn from_v2(host: crate::audio::device_session::Host) -> Self {
        let (_, errors) = mpsc::sync_channel(1);
        Self {
            v2: Some(host),
            state: None,
            pending: None,
            sender: None,
            errors,
            closing: Arc::new(AtomicBool::new(false)),
            notifications: Arc::new(AtomicU64::new(0)),
            thread: None,
        }
    }
    pub fn retains_device_owner(&self) -> bool {
        self.v2.is_some()
    }
    pub(crate) fn interrupt(&mut self,value:bool) -> Result<(),String> {
        self.v2.as_mut().ok_or("MOBILE_REQUIRES_AUDIO2")?.interrupt(value)
    }
    pub fn observation(&self) -> Option<Value> {
        self.v2.as_ref().map(|v| v.observation())
    }
    pub fn device_control(&self) -> Result<crate::audio::port::DeviceControl, String> {
        self.v2
            .as_ref()
            .map(|v| v.control())
            .ok_or_else(|| "NATIVE_AUDIO_DEVICE_UNAVAILABLE".into())
    }
    #[allow(dead_code)] // Internal callers and deterministic lifecycle probes.
    pub fn device_request(&mut self, raw: Value) -> Result<Receiver<Value>, String> {
        self.v2
            .as_mut()
            .map(|v| v.device_request(raw))
            .ok_or_else(|| "NATIVE_AUDIO_DEVICE_UNAVAILABLE".into())
    }
    pub fn new(
        root: PathBuf,
        buses: BTreeMap<String, f32>,
        wake: Arc<dyn Fn() + Send + Sync>,
    ) -> Result<Self, String> {
        Self::with_device(root, buses, wake, RodioDevice::default)
    }
    fn with_device<D: ai_game_audio::device_port::Device + 'static>(
        root: PathBuf,
        buses: BTreeMap<String, f32>,
        wake: Arc<dyn Fn() + Send + Sync>,
        device: impl FnOnce() -> D + Send + 'static,
    ) -> Result<Self, String> {
        let (sender, receiver) = mpsc::sync_channel::<Arc<State>>(1);
        let (failures, errors) = mpsc::sync_channel(1);
        let closing = Arc::new(AtomicBool::new(false));
        let cancelled = closing.clone();
        let notifications = Arc::new(AtomicU64::new(0));
        let output_notifications = notifications.clone();
        let decode_context = crate::resource_decode_live::capture();
        let thread = thread::Builder::new()
            .name("native-audio-output".into())
            .spawn(move || {
                let _decode_scope = crate::resource_decode_live::enter(decode_context);
                let result = (|| {
                    let mut output = Output::new(&root, device(), buses)?;
                    let output_thread = thread::current();
                    let resource_notifications = output_notifications.clone();
                    output.cache.set_wake(Arc::new(move || {
                        resource_notifications.fetch_add(1, Ordering::AcqRel);
                        output_thread.unpark();
                    }));
                    while !cancelled.load(Ordering::Acquire) {
                        let observed = output_notifications.load(Ordering::Acquire);
                        let mut latest = None;
                        loop {
                            match receiver.try_recv() {
                                Ok(state) => latest = Some(state),
                                Err(mpsc::TryRecvError::Empty) => break,
                                Err(mpsc::TryRecvError::Disconnected) => return Ok(()),
                            }
                        }
                        if let Some(state) = latest {
                            wake();
                            if cancelled.load(Ordering::Acquire) {
                                break;
                            }
                            output.replace(state)?;
                        }
                        output.poll()?;
                        // An OS/device call may use the same thread parking token.
                        // A notification counter preserves wake intent across it.
                        if !cancelled.load(Ordering::Acquire)
                            && output_notifications.load(Ordering::Acquire) == observed
                        {
                            thread::park_timeout(Duration::from_secs(60));
                        }
                    }
                    Ok::<(), String>(())
                })();
                if let Err(error) = result {
                    let _ = failures.try_send(error);
                }
                wake();
            })
            .map_err(|e| e.to_string())?;
        Ok(Self {
            v2: None,
            state: None,
            pending: None,
            sender: Some(sender),
            errors,
            closing,
            notifications,
            thread: Some(thread),
        })
    }
    pub fn apply(&mut self, packet: Value, resources: Option<Vec<Value>>) -> Result<(), String> {
        if let Some(v2) = &mut self.v2 {
            return v2.apply(packet, resources);
        }
        if self.closing.load(Ordering::Acquire) {
            return Err("NATIVE_AUDIO_CLOSED".into());
        }
        let next = Arc::new(State::admit(self.state.as_deref(), packet, resources)?);
        if let Some(old) = &self.state {
            if !Arc::ptr_eq(&old.clock, &next.clock) {
                old.clock.paused.store(true, Ordering::Release);
            }
        }
        self.state = Some(next.clone());
        self.pending = Some(next);
        self.flush()
    }
    pub fn clock(&mut self, tick: u64, paused: bool) {
        if let Some(v2) = &mut self.v2 {
            v2.clock(tick, paused);
            return;
        }
        if let Some(state) = &self.state {
            let previous_tick = state.clock.tick.swap(tick, Ordering::AcqRel);
            let previous_paused = state.clock.paused.swap(paused, Ordering::AcqRel);
            if !state.voices.is_empty() && (previous_tick != tick || previous_paused != paused) {
                if let Some(thread) = &self.thread {
                    self.notifications.fetch_add(1, Ordering::AcqRel);
                    thread.thread().unpark();
                }
            }
        }
    }
    pub fn flush(&mut self) -> Result<(), String> {
        if let Some(v2) = &mut self.v2 {
            return v2.flush();
        }
        if let Ok(error) = self.errors.try_recv() {
            return Err(error);
        }
        if self.is_finished() && !self.closing.load(Ordering::Acquire) {
            return Err("NATIVE_AUDIO_OUTPUT_STOPPED".into());
        }
        if let Some(pending) = self.pending.take() {
            match self
                .sender
                .as_ref()
                .ok_or("NATIVE_AUDIO_CLOSED")?
                .try_send(pending)
            {
                Ok(()) => {
                    if let Some(thread) = &self.thread {
                        self.notifications.fetch_add(1, Ordering::AcqRel);
                        thread.thread().unpark();
                    }
                }
                Err(TrySendError::Full(pending)) => self.pending = Some(pending),
                Err(TrySendError::Disconnected(_)) => {
                    return Err("NATIVE_AUDIO_OUTPUT_STOPPED".into());
                }
            }
        }
        Ok(())
    }
    pub fn request_close(&mut self) {
        if let Some(v2) = &mut self.v2 {
            v2.request_close();
            return;
        }
        self.closing.store(true, Ordering::Release);
        if let Some(state) = &self.state {
            state.clock.paused.store(true, Ordering::Release);
        }
        if let Some(thread) = &self.thread {
            self.notifications.fetch_add(1, Ordering::AcqRel);
            thread.thread().unpark();
        }
        self.pending = None;
        self.sender = None;
    }
    pub fn is_finished(&self) -> bool {
        if let Some(v2) = &self.v2 {
            return v2.is_finished();
        }
        self.thread.as_ref().is_none_or(JoinHandle::is_finished)
    }
    pub fn join_after_window(&mut self) -> Result<(), String> {
        if let Some(v2) = &mut self.v2 {
            return v2.join_after_window();
        }
        self.request_close();
        self.thread.take().map_or(Ok(()), |thread| {
            thread
                .join()
                .map_err(|_| "NATIVE_AUDIO_OUTPUT_PANIC".into())
        })
    }
    pub fn finish(&mut self) -> Result<(), String> {
        if let Some(v2) = &mut self.v2 {
            return v2.finish();
        }
        self.request_close();
        if !self.is_finished() {
            return Err("NATIVE_AUDIO_CLOSE_PENDING".into());
        }
        self.thread.take().map_or(Ok(()), |thread| {
            thread
                .join()
                .map_err(|_| "NATIVE_AUDIO_OUTPUT_PANIC".into())
        })
    }
}
impl Drop for AudioService {
    fn drop(&mut self) {
        self.request_close();
    }
}

#[cfg(test)]
#[path = "../native_audio_output_tests.rs"]
mod tests;
