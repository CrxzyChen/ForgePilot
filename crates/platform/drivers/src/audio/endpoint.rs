//! Concrete selected endpoint; no automatic default-device or format fallback.
#![allow(dead_code)]
use ai_game_platform_api::audio::{
    Backend, EndpointInfo, OutputStream as Stream, PcmStream, Signal, StreamFormat,
};
use rodio::{
    OutputStream, OutputStreamBuilder,
    cpal::{
        self,
        traits::{DeviceTrait, HostTrait},
    },
};
use serde_json::{Value, json};

pub(super) fn same(a: &cpal::Device, b: &cpal::Device) -> bool {
    #[cfg(target_os = "windows")]
    { let (cpal::platform::DeviceInner::Wasapi(a), cpal::platform::DeviceInner::Wasapi(b)) = (a.as_inner(), b.as_inner()); a == b }
    #[cfg(target_os = "linux")]
    { let (cpal::platform::DeviceInner::Alsa(a), cpal::platform::DeviceInner::Alsa(b)) = (a.as_inner(), b.as_inner()); a.pcm_id() == b.pcm_id() }
    #[cfg(target_os = "macos")]
    { let (cpal::platform::DeviceInner::CoreAudio(a), cpal::platform::DeviceInner::CoreAudio(b)) = (a.as_inner(), b.as_inner()); a.is_same_device(b) }
    #[cfg(not(any(target_os = "windows", target_os = "linux", target_os = "macos")))]
    { let _ = (a, b); false }
}
pub(crate) const fn backend_name() -> &'static str {
    if cfg!(target_os="windows") { "Wasapi" } else if cfg!(target_os="linux") { "Alsa" } else if cfg!(any(target_os="macos",target_os="ios")) { "CoreAudio" } else if cfg!(target_os="android") { "AAudio" } else { "Unsupported" }
}
pub struct NativeEndpoints {
    identity: fn() -> Result<String, String>,
    devices: Vec<(String, cpal::Device)>,
}
impl NativeEndpoints {
    pub fn new(identity: fn() -> Result<String, String>) -> Self {
        Self {
            devices: vec![],
            identity,
        }
    }
}
impl Backend for NativeEndpoints {
    type Stream = SelectedEndpoint;
    fn inventory(&mut self) -> Result<Vec<EndpointInfo>, String> {
        // Mobile exposes exactly the OS-managed current output route. It does not
        // invent stable physical endpoint IDs from labels or silently enumerate fallbacks.
        if crate::mobile::supported() {
            let Some(device)=cpal::default_host().default_output_device() else {self.devices.clear();return Ok(vec![]);};
            let key=self.devices.first().map(|(key,_)|key.clone()).map(Ok).unwrap_or_else(self.identity)?;
            let available=device.default_output_config().is_ok();
            self.devices=vec![(key.clone(),device)];
            return Ok(vec![EndpointInfo{key,label:"System output route".into(),is_default:true,available}]);
        }
        if !cfg!(any(target_os = "windows", target_os = "linux", target_os = "macos")) {
            return Err("NATIVE_AUDIO_ENDPOINT_ID_UNAVAILABLE".into());
        }
        let host = cpal::default_host();
        let default = host.default_output_device();
        let devices = host
            .output_devices()
            .map_err(|_| "NATIVE_AUDIO_INVENTORY_UNAVAILABLE")?;
        let mut current: Vec<(String, cpal::Device)> = vec![];
        let mut rows = vec![];
        for device in devices {
            if current.iter().any(|(_, d)| same(d, &device)) {
                continue;
            }
            if current.len() == 64 {
                return Err("NATIVE_AUDIO_INVENTORY_CAPACITY".into());
            }
            let key = match self.devices.iter().find(|(_, d)| same(d, &device)) {
                Some((key, _)) => key.clone(),
                None => (self.identity)().map_err(|_| "NATIVE_AUDIO_DEVICE_ID")?,
            };
            let label = device.name().map_err(|_| "NATIVE_AUDIO_DEVICE_LABEL")?;
            if label.len() > 256 {
                return Err("NATIVE_AUDIO_DEVICE_LABEL".into());
            }
            rows.push(EndpointInfo {
                key: key.clone(),
                label,
                is_default: default.as_ref().is_some_and(|d| same(d, &device)),
                available: device.default_output_config().is_ok(),
            });
            current.push((key, device));
        }
        self.devices = current;
        Ok(rows)
    }
    fn create(&mut self, key: &str, signal: Signal) -> Result<SelectedEndpoint, String> {
        let device = self
            .devices
            .iter()
            .find(|(k, _)| k == key)
            .ok_or("NATIVE_AUDIO_DEVICE_UNKNOWN")?
            .1
            .clone();
        Ok(SelectedEndpoint {
            device,
            stream: None,
            signal,
        })
    }
}
impl Drop for NativeEndpoints {
    fn drop(&mut self) {
        // The backend outlives interrupted streams. Keep the focus subscription
        // until actual owner retirement so Android can deliver a later gain.
        if crate::mobile::supported() {let _=crate::mobile::audio(false);}
    }
}
pub struct SelectedEndpoint {
    device: cpal::Device,
    stream: Option<OutputStream>,
    signal: Signal,
}
impl SelectedEndpoint {
    /// Internal inspection only; never serialized through the device protocol.
    pub fn capture_endpoint(&self) -> super::capture::CaptureEndpoint {
        super::capture::CaptureEndpoint::new(self.device.clone())
    }
    pub fn observation(&self) -> Option<Value> {
        self.stream.as_ref().map(|s|json!({"backend":backend_name(),"sampleRate":s.config().sample_rate(),"channels":s.config().channel_count(),"sampleFormat":format!("{:?}",s.config().sample_format())}))
    }
}
impl Stream for SelectedEndpoint {
    fn activate(&mut self) -> Result<(), String> {
        if self.stream.is_some() {
            return Err("NATIVE_AUDIO_DEVICE_ALREADY_ACTIVE".into());
        }
        if !self.signal.live() {
            return Err("NATIVE_AUDIO_DEVICE_CANCELLED".into());
        }
        if crate::mobile::supported() {crate::mobile::audio(true).map_err(|e|e.to_string())?;}
        let lost = self.signal.clone();
        let mut stream = OutputStreamBuilder::from_device(self.device.clone())
            .map_err(|_| "NATIVE_AUDIO_DEVICE_CONFIG")?
            .with_error_callback(move |_| lost.lose())
            .open_stream()
            .map_err(|_| "NATIVE_AUDIO_DEVICE_UNAVAILABLE")?;
        stream.log_on_drop(false);
        self.stream = Some(stream);
        if !self.signal.live() {
            return Err("NATIVE_AUDIO_DEVICE_CANCELLED".into());
        }
        Ok(())
    }
    fn format(&self) -> Option<StreamFormat> {
        self.stream.as_ref().map(|s| StreamFormat {
            channels: s.config().channel_count(),
            sample_rate: s.config().sample_rate(),
        })
    }
    fn attach(&mut self, pcm: Box<dyn PcmStream>) -> Result<(), String> {
        self.stream
            .as_ref()
            .ok_or("NATIVE_AUDIO_DEVICE_UNAVAILABLE")?
            .mixer()
            .add(super::Feed(pcm));
        Ok(())
    }
    fn retire(&mut self) -> Result<(), String> {
        // Dropping the owned CPAL stream retires that backend before returning.
        drop(self.stream.take());
        Ok(())
    }
}
