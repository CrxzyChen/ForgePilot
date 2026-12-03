//! Bind optional observations without giving Presentation a Host or device handle.
pub(crate) fn install() {
    ai_game_application::observation::install(ai_game_application::observation::Ports { cpu: ai_game_platform_wait::current_thread_cpu_time_ns, cycles: ai_game_platform_wait::current_thread_cycles, save_enabled, restore_enabled });
    ai_game_presentation::observation::install(ai_game_presentation::observation::Ports {
        cycles: ai_game_platform_wait::current_thread_cycles,
        begin: crate::game_host_profile::presentation_begin,
        end: crate::game_host_profile::presentation_end,
        restore_active: ai_game_application::observation::restore::active,
        restore_mark: ai_game_application::observation::restore::mark,
        restore_visual: ai_game_application::observation::restore::visual_details,
    });
}

fn save_enabled() -> bool {
    static ENABLED: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    *ENABLED.get_or_init(|| std::env::var("AI_GAME_SAVE_PROFILE").as_deref() == Ok("1"))
}

fn restore_enabled() -> bool {
    static ENABLED: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    *ENABLED.get_or_init(|| std::env::var("AI_GAME_RESTORE_PROFILE").as_deref() == Ok("1"))
}
