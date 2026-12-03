//! Versioned save containers, integrity, ordered I/O jobs and completed receipts.
//! No live Runtime/World/Presentation ownership and no concrete platform driver.
pub mod container;
pub mod context;
mod file_port;
mod receipts;
mod server;
pub use context::Context;
pub use receipts::Receipts;
pub use server::{StorageJob, StorageServer};
#[cfg(any(test, feature = "inspection"))]
pub mod inspection;
#[cfg(test)]
mod test_context;

/// The implemented subset, not device or performance qualification.
pub fn capability_declaration() -> ai_game_core::capabilities::Declaration {
    ai_game_core::capabilities::Declaration {
        id: "server:storage",
        contract: 1,
        provider: "ai-game-storage",
        scope: "Versioned bounded save containers and ordered jobs; Context injects actual I/O",
        sdk: ai_game_core::capabilities::SdkAccess::EngineConsumed,
        requires: &[],
    }
}

/// Provider-selected storage addresses; never raw filesystem owners.
pub type Root<C> = <C as Context>::Root;
pub type OwnedRoot<C> = <C as Context>::OwnedRoot;

/// Borrow the selected provider address without cloning or resolving it.
pub fn as_root<C: Context>(root: &OwnedRoot<C>) -> &Root<C> {
    root
}
