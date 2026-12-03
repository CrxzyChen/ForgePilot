//! Host injection and one-shot observations; all negotiation stays in Application.
use ai_game_platform_api::capabilities::CapabilityProvider;
use ai_game_application::capabilities::Installed;
use std::sync::Arc;

pub(crate) fn installed() -> Result<Arc<Installed>, String> {
    Installed::new(Some(ai_game_platform_drivers::capabilities::NativeCapabilities.snapshot()))
}
pub(crate) fn report_device(snapshot: ai_game_platform_api::capabilities::Snapshot) -> Result<(), String> {
    let installed = Installed::new(Some(snapshot))?;
    eprintln!("{}", serde_json::to_string(installed.profile()).map_err(|e| e.to_string())?);
    Ok(())
}
