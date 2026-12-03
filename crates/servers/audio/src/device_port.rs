//! Private audio device port; no voice policy, World or owner loop.
use crate::residency::PcmSource;
pub trait Device {
    /// Publish stops and reclaim callback-returned CPU owners even while paused.
    /// This does not activate, wait on, or change an endpoint.
    fn flush_retirements(&mut self) {}
    fn routing(&mut self, plan: Option<&crate::buses::RoutingPlan>) -> Result<(), String> {
        if plan.is_some() { Err("NATIVE_AUDIO_GRAPH_UNSUPPORTED".into()) } else { Ok(()) }
    }
    fn voice_mix(&mut self, _id: &str, _mix: &crate::buses::VoiceMix) -> Result<(), String> {
        Err("NATIVE_AUDIO_GRAPH_UNSUPPORTED".into())
    }
    fn prepare(&mut self) -> Result<(), String> {
        Ok(())
    }
    fn start(&mut self, id: &str, source: PcmSource, volume: f32) -> Result<(), String>;
    fn stop(&mut self, id: &str);
    fn gain(&mut self, id: &str, volume: f32);
    fn commit(&mut self) -> Result<(), String> {
        Ok(())
    }
}
