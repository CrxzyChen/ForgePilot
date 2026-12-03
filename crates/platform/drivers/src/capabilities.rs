//! Facts about implemented native ports. No project or domain policy.
use ai_game_core::capabilities::{Declaration, SdkAccess};
use ai_game_platform_api::capabilities::{CapabilityProvider, Snapshot};

pub struct NativeCapabilities;
impl CapabilityProvider for NativeCapabilities {
    fn snapshot(&self) -> Snapshot {
        let port = |id, scope| Declaration {
            id,
            contract: 1,
            provider: "ai-game-platform-drivers",
            scope,
            sdk: SdkAccess::EngineConsumed,
            requires: &[],
        };
        Snapshot {
            platform: format!("{}-{}", std::env::consts::OS, std::env::consts::ARCH),
            backend: format!(
                "compiled-wgpu-mask:{}",
                wgpu::Instance::enabled_backend_features().bits()
            ),
            device_observation: "NOT_PROBED".into(),
            ports: vec![
                port("platform:accessibility", "accessibility-tree/1 desktop AccessKit bridge; presented semantic nodes, bounded actions and language metadata; no TTS/reader/device matrix qualification"),
                port("platform:camera-input", "camera-port/1 Windows Media Foundation, single expiring Host-authorized RGBA input; no recording/guest/device qualification"),
                port("platform:audio-input", "Explicit host consent, bounded 64 native input endpoints and raw PCM stream; no recording or privacy/device qualification"),
                port("platform:mobile-host", "mobile-host/1 single native window, private package/storage roots, bounded IME and OS lifecycle ingress; no physical or distribution qualification"),
                port("platform:network-tcp", "Bounded native TCP byte worker for explicit trusted local/LAN endpoints; no DNS/TLS or public deployment qualification"),
                port(
                    "platform:files-native",
                    "Opaque native byte streams and leases; executable/data paths; read-only package projection; access/atomic errors remain runtime results",
                ),
                port(
                    "platform:window-input",
                    "winit keyboard/pointer/Unicode plus device-input/1 touch; XInput gamepads on Windows; actual attached devices and physical qualification separate",
                ),
                port("platform:window-management", "window-port/1 monitor identity and DPI generation; desktop multi-window; capture may return unsupported/unavailable; no physical display qualification"),
                port("platform:clipboard", if cfg!(target_os="windows") {"Bounded native Unicode clipboard/1; contention and size errors explicit"} else {"Clipboard operation returns Unsupported on this backend; no clipboard delivery qualification"}),
                port("platform:text-input", if crate::mobile::supported() {"mobile-host/1 basic preedit/commit/backspace and virtual keyboard; OS chooses candidate placement; no surrounding-text API, SDK text widget or physical IME qualification"} else {"window-input/2 Unicode/IME, logical candidate rectangle; internal text session/1; OS backend may report unsupported; no SDK text widget or physical IME qualification"}),
                port("platform:gamepad-input", "device-input/1 XInput slots/connection generations/raw buttons and axes/bounded rumble; empty enumeration is unavailable; physical hardware NOT_QUALIFIED"),
                port("platform:touch-input", if crate::mobile::supported() {"device-input/1 bounded touch and basic IME/virtual keyboard; no SDK text widget or physical qualification"} else {"device-input/1 winit physical touch events; bounded per-window device identities; actual touch hardware NOT_PROBED; virtual keyboard Unsupported"}),
                port(
                    "platform:graphics-port",
                    "Compiled wgpu port; does not prove adapter/surface availability",
                ),
                port(
                    "platform:audio-output-port",
                    "Native output stream port; no endpoint, audibility or capture qualification",
                ),
            ].into_iter().filter(|p| match p.id {
                "platform:accessibility" => crate::accessibility::supported(),
                "platform:camera-input" => crate::camera::supported(),
                "platform:audio-input" => cfg!(any(target_os="windows",target_os="linux",target_os="macos")),
                "platform:clipboard" => crate::window::ports::capabilities().clipboard,
                "platform:gamepad-input" => crate::input::supported(),
                "platform:text-input" => crate::window::ports::capabilities().ime,
                "platform:window-management" => crate::window::ports::capabilities().multi_window,
                "platform:mobile-host" => crate::mobile::supported(),
                "platform:network-tcp" => !crate::mobile::supported(),
                _ => true,
            }).collect(),
        }
    }
}

impl crate::graphics::Graphics {
    /// Current device facts; never a promise about another generation or target.
    pub fn capability_snapshot(&self) -> Snapshot {
        let mut snapshot = NativeCapabilities.snapshot();
        snapshot.backend = format!("{:?}", self.adapter_info.backend);
        snapshot.device_observation = format!("OPENED:generation:{}", self.device_generation);
        snapshot
    }
}
