//! Optional cold diagnostics. Host selects observations and supplies OS clocks.
pub mod save;
pub mod restore;
pub struct Ports {
    pub cpu: fn() -> Option<u64>, pub cycles: fn() -> Option<u64>,
    pub save_enabled: fn() -> bool, pub restore_enabled: fn() -> bool,
}
static PORTS: std::sync::OnceLock<Ports> = std::sync::OnceLock::new();
static DISABLED: Ports = Ports { cpu: || None, cycles: || None,
    save_enabled: || false, restore_enabled: || false };
pub fn install(ports: Ports) { let _ = PORTS.set(ports); }
fn ports() -> &'static Ports { PORTS.get().unwrap_or(&DISABLED) }
