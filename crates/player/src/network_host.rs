//! Explicit host launch injection. Never exposed to project scripts or package contents.
pub(crate) fn attach(player: &mut crate::ExecutionOwner) -> Result<(), String> {
    if !player.selected_network() {
        return Ok(());
    }
    let raw = std::env::var("AI_GAME_NETWORK_SESSION").map_err(|_| "NETWORK_HOST_REQUIRED")?;
    if raw.len() > 1024 {
        return Err("NETWORK_CONFIGURATION_LIMIT".into());
    }
    let config: ai_game_application::network::Configuration =
        serde_json::from_str(&raw).map_err(|_| "NETWORK_CONFIGURATION")?;
    config.validate()?;
    let mode = match config.role {
        ai_game_core::network::Role::Authority => ai_game_platform_drivers::network::Mode::Listen,
        ai_game_core::network::Role::Client => ai_game_platform_drivers::network::Mode::Connect,
    };
    let port = ai_game_platform_drivers::network::TcpPort::open(&config.endpoint, mode)?;
    player.attach_network(config, Box::new(port))
}
