pub fn observe_from_environment() -> Result<bool, String> {
    match std::env::var("AI_GAME_PLAYER_OBSERVE_UI_WORK")
        .ok()
        .as_deref()
    {
        None | Some("0") => Ok(false),
        Some("1") => Ok(true),
        _ => Err("NATIVE_UI_OBSERVATION_SELECTION".into()),
    }
}
