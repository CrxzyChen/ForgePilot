//! CPU audio domain and playback owner; no World, Runtime or Host dependency.
mod backend;
pub mod buses;
mod effects;
mod advanced;
pub mod input;
mod graph;
mod catalog;
pub mod context;
pub mod decode;
pub mod device;
pub mod device_port;
pub mod ledger;
pub mod master;
pub mod observation;
pub mod output;
pub mod residency;
pub mod source;
pub mod state;
pub mod state_v2;
pub mod voices;
pub mod wave;
pub use output::AudioServer;
pub mod stream;

/// The implemented subset, not device or performance qualification.
pub fn capability_declaration() -> ai_game_core::capabilities::Declaration {
    ai_game_core::capabilities::Declaration {
        id: "server:audio-mixing", contract: 1, provider: "ai-game-audio",
        scope: "Current PCM decode/mixing and volume buses; endpoint opening is separate, no DSP graph",
        sdk: ai_game_core::capabilities::SdkAccess::Exposed,
        requires: &[],
    }
}

pub fn routing_capability_declaration() -> ai_game_core::capabilities::Declaration {
    ai_game_core::capabilities::Declaration {
        id:"server:audio-routing",contract:1,provider:"ai-game-audio",
        scope:"Explicit controls/3: 32 acyclic buses, single post-fader send, one-pole low-pass, mute/solo/bypass and equal-power stereo; 128 voices. No HRTF, listening or device qualification",
        sdk:ai_game_core::capabilities::SdkAccess::Exposed,requires:&[("server:audio-mixing",1)],
    }
}

pub fn advanced_capability_declaration() -> ai_game_core::capabilities::Declaration {
    ai_game_core::capabilities::Declaration {
        id:"server:audio-advanced",contract:1,provider:"ai-game-audio",
        scope:"Explicit controls/4 compact-room-binaural/1: fixed master room/compressor and analytic binaural stereo; no measured HRTF, surround, performance or listening qualification",
        sdk:ai_game_core::capabilities::SdkAccess::Exposed,
        requires:&[("server:audio-routing",1),("platform:audio-output-port",1)],
    }
}
pub fn input_capability_declaration() -> ai_game_core::capabilities::Declaration {
    ai_game_core::capabilities::Declaration {
        id:"server:audio-input",contract:1,provider:"ai-game-audio",
        scope:"Host-only explicit consent: one bounded CPU recording, cancellation and PCM16 WAV; no guest SDK, automatic persistence/network, mobile/Web privacy or endpoint qualification",
        sdk:ai_game_core::capabilities::SdkAccess::EngineConsumed,
        requires:&[("platform:audio-input",1)],
    }
}
