//! Native microphone streams. No recording storage, encoding or effects.
use ai_game_platform_api::audio::{EndpointInfo, StreamFormat, input::*};
use rodio::cpal::{self, traits::{DeviceTrait, HostTrait, StreamTrait}};
use std::sync::Arc;

pub struct NativeInputs {
    identity: fn() -> Result<String, String>,
    devices: Vec<(String, cpal::Device)>,
}
impl NativeInputs {
    pub fn new(identity: fn() -> Result<String, String>) -> Self { Self { identity, devices: Vec::new() } }
}
pub struct NativeInput { stream: Option<cpal::Stream>, permit: InputPermit }
impl InputStream for NativeInput {
    fn retire(&mut self) -> Result<(), String> {
        self.permit.revoke();
        drop(self.stream.take());
        Ok(())
    }
}
impl Drop for NativeInput { fn drop(&mut self) { let _ = self.retire(); } }
impl InputBackend for NativeInputs {
    type Stream = NativeInput;
    fn inventory(&mut self) -> Result<Vec<EndpointInfo>, String> {
        if !cfg!(any(target_os="windows",target_os="linux",target_os="macos")) {
            return Err("NATIVE_AUDIO_INPUT_UNSUPPORTED".into());
        }
        let host = cpal::default_host();
        let default = host.default_input_device();
        let mut current = Vec::new(); let mut rows = Vec::new();
        for device in host.input_devices().map_err(|_| "NATIVE_AUDIO_INPUT_INVENTORY")? {
            if current.iter().any(|(_, d)| super::endpoint::same(d, &device)) { continue; }
            if current.len() == 64 { return Err("NATIVE_AUDIO_INPUT_ENDPOINT_LIMIT".into()); }
            let key = match self.devices.iter().find(|(_, d)| super::endpoint::same(d, &device)) {
                Some((key,_)) => key.clone(), None => (self.identity)()?,
            };
            let label = device.name().map_err(|_| "NATIVE_AUDIO_INPUT_LABEL")?;
            if label.len() > 256 { return Err("NATIVE_AUDIO_INPUT_LABEL".into()); }
            rows.push(EndpointInfo {key:key.clone(),label,is_default:default.as_ref().is_some_and(|d|super::endpoint::same(d,&device)),available:device.default_input_config().is_ok()});
            current.push((key,device));
        }
        self.devices=current; Ok(rows)
    }
    fn format(&self, key: &str) -> Result<StreamFormat, String> {
        let device=&self.devices.iter().find(|(id,_)|id==key).ok_or("NATIVE_AUDIO_INPUT_UNKNOWN")?.1;
        let config=device.default_input_config().map_err(|_|"NATIVE_AUDIO_INPUT_FORMAT")?;
        if !matches!(config.sample_format(),cpal::SampleFormat::F32|cpal::SampleFormat::I16|cpal::SampleFormat::U16) {
            return Err("NATIVE_AUDIO_INPUT_FORMAT_UNSUPPORTED".into());
        }
        Ok(StreamFormat{channels:config.channels(),sample_rate:config.sample_rate().0})
    }
    fn start(&mut self,key:&str,format:StreamFormat,permit:InputPermit,sink:Arc<dyn InputSink>) -> Result<NativeInput,String> {
        if !permit.live() { return Err("NATIVE_AUDIO_INPUT_PERMISSION_DENIED".into()); }
        if self.format(key)? != format || !(1..=8).contains(&format.channels) || !(8000..=192000).contains(&format.sample_rate) {
            return Err("NATIVE_AUDIO_INPUT_FORMAT_UNSUPPORTED".into());
        }
        let device=&self.devices.iter().find(|(id,_)|id==key).ok_or("NATIVE_AUDIO_INPUT_UNKNOWN")?.1;
        let config=device.default_input_config().map_err(|_|"NATIVE_AUDIO_INPUT_FORMAT")?;
        if config.channels()!=format.channels || config.sample_rate().0!=format.sample_rate {
            return Err("NATIVE_AUDIO_INPUT_FORMAT_CHANGED".into());
        }
        let errors=sink.clone(); let failure_permit=permit.clone();
        let error=move |_| { failure_permit.revoke(); errors.fail(InputFailure::DeviceLost); };
        let callback_permit=permit.clone();
        macro_rules! build { ($sample:ty) => { device.build_input_stream(&config.config(),move |data:&[$sample],_| {
            if !callback_permit.live() { sink.fail(InputFailure::PermissionDenied); return; }
            if data.len()>16384 { callback_permit.revoke();sink.fail(InputFailure::Overflow);return; }
            convert(data,format.channels,&callback_permit,sink.as_ref());
        },error,None) }; }
        let stream=match config.sample_format() {
            cpal::SampleFormat::F32=>build!(f32),cpal::SampleFormat::I16=>build!(i16),cpal::SampleFormat::U16=>build!(u16),
            _=>return Err("NATIVE_AUDIO_INPUT_FORMAT_UNSUPPORTED".into()),
        }.map_err(|e|format!("NATIVE_AUDIO_INPUT_OPEN: {e}"))?;
        stream.play().map_err(|e|format!("NATIVE_AUDIO_INPUT_START: {e}"))?;
        Ok(NativeInput{stream:Some(stream),permit})
    }
}

