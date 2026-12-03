//! Host diagnostic admission; playback records belong to Audio Server.
pub use ai_game_audio::observation::{Observation, Recorder};
pub fn allowed(requested: bool, ordinary: bool, audio2: bool) -> Result<(), String> {
    if requested && (!ordinary || !audio2) {
        return Err("--native-audio-cursor-trace requires ordinary native-window-input-trace and native audio2".into());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn audio_cursor_trace_requires_explicit_ordinary_audio2_entry() {
        assert!(allowed(false, false, false).is_ok());
        assert!(allowed(true, true, true).is_ok());
        assert!(allowed(true, false, true).is_err());
        assert!(allowed(true, true, false).is_err());
        assert!(allowed(true, false, false).is_err());
    }
    #[test]
    fn audio_cursor_trace_empty_failed_retirement_is_not_complete() {
        let trace = Recorder::new();
        assert_eq!(trace.report(false, None)["status"], "incomplete");
        assert_eq!(
            trace.report(true, Some("DEVICE_FAILED"))["status"],
            "incomplete"
        );
        assert_eq!(trace.report(true, None)["records"], json!([]));
    }
}
