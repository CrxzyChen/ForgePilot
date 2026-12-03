//! Explicit test drivers. No ordinary host access to Renderer state.
pub use crate::controller_gpu_diagnostics::tests::actual_resident_observation_preserves_vertices_work_and_held_cadence;
pub use crate::controller_upload_events::tests::controller_upload_actual_gpu_cold_hot_held_selected_failure_device_and_output_parity;
pub use crate::gpu_wgpu::render_pipeline::environment_visibility::tests::environment_visibility_versions_bounds_and_projection;

/// Unprepared rigid geometry for the upload observation fixture. The mobile
/// skin binding stays inside the rendering backend.
pub fn unprepared_rigid_caster<'a>(
    vertices: wgpu::BufferSlice<'a>,
    count: u32,
    material: &'a wgpu::BindGroup,
    instance: crate::gpu_wgpu::drawing::GpuMesh3D,
    double_sided: bool,
) -> crate::gpu_wgpu::render_pipeline::shadow_depth::Caster<'a> {
    crate::gpu_wgpu::render_pipeline::shadow_depth::Caster {
        first: 0,
        indices: None,
        skin: None,
        prepared_instance: None,
        vertices,
        count,
        material,
        instance,
        double_sided,
    }
}
pub mod backend {
    pub use crate::gpu_wgpu::{
        drawing, hdr_capture, mesh_resources, offscreen_query, offscreen_scene,
        offscreen_selection, offscreen_state, render_pipeline, renderer, resource_demand,
    };
}

pub fn raster_bytes(source: &crate::ui_raster_v2::Source) -> std::borrow::Cow<'_, [u8]> {
    source.rgba()
}

/// Backend access for the original cross-crate tests only; absent in ordinary builds.
pub mod modules {
    pub mod animation_draw { pub use crate::animation_draw::*; }
    pub mod animation_frame_skin { pub use crate::animation_frame_skin::*; }
    pub mod animation_gpu_batch { pub use crate::animation_gpu_batch::*; }
    pub mod animation_gpu_cache { pub use crate::animation_gpu_cache::*; }
    pub mod animation_node_draw { pub use crate::animation_node_draw::*; }
    pub mod animation_pipeline_prepare { pub use crate::animation_pipeline_prepare::*; }
    pub mod animation_skinning { pub use crate::animation_skinning::*; }
    pub mod controller_gpu_diagnostics { pub use crate::controller_gpu_diagnostics::*; }
    pub mod device_recovery { pub use crate::device_recovery::*; }
    pub mod instance_upload_batch { pub use crate::instance_upload_batch::*; }
    pub mod material_data_binding { pub use crate::material_data_binding::*; }
    pub mod native_controller_gpu { pub use crate::native_controller_gpu::*; }
    pub mod native_controller_presentation { pub use crate::native_controller_presentation::*; }
    pub mod native_controller_residency { pub use crate::native_controller_residency::*; }
    pub mod native_environment { pub use crate::native_environment::*; }
    pub mod native_material_images { pub use crate::native_material_images::*; }
    pub mod native_mesh_instances { pub use crate::native_mesh_instances::*; }
    pub mod native_primitive_instances { pub use crate::native_primitive_instances::*; }
    pub mod native_sprite_instances { pub use crate::native_sprite_instances::*; }
    pub mod render_resources { pub use crate::render_resources::*; }
    pub mod renderer_frame_targets { pub use crate::renderer_frame_targets::*; }
    pub mod renderer_gpu_diagnostics { pub use crate::renderer_gpu_diagnostics::*; }
    pub mod static_mesh_gpu { pub use crate::static_mesh_gpu::*; }
    pub mod ui_raster_v2 { pub use crate::ui_raster_v2::*; }
    pub mod window_gpu_profile { pub use crate::window_gpu_profile::*; }
}
