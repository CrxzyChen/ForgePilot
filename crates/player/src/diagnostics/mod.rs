//! Explicit offline tools and bounded observation; no alternate ordinary runtime.
pub(crate) mod commands;
use ai_game_rendering::diagnostics::environment;
mod light_probes;
pub(crate) mod package;

use ai_game_rendering::diagnostics::reflection_probes;
mod scene_preview;
mod scene_source;
pub(crate) use ai_game_rendering::diagnostics::snapshot;

pub(crate) mod execution;
