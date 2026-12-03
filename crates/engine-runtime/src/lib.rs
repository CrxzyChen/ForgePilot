//! Game SDK execution implementation: resident Rust worlds and scoped QuickJS callbacks.
//! Public SDK source contract is installed by Studio; native_* modules are internal implementation names.
use ai_game_world::native_components;
pub mod native_execution;
pub(crate) mod systems;
pub mod admission;
pub mod capabilities;
use ai_game_world::native_schema;
pub mod native_input_schema;
pub mod native_session;
pub mod execution;
pub mod behavior;
pub mod scene;
pub mod persistence;
pub mod host_schedule;
pub mod commit;
use ai_game_world::native_object_graph;
use ai_game_world::native_spatial;

#[cfg(test)]
mod retained_world_tests;


pub mod input;
pub mod network;
pub mod script_debug;
#[cfg(test)]
mod script_debug_tests;
#[cfg(test)]
mod script_debug_progress_tests;
#[cfg(test)]
mod script_debug_world_tests;
