//! CPU text services. No UI model, OS, GPU, runtime or World dependency.
pub mod flow;
pub mod font;
pub mod legacy;
pub mod run;
pub mod project;
mod shaping;
mod project_flow;
#[cfg(test)] mod project_tests;
mod server;
pub use ai_game_core::text::{Glyph, MissingGlyph};
pub use server::{ENTRY_LIMIT, GlyphLease, PAYLOAD_LIMIT, Residency, TextServer, Work};
/// Connect a UI layout owner to these exact deterministic algorithms once at creation.
pub const fn metrics() -> ai_game_core::text::Metrics {
    ai_game_core::text::Metrics {
        context: None,
        prepare: flow::prepare,
        measure_height: flow::measure_height,
    }
}

/// Select the immutable measurement provider once per admitted document.
/// UI retains a failed selection until text measurement is required, preserving
/// the original opt-in flow failure timing without knowing available font IDs.
pub fn select_metrics(
    face: &str,
    reject_missing: bool,
) -> Result<ai_game_core::text::Metrics, String> {
    font::resolve_face(face, reject_missing)?;
    Ok(metrics())
}

/// The implemented subset, not device or performance qualification.
pub fn capability_declaration() -> ai_game_core::capabilities::Declaration {
    ai_game_core::capabilities::Declaration {
        id: "server:text-basic", contract: 1, provider: "ai-game-text",
        scope: "Bundled Noto Sans SC, current paragraph flow and bounded CPU glyph cache; no advanced shaping",
        sdk: ai_game_core::capabilities::SdkAccess::EngineConsumed,
        requires: &[],
    }
}

/// Explicit N12-04 contract; the original basic capability remains version 1.
pub fn project_capability_declaration() -> ai_game_core::capabilities::Declaration {
    ai_game_core::capabilities::Declaration {
        id: "server:text-project", contract: 1, provider: "ai-game-text",
        scope: "text-font-set/1 verified project fonts; explicit fallback, basic horizontal HarfRust OpenType shaping, Unicode Bidi, UTF-8 clusters and bounded CPU glyphs; catalog6/bundle4; no OS fallback, vertical/color text or device/performance qualification",
        sdk: ai_game_core::capabilities::SdkAccess::EngineConsumed, requires: &[],
    }
}
