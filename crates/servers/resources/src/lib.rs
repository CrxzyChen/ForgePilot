//! CPU resources: bounded work and immutable content leases, independent of devices.
pub mod catalog;
pub mod bytes;
pub mod context;
pub mod identity;
pub mod model_cache;
pub mod pool;
pub mod read;
pub mod resource_decode_cost;
pub mod resource_decode_live;
pub mod source;
pub mod source_cache;

/// The implemented subset, not device or performance qualification.
pub fn capability_declaration() -> ai_game_core::capabilities::Declaration {
    ai_game_core::capabilities::Declaration {
        id: "server:cpu-resources",
        contract: 1,
        provider: "ai-game-resources",
        scope: "Bounded CPU leases, provider reads/cancellation and content identity; no GPU or persistence owner",
        sdk: ai_game_core::capabilities::SdkAccess::EngineConsumed,
        requires: &[],
    }
}
