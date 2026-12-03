//! Rendering CPU content adapters; GPU bindings belong to render_resources.
pub mod animation_resource;
pub mod animation_selected_resources;
pub mod animation_snapshot;
pub mod cache_adapters;
pub mod image;
pub mod job_context;
pub mod light_probes;
pub mod mip;
pub mod mesh_lod_delivery;
pub mod reflection_probes;
pub mod static_glb;
pub mod static_texture_source;
pub mod texture_delivery;
pub type ReadLane<T> = ai_game_resources::read::ReadLane<T, job_context::ContentJobContext>;
#[cfg(test)]
mod model_cache_tests;
#[cfg(test)]
mod source_cache_tests;

mod owner;
pub use owner::CpuContent;
