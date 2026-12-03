//! Cold job context and filesystem capability are supplied by composition.
use ai_game_resources::context::JobContext;
pub trait AudioContext: JobContext {
    type Files: ai_game_platform_api::files::Files<Path = std::path::Path, PathBuf = std::path::PathBuf>;
}
#[cfg(test)]
#[path = "test_context.rs"]
mod testing;
#[cfg(test)]
pub use testing::TestContext;
