use ai_game_runtime::persistence::RestorePoint;
use std::sync::Arc;
const LIMIT: usize = ai_game_presentation::budget::OUTPUT_BYTES;
use ai_game_application::source::restored::*;
use ai_game_application::source::*;
use serde_json::{Value,json};
#[path = "native_player_restore_preparation_test.rs"]
pub(crate) mod tests;
