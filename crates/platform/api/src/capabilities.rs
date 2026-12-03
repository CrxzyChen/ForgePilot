//! Platform facts only: a compiled port is not a successfully opened device.
pub use ai_game_core::capabilities::PlatformSnapshot as Snapshot;

pub trait CapabilityProvider {
    fn snapshot(&self) -> Snapshot;
}
