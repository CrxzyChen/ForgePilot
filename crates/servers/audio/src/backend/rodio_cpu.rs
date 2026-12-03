use crate::residency::PcmSource;
use rodio::Source;
use std::time::Duration;
pub(crate) struct Pcm(pub PcmSource);
impl Iterator for Pcm {
    type Item = f32;
    fn next(&mut self) -> Option<f32> {
        self.0.next()
    }
}
impl Source for Pcm {
    fn current_span_len(&self) -> Option<usize> {
        self.0.current_span_len()
    }
    fn channels(&self) -> u16 {
        self.0.channels()
    }
    fn sample_rate(&self) -> u32 {
        self.0.sample_rate()
    }
    fn total_duration(&self) -> Option<Duration> {
        self.0.total_duration()
    }
    fn try_seek(&mut self, p: Duration) -> Result<(), rodio::source::SeekError> {
        self.0.try_seek(p).expect("PCM cursor seek is infallible");
        Ok(())
    }
}
