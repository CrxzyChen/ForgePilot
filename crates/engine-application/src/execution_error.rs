//! Stable native execution error mapping shared by session and storage boundaries.
#[allow(clippy::needless_pass_by_value)] // Direct map_err adapter for owned execution errors.
pub fn diagnostic(e: ai_game_runtime::native_execution::ExecutionError) -> String {
    match e.code {
        "NATIVE_PLAYER_INPUT_INVALID"
        | "NATIVE_SAVE_SESSION_CONFLICT"
        | "NATIVE_SAVE_DUPLICATE_COMPLETION" => e.code.into(),
        "NATIVE_PLAYER_INPUT_UNDECLARED" => format!("{}: {}", e.code, e.detail),
        _ => serde_json::to_string(&e).unwrap_or_else(|_| e.code.into()),
    }
}
