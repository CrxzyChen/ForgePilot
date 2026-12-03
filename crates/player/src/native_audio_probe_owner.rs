//! Inspection-only adapter: the same loopback workload can exercise either the
//! direct owner or the real asynchronous port. No OS identity crosses its wire.
use crate::audio::assembly::Controller;
use crate::{
    ai_game_audio::device::{Backend, Control, Endpoint, Signal},
    ai_game_audio::device_port::Device,
    ai_game_audio::residency::PcmSource,
    ai_game_audio::state::State,
    audio::assembly::{NativeBackend as Wasapi, SelectedDevice as SelectedWasapi},
    audio::port::AudioPort,
};
use ai_game_platform_api::audio::EndpointInfo;
use ai_game_platform_drivers::audio::capture::CaptureEndpoint;
use serde_json::{Value, json};
use std::{
    path::Path,
    sync::{
        Arc,
        atomic::Ordering,
        mpsc::{self, Receiver, SyncSender},
    },
    time::{Duration, Instant},
};
type Activated = (CaptureEndpoint, Value);
struct MeasuredBackend {
    backend: Wasapi,
    sender: SyncSender<Activated>,
}
struct MeasuredEndpoint {
    inner: SelectedWasapi,
    sender: SyncSender<Activated>,
}
impl Backend for MeasuredBackend {
    type Output = MeasuredEndpoint;
    fn inventory(&mut self) -> Result<Vec<EndpointInfo>, String> {
        self.backend.inventory()
    }
    fn create(&mut self, key: &str, signal: Signal) -> Result<Self::Output, String> {
        Ok(MeasuredEndpoint {
            inner: self.backend.create(key, signal)?,
            sender: self.sender.clone(),
        })
    }
}
impl Endpoint for MeasuredEndpoint {
    fn activate(&mut self) -> Result<(), String> {
        self.inner.activate()?;
        self.sender
            .try_send((
                self.inner.stream().capture_endpoint(),
                self.inner
                    .stream()
                    .observation()
                    .ok_or("NATIVE_AUDIO_DEVICE_PROBE_FORMAT")?,
            ))
            .map_err(|_| "NATIVE_AUDIO_PROBE_OBSERVER_FULL")?;
        Ok(())
    }
    fn retire(&mut self) -> Result<(), String> {
        self.inner.retire()
    }
}
impl Device for MeasuredEndpoint {
    fn commit(&mut self) -> Result<(), String> {
        self.inner.commit()
    }
    fn prepare(&mut self) -> Result<(), String> {
        self.inner.prepare()
    }
    fn start(&mut self, id: &str, source: PcmSource, gain: f32) -> Result<(), String> {
        self.inner.start(id, source, gain)
    }
    fn stop(&mut self, id: &str) {
        self.inner.stop(id)
    }
    fn gain(&mut self, id: &str, gain: f32) {
        self.inner.gain(id, gain)
    }
}
pub enum Owner {
    App {
        host: crate::audio::device_session::Host,
        activated: Receiver<Activated>,
    },
    Direct {
        core: Controller<Wasapi>,
        state: Arc<State>,
    },
    Port {
        port: AudioPort,
        activated: Receiver<Activated>,
    },
}
impl Owner {
    pub fn new(
        root: &Path,
        packet: Value,
        resources: Vec<Value>,
        use_port: bool,
        use_host: bool,
    ) -> Result<Self, String> {
        if use_port {
            let (sender, activated) = mpsc::sync_channel(2);
            let mut port = AudioPort::with_backend(
                root.to_path_buf(),
                "host:device-probe".into(),
                move || MeasuredBackend {
                    backend: crate::audio::assembly::native_backend(),
                    sender,
                },
            )?;
            port.apply(packet, Some(resources))?;
            if use_host {
                Ok(Self::App {
                    host: crate::audio::device_session::Host::from_port(port),
                    activated,
                })
            } else {
                Ok(Self::Port { port, activated })
            }
        } else {
            let state = Arc::new(State::admit(None, packet, Some(resources))?);
            let mut core = Controller::new(
                root,
                "host:device-probe",
                crate::audio::assembly::native_backend(),
                Arc::new(|| {}),
                crate::audio::assembly::identity,
            )?;
            core.replace(state.clone())?;
            Ok(Self::Direct { core, state })
        }
    }
    pub fn snapshot(&mut self) -> Value {
        match self {
            Self::App { host, .. } => host.observation()["device"].clone(),
            Self::Direct { core, .. } => core.snapshot(),
            Self::Port { port, .. } => port.snapshot(),
        }
    }
    pub fn request(&mut self, raw: Value) -> Result<Value, String> {
        match self {
            Self::App { host, .. } => host
                .device_request(raw)
                .recv_timeout(Duration::from_secs(6))
                .map_err(|_| "NATIVE_AUDIO_PROBE_REPLY_TIMEOUT".into()),
            Self::Direct { core, .. } => Ok(core.request(raw, &Control::default())),
            Self::Port { port, .. } => port
                .request(raw)
                .recv_timeout(Duration::from_secs(6))
                .map_err(|_| "NATIVE_AUDIO_PROBE_REPLY_TIMEOUT".into()),
        }
    }
    pub fn poll(&mut self) -> Result<(), String> {
        match self {
            Self::App { host, .. } => {
                host.flush()?;
                let observed = host.observation();
                if observed["diagnostic"].is_null() {
                    Ok(())
                } else {
                    Err(observed["diagnostic"].to_string())
                }
            }
            Self::Direct { core, .. } => core.poll(),
            Self::Port { port, .. } => {
                let work = port.work();
                if work["diagnostic"].is_null() {
                    Ok(())
                } else {
                    Err(work["diagnostic"].to_string())
                }
            }
        }
    }
    pub fn clock(&mut self, tick: u64, paused: bool) -> Result<(), String> {
        match self {
            Self::App { host, .. } => {
                host.clock(tick, paused);
                host.flush()
            }
            Self::Direct { state, .. } => {
                state.clock.tick.store(tick, Ordering::Release);
                state.clock.paused.store(paused, Ordering::Release);
                Ok(())
            }
            Self::Port { port, .. } => port.clock(tick, paused),
        }
    }
    pub fn metrics(&self) -> Value {
        match self {
            Self::App { host, .. } => host.observation()["work"]["output"].clone(),
            Self::Direct { core, .. } => {
                json!({"voices":core.output.active_count(),"decodes":core.output.cache.work.loads,"residentBytes":core.output.cache.resident_bytes()})
            }
            Self::Port { port, .. } => port.work()["output"].clone(),
        }
    }
    pub fn endpoint(&self) -> Result<Activated, String> {
        match self {
            Self::Direct { core, .. } => {
                let e = core
                    .output
                    .device
                    .endpoint
                    .as_ref()
                    .ok_or("NATIVE_AUDIO_PROBE_ENDPOINT")?;
                Ok((
                    e.stream().capture_endpoint(),
                    e.stream()
                        .observation()
                        .ok_or("NATIVE_AUDIO_PROBE_FORMAT")?,
                ))
            }
            Self::Port { activated, .. } | Self::App { activated, .. } => activated
                .recv_timeout(Duration::from_secs(1))
                .map_err(|_| "NATIVE_AUDIO_PROBE_ENDPOINT".into()),
        }
    }
    pub fn finish(&mut self) -> Result<(), String> {
        if let Self::App { host, .. } = self {
            return host.join_after_window();
        }
        if let Self::Port { port, .. } = self {
            let until = Instant::now() + Duration::from_secs(5);
            while port.finish().is_err() {
                if Instant::now() >= until {
                    return Err("NATIVE_AUDIO_PROBE_OWNER_PENDING".into());
                }
                std::thread::sleep(Duration::from_millis(2));
            }
        }
        Ok(())
    }
    pub fn startup(&mut self) -> Result<(), String> {
        if let Self::App { host, .. } = self {
            let deadline = Instant::now() + Duration::from_secs(6);
            loop {
                host.flush()?;
                let s = host.observation();
                if s["startupPending"] == false {
                    if s["device"]["status"] != "ready" {
                        return Err(s.to_string());
                    }
                    return Ok(());
                }
                if Instant::now() >= deadline {
                    return Err("NATIVE_AUDIO_PROBE_STARTUP_TIMEOUT".into());
                }
                std::thread::sleep(Duration::from_millis(2));
            }
        }
        Ok(())
    }
}
