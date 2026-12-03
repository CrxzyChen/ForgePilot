pub mod candidate;
pub mod capture;
pub mod delivery;
pub mod jobs;
pub mod evolution;

fn diagnostic(error: ai_game_runtime::persistence::PersistenceError) -> String {
    use ai_game_runtime::persistence::PersistenceError;
    match error {
        PersistenceError::Format => "NATIVE_SAVE_FORMAT".into(),
        PersistenceError::Execution(error) => crate::execution_error::diagnostic(error),
        PersistenceError::Encoding(error) => error,
    }
}
