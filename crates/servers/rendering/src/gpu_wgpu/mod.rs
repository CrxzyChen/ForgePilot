//! Concrete Rendering GPU implementation. Platform owns device execution.
pub mod drawing;
pub(crate) mod media;
#[cfg(test)] mod media_tests;
pub(crate) mod feature_guard;
pub mod hdr_capture;
pub mod mesh_resources;
pub(super) mod multisample;
pub mod offscreen_query;
pub mod offscreen_scene;
pub mod offscreen_selection;
pub mod offscreen_state;
pub mod render_pipeline;
pub(crate) mod ray_scene;
mod entry_loading;
mod ground_visibility;
mod cluster_visibility;
mod mobile_gpu_trace;
#[cfg(any(target_os="android",test))]
mod mobile_residency;
pub mod renderer;
#[cfg(target_os="android")]
mod startup_region;
pub(crate) mod scene_pipeline_slot;
pub mod resource_demand;

#[cfg(test)]
mod mobile2d_tests;
#[cfg(test)]
mod mobile3d_tests;
