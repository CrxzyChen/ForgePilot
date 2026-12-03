//! Animation Server: domain algorithms/state; ECS and authoritative scheduling belong to Runtime Systems.
//! Engine-internal animation math over semantic, admitted values.
//! This Rust API is not the public game SDK or a project capability declaration.
//! Hosts own resource admission, transactions, budgets and event dispatch.
pub mod animation_sampling;
pub mod animation_hierarchy;
pub mod animation_instance;
pub mod animation_pose_layers;
pub mod animation_blend_tree;
pub mod controller_events;
pub mod locomotion_controller;
pub mod controller_time;
pub mod motion_controller;
pub mod controller_pose;
pub mod animation_ik;
pub mod animation_retarget;
pub mod controller_constraints;
pub mod animation_morph;

/// The implemented subset, not device or performance qualification.
pub fn capability_declaration() -> ai_game_core::capabilities::Declaration {
    ai_game_core::capabilities::Declaration {
        id: "server:animation", contract: 1, provider: "ai-game-animation",
        scope: "Existing deterministic animation evaluation; source-selected clock/controller contracts remain mandatory",
        sdk: ai_game_core::capabilities::SdkAccess::Exposed,
        requires: &[],
    }
}