// Each borrowed block contains complete interleaved frames, including 3/6/7 channels.
// No allocation, downmix or invented speaker ordering on the device callback.
fn convert<T:cpal::Sample+Copy>(data:&[T],channels:u16,permit:&InputPermit,sink:&dyn InputSink)
where f32:cpal::FromSample<T> {
    if !(1..=8).contains(&channels)||data.len()%usize::from(channels)!=0 {
        permit.revoke();sink.fail(InputFailure::InvalidPcm);return;
    }
    let stride=512/usize::from(channels)*usize::from(channels);
    let mut block=[0f32;512];
    for chunk in data.chunks(stride) {
        if !permit.live(){sink.fail(InputFailure::PermissionDenied);return;}
        for (out,value) in block.iter_mut().zip(chunk){*out=cpal::Sample::to_sample::<f32>(*value);}
        sink.push(&block[..chunk.len()]);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Mutex;
    #[derive(Default)] struct CaptureSink(Mutex<Vec<Vec<f32>>>,Mutex<Option<InputFailure>>);
    impl InputSink for CaptureSink {
        fn push(&self,s:&[f32]){self.0.lock().unwrap().push(s.to_vec());}
        fn fail(&self,r:InputFailure){*self.1.lock().unwrap()=Some(r);}
    }
    #[test] fn multichannel_conversion_preserves_every_frame_and_discrete_channel() {
        for channels in 1..=8 {
            let s=CaptureSink::default();let source:Vec<f32>=(0..channels as usize*521).map(|i|i as f32/8192.).collect();
            convert(&source,channels,&InputPermit::granted(),&s);
            let blocks=s.0.lock().unwrap();
            assert!(blocks.iter().all(|b|b.len()<=512&&b.len()%channels as usize==0));
            assert_eq!(blocks.concat(),source);assert_eq!(*s.1.lock().unwrap(),None);
            if channels==6 {assert_eq!(blocks[0].len(),510);assert_eq!(blocks[1][0],source[510]);}
        }
    }
    #[test] fn malformed_or_revoked_blocks_never_publish_partial_frames() {
        for channels in [0,6,9] {
            let s=CaptureSink::default();let permit=InputPermit::granted();
            convert(&[0f32;511],channels,&permit,&s);
            assert!(s.0.lock().unwrap().is_empty());assert_eq!(*s.1.lock().unwrap(),Some(InputFailure::InvalidPcm));assert!(!permit.live());
        }
        let s=CaptureSink::default();let permit=InputPermit::granted();permit.revoke();
        convert(&[0i16;1020],6,&permit,&s);assert!(s.0.lock().unwrap().is_empty());assert_eq!(*s.1.lock().unwrap(),Some(InputFailure::PermissionDenied));
    }
}
