//! Inspection capability. Native endpoint and capture streams never leave this module.
use rodio::cpal::{
    self,
    traits::{DeviceTrait, StreamTrait},
};
use serde_json::{Value, json};
use std::{
    sync::{Arc, Mutex},
    time::Instant,
};
#[derive(Default)]
pub struct Capture {
    pub samples: Vec<f32>,
    pub callbacks: Vec<Value>,
    pub errors: Vec<String>,
    pub overrun: bool,
}
pub struct CaptureEndpoint {
    device: cpal::Device,
}
impl CaptureEndpoint {
    pub(super) fn new(device: cpal::Device) -> Self {
        Self { device }
    }
    #[cfg(not(target_os = "windows"))]
    pub fn start(&self) -> Result<CaptureSession, String> { Err("NATIVE_AUDIO_LOOPBACK_UNSUPPORTED".into()) }
    #[cfg(target_os = "windows")]
    pub fn start(&self) -> Result<CaptureSession, String> {
        let device = &self.device;
        let config = device
            .default_output_config()
            .map_err(|_| "NATIVE_AUDIO_LOOPBACK_CONFIG")?;
        if config.sample_format() != cpal::SampleFormat::F32 {
            return Err("NATIVE_AUDIO_LOOPBACK_FORMAT_UNSUPPORTED".into());
        }
        let capture = Arc::new(Mutex::new(Capture::default()));
        let callback = capture.clone();
        let errors = capture.clone();
        let epoch = Instant::now();
        // WASAPI loopback can stop producing frames when the last render client
        // closes. A separate measurement-only client emits literal zeros so that
        // closed-output silence is sampled rather than inferred from missing data.
        let clock_errors = capture.clone();
        let measurement_clock = device
            .build_output_stream(
                &config.config(),
                |data: &mut [f32], _| data.fill(0.0),
                move |_| {
                    clock_errors
                        .lock()
                        .unwrap()
                        .errors
                        .push("NATIVE_AUDIO_LOOPBACK_CLOCK_ERROR".into())
                },
                None,
            )
            .map_err(|_| "NATIVE_AUDIO_LOOPBACK_CLOCK_UNAVAILABLE")?;
        measurement_clock
            .play()
            .map_err(|_| "NATIVE_AUDIO_LOOPBACK_CLOCK_START")?;
        // CPAL WASAPI detects this output endpoint and sets LOOPBACK on the input stream.
        let stream=device.build_input_stream(&config.config(),move|data:&[f32],info:&cpal::InputCallbackInfo|{
        let mut c=callback.lock().unwrap();
        if c.samples.len()+data.len()>4_000_000||c.callbacks.len()>=4096{c.overrun=true;return;}
        let offset=c.samples.len();c.samples.extend_from_slice(data);
        c.callbacks.push(json!({"firstSample":offset,"samples":data.len(),"monotonicNs":epoch.elapsed().as_nanos() as u64,"captureTimestamp":format!("{:?}",info.timestamp().capture)}));
    },move|_|{errors.lock().unwrap().errors.push("NATIVE_AUDIO_LOOPBACK_STREAM_ERROR".into());},None).map_err(|_|"NATIVE_AUDIO_LOOPBACK_UNAVAILABLE")?;
        stream.play().map_err(|_| "NATIVE_AUDIO_LOOPBACK_START")?;
        Ok(CaptureSession {
            stream,
            measurement_clock,
            capture,
            epoch,
            channels: config.channels(),
            sample_rate: config.sample_rate().0,
        })
    }
}
pub struct CaptureSession {
    stream: cpal::Stream,
    measurement_clock: cpal::Stream,
    pub capture: Arc<Mutex<Capture>>,
    pub epoch: Instant,
    pub channels: u16,
    pub sample_rate: u32,
}
impl CaptureSession {
    pub fn finish(self) {
        drop(self.stream);
        drop(self.measurement_clock);
    }
}
