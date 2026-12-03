//! Native streams consume neutral PCM; no voices, sinks, decoding or game state.
pub mod capture;
pub mod input;
pub mod endpoint;
use ai_game_platform_api::audio::{OutputStream as Stream, PcmStream, StreamFormat};
use rodio::{OutputStream, OutputStreamBuilder, Source};
use std::time::Duration;
struct Feed(Box<dyn PcmStream>);
impl Iterator for Feed {
    type Item = f32;
    fn next(&mut self) -> Option<f32> {
        self.0.next_sample()
    }
}
impl Source for Feed {
    fn current_span_len(&self) -> Option<usize> {
        None
    }
    fn channels(&self) -> u16 {
        self.0.format().channels
    }
    fn sample_rate(&self) -> u32 {
        self.0.format().sample_rate
    }
    fn total_duration(&self) -> Option<Duration> {
        None
    }
}
#[derive(Default)]
pub struct DefaultStream {
    stream: Option<OutputStream>,
}
impl Stream for DefaultStream {
    fn activate(&mut self) -> Result<(), String> {
        if self.stream.is_none() {
            let mut stream = OutputStreamBuilder::open_default_stream()
                .map_err(|e| format!("NATIVE_AUDIO_DEVICE_UNAVAILABLE: {e}"))?;
            stream.log_on_drop(false);
            self.stream = Some(stream);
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
            .add(Feed(pcm));
        Ok(())
    }
    fn retire(&mut self) -> Result<(), String> {
        drop(self.stream.take());
        Ok(())
    }
}
