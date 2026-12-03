//! Rendering domain algorithms and state, independent of live World and host ownership.
//! Owns Rendering content, scene state, GPU preparation and device-generation retirement.
#![forbid(unsafe_code)]
#[cfg(not(target_os = "wasi"))]
mod gpu_wgpu;
#[cfg(not(target_os = "wasi"))]
pub mod data;
#[cfg(not(target_os = "wasi"))]
pub mod material;
#[cfg(not(target_os = "wasi"))]
pub mod pipeline;
#[cfg(not(target_os = "wasi"))]
pub mod quality;
#[cfg(not(target_os = "wasi"))]
pub mod features;
#[cfg(not(target_os = "wasi"))]
pub mod residency;
#[cfg(not(target_os = "wasi"))]
pub mod selection;
#[cfg(not(target_os = "wasi"))]
pub mod shadow;
#[cfg(not(target_os = "wasi"))]
pub mod visibility;
mod waterline;
#[cfg(not(target_os = "wasi"))]
pub(crate) use gpu_wgpu::multisample::MultisampleTarget;
#[cfg(not(target_os = "wasi"))]
pub use gpu_wgpu::multisample::SAMPLE_COUNT;

#[cfg(not(target_os = "wasi"))]
pub mod affine_camera3d;
#[cfg(not(target_os = "wasi"))]
pub mod camera_surface;
#[cfg(not(target_os = "wasi"))]
pub mod animation_binding_cache;
#[cfg(not(target_os = "wasi"))]
pub mod animation_blend_tree;
#[cfg(not(target_os = "wasi"))]
pub mod animation_bone_lod;
#[cfg(not(target_os = "wasi"))]
pub mod animation_bone_lod_derive;
#[cfg(not(target_os = "wasi"))]
pub mod animation_bone_lod_quality;
#[cfg(not(target_os = "wasi"))]
pub mod animation_conservative_bounds;
#[cfg(not(target_os = "wasi"))]
pub mod animation_constraint_resource;
#[path = "gpu_wgpu/animation_draw.rs"]
#[cfg(not(target_os = "wasi"))]
pub(crate) mod animation_draw;
#[cfg(not(target_os = "wasi"))]
pub mod animation_event_resource;
#[cfg(not(target_os = "wasi"))]
pub mod animation_events;
#[cfg(not(target_os = "wasi"))]
pub mod animation_frame_batch;
#[cfg(not(target_os = "wasi"))]
pub mod animation_frame_binding;
#[cfg(not(target_os = "wasi"))]
pub mod animation_frame_hierarchy;
#[cfg(not(target_os = "wasi"))]
pub mod animation_frame_io;
#[cfg(not(target_os = "wasi"))]
pub mod animation_frame_playback;
#[path = "gpu_wgpu/animation_frame_skin.rs"]
#[cfg(not(target_os = "wasi"))]
pub(crate) mod animation_frame_skin;
#[path = "gpu_wgpu/animation_gpu_batch.rs"]
#[cfg(not(target_os = "wasi"))]
pub(crate) mod animation_gpu_batch;
#[path = "gpu_wgpu/animation_gpu_cache.rs"]
#[cfg(not(target_os = "wasi"))]
pub(crate) mod animation_gpu_cache;
#[cfg(not(target_os = "wasi"))]
pub mod animation_hierarchy;
#[cfg(not(target_os = "wasi"))]
pub mod animation_ik;
#[cfg(not(target_os = "wasi"))]
pub mod animation_instance;
#[cfg(not(target_os = "wasi"))]
pub mod animation_layer_instance;
#[cfg(not(target_os = "wasi"))]
pub mod animation_layer_resource;
#[cfg(not(target_os = "wasi"))]
pub mod animation_layer_root_motion;
#[cfg(not(target_os = "wasi"))]
pub mod animation_layer_stack;
#[cfg(not(target_os = "wasi"))]
pub mod animation_lod;
#[cfg(not(target_os = "wasi"))]
pub mod animation_machine;
#[cfg(not(target_os = "wasi"))]
pub mod animation_machine_resource;
#[cfg(not(target_os = "wasi"))]
pub mod animation_mesh;
#[cfg(not(target_os = "wasi"))]
pub mod animation_morph;
#[cfg(not(target_os = "wasi"))]
pub mod animation_morph_model;
#[cfg(not(target_os = "wasi"))]
pub mod animation_morph_resource;
#[cfg(not(target_os = "wasi"))]
pub mod animation_morph_retarget;
#[cfg(not(target_os = "wasi"))]
pub mod animation_morph_retarget_resource;
#[cfg(not(target_os = "wasi"))]
pub mod animation_node_capture;
#[path = "gpu_wgpu/animation_node_draw.rs"]
#[cfg(not(target_os = "wasi"))]
pub(crate) mod animation_node_draw;
#[cfg(not(target_os = "wasi"))]
pub mod animation_node_mesh;
#[path = "gpu_wgpu/animation_pipeline_prepare.rs"]
#[cfg(not(target_os = "wasi"))]
pub(crate) mod animation_pipeline_prepare;
#[cfg(not(target_os = "wasi"))]
pub mod animation_pose_layers;
#[cfg(not(target_os = "wasi"))]
pub mod animation_retarget;
#[cfg(not(target_os = "wasi"))]
pub mod animation_retarget_resource;
#[cfg(not(target_os = "wasi"))]
pub mod animation_root_motion;
#[cfg(not(target_os = "wasi"))]
pub mod animation_root_resource;
#[cfg(not(target_os = "wasi"))]
pub mod animation_sampling;
#[cfg(not(target_os = "wasi"))]
pub mod animation_selected_cadence;
#[path = "gpu_wgpu/animation_skinning.rs"]
#[cfg(not(target_os = "wasi"))]
pub(crate) mod animation_skinning;
#[cfg(not(target_os = "wasi"))]
pub mod animation_sockets;
#[cfg(not(target_os = "wasi"))]
pub mod content;
#[cfg(not(target_os = "wasi"))]
pub mod controller_frame;
#[path = "gpu_wgpu/controller_gpu_diagnostics.rs"]
#[cfg(not(target_os = "wasi"))]
pub(crate) mod controller_gpu_diagnostics;
#[path = "gpu_wgpu/controller_material_upload_tests.rs"]
#[cfg(test)]
#[cfg(not(target_os = "wasi"))]
pub mod controller_material_upload_tests;
#[cfg(not(target_os = "wasi"))]
pub mod controller_upload_events;
#[path = "gpu_wgpu/device_recovery.rs"]
#[cfg(not(target_os = "wasi"))]
pub(crate) mod device_recovery;
#[cfg(not(target_os = "wasi"))]
pub mod diagnostics;
#[cfg(not(target_os = "wasi"))]
pub mod draw_source;
#[cfg(not(target_os = "wasi"))]
pub mod frame_upload_events;
#[cfg(not(target_os = "wasi"))]
pub mod input_charge;
#[path = "gpu_wgpu/instance_upload_batch.rs"]
#[cfg(not(target_os = "wasi"))]
pub(crate) mod instance_upload_batch;
#[path = "gpu_wgpu/material_data_binding.rs"]
#[cfg(not(target_os = "wasi"))]
pub(crate) mod material_data_binding;
#[cfg(not(target_os = "wasi"))]
pub mod mesh_upload_events;
#[cfg(not(target_os = "wasi"))]
pub mod model_image_inspection;
#[cfg(not(target_os = "wasi"))]
pub mod native_camera3d_selected;
#[cfg(not(target_os = "wasi"))]
pub mod native_camera_exposure;
#[cfg(not(target_os = "wasi"))]
pub mod native_camera_imaging;
#[cfg(not(target_os = "wasi"))]
pub mod native_controller_attachments;
#[cfg(not(target_os = "wasi"))]
pub mod native_controller_bounds;
#[path = "gpu_wgpu/native_controller_gpu.rs"]
#[cfg(not(target_os = "wasi"))]
pub(crate) mod native_controller_gpu;
#[cfg(not(target_os = "wasi"))]
pub mod native_controller_palette;
#[path = "gpu_wgpu/native_controller_presentation.rs"]
#[cfg(not(target_os = "wasi"))]
pub(crate) mod native_controller_presentation;
#[cfg(not(target_os = "wasi"))]
pub mod native_controller_projection;
#[path = "gpu_wgpu/native_controller_residency.rs"]
#[cfg(not(target_os = "wasi"))]
pub(crate) mod native_controller_residency;
#[cfg(not(target_os = "wasi"))]
pub mod native_controller_resources;
#[cfg(not(target_os = "wasi"))]
pub mod native_day_night;
#[cfg(not(target_os = "wasi"))]
pub mod native_directional_lights;
#[path = "gpu_wgpu/native_environment.rs"]
#[cfg(not(target_os = "wasi"))]
pub(crate) mod native_environment;
#[cfg(not(target_os = "wasi"))]
pub mod native_environment_visibility;
#[cfg(not(target_os = "wasi"))]
pub mod native_gpu_candidate_deadline;
#[cfg(not(target_os = "wasi"))]
pub mod native_light_probes;
#[path = "gpu_wgpu/native_material_images.rs"]
#[cfg(not(target_os = "wasi"))]
pub(crate) mod native_material_images;
#[cfg(not(target_os = "wasi"))]
pub mod native_material_selected;
#[cfg(not(target_os = "wasi"))]
pub mod native_mesh_instance_work;
#[path = "gpu_wgpu/native_mesh_instances.rs"]
#[cfg(not(target_os = "wasi"))]
pub(crate) mod native_mesh_instances;
#[cfg(not(target_os = "wasi"))]
pub mod native_mesh_lod;
#[cfg(not(target_os = "wasi"))]
pub mod native_mesh_parse_cache;
#[cfg(not(target_os = "wasi"))]
pub mod native_point_lights;
#[path = "gpu_wgpu/native_primitive_instances.rs"]
#[cfg(not(target_os = "wasi"))]
pub(crate) mod native_primitive_instances;
#[cfg(not(target_os = "wasi"))]
pub mod native_reflection_probes;
#[cfg(not(target_os = "wasi"))]
pub mod native_render_lighting;
#[cfg(not(target_os = "wasi"))]
pub mod native_resources;
pub mod native_shapes_selected;
#[cfg(not(target_os = "wasi"))]
pub mod native_spatial_lighting;
#[path = "gpu_wgpu/native_sprite_instances.rs"]
#[cfg(not(target_os = "wasi"))]
pub(crate) mod native_sprite_instances;
#[cfg(not(target_os = "wasi"))]
pub mod native_weather;

#[path = "gpu_wgpu/render_resources/mod.rs"]
#[cfg(not(target_os = "wasi"))]
pub(crate) mod render_resources;
#[cfg(not(target_os = "wasi"))]
pub mod render_timeline;
#[cfg(not(target_os = "wasi"))]
pub mod renderer_diagnostics;
#[path = "gpu_wgpu/renderer_frame_targets.rs"]
#[cfg(not(target_os = "wasi"))]
pub(crate) mod renderer_frame_targets;
#[path = "gpu_wgpu/renderer_gpu_diagnostics.rs"]
#[cfg(not(target_os = "wasi"))]
pub(crate) mod renderer_gpu_diagnostics;
#[cfg(not(target_os = "wasi"))]
pub mod resource_budget;
#[cfg(not(target_os = "wasi"))]
use ai_game_resources::resource_decode_cost;
#[cfg(not(target_os = "wasi"))]
use ai_game_resources::resource_decode_live;
#[cfg(not(target_os = "wasi"))]
pub mod sprite_upload_events;
#[path = "gpu_wgpu/static_mesh_gpu.rs"]
#[cfg(not(target_os = "wasi"))]
pub(crate) mod static_mesh_gpu;
#[cfg(not(target_os = "wasi"))]
pub mod static_upload_events;
#[path = "gpu_wgpu/ui_raster_v2.rs"]
#[cfg(not(target_os = "wasi"))]
pub(crate) mod ui_raster_v2;
#[path = "gpu_wgpu/glyph_atlas.rs"]
#[cfg(not(target_os = "wasi"))]
pub(crate) mod glyph_atlas;

#[cfg(test)]
#[path = "gpu_wgpu/glyph_atlas_pixel_tests.rs"]
#[cfg(not(target_os = "wasi"))]
mod glyph_atlas_pixel_tests;
#[path = "text/legacy_draw.rs"]
#[cfg(not(target_os = "wasi"))]
pub mod unicode_text;
#[cfg(not(target_os = "wasi"))]
pub mod visual;
#[path = "gpu_wgpu/window_gpu_profile.rs"]
#[cfg(not(target_os = "wasi"))]
pub(crate) mod window_gpu_profile;

#[cfg(not(target_os = "wasi"))]
use bytemuck::{Pod, Zeroable};
#[cfg(not(target_os = "wasi"))]
pub use content::{
    animation_resource, animation_selected_resources, animation_snapshot, static_glb,
    static_texture_source,
};
#[cfg(not(target_os = "wasi"))]
use glam::{Mat4, Quat, Vec3};
#[cfg(not(target_os = "wasi"))]
pub use gpu_wgpu::offscreen_scene::OffscreenScene;
#[cfg(not(target_os = "wasi"))]
pub use gpu_wgpu::renderer::Renderer;
#[cfg(not(target_os = "wasi"))]
use image::{ImageBuffer, Rgba, RgbaImage};
#[cfg(not(target_os = "wasi"))]
use serde::{Deserialize, Serialize};
#[cfg(not(target_os = "wasi"))]
use serde_json::{Value, json};
#[cfg(not(target_os = "wasi"))]
use std::{
    borrow::Cow,
    collections::{BTreeMap, BTreeSet},
    env, fs,
    mem::size_of,
    path::{Path, PathBuf},
    sync::Arc,
    time::{Duration, Instant},
};

#[path = "gpu_wgpu/service.rs"]
#[cfg(not(target_os = "wasi"))]
pub mod service;
#[cfg(not(target_os = "wasi"))]
mod surface_lifetime;
#[cfg(not(target_os = "wasi"))]
pub mod scene_entry;
#[cfg(not(target_os = "wasi"))]
pub use service::{RenderingServer, RenderingSettings};

#[cfg(feature = "inspection")]
pub mod inspection;

#[cfg(test)]
#[path = "gpu_wgpu/tests/animation_elbow_test.rs"]
#[cfg(not(target_os = "wasi"))]
mod animation_elbow_test;

#[cfg(test)]
#[path = "gpu_wgpu/tests/animation_lifecycle_test.rs"]
#[cfg(not(target_os = "wasi"))]
mod animation_lifecycle_test;

#[cfg(test)]
#[path = "gpu_wgpu/tests/animation_node_residency_test.rs"]
#[cfg(not(target_os = "wasi"))]
mod animation_node_residency_test;

#[cfg(test)]
#[path = "gpu_wgpu/tests/animation_nonblocking_test.rs"]
#[cfg(not(target_os = "wasi"))]
mod animation_nonblocking_test;

#[cfg(test)]
#[path = "gpu_wgpu/tests/animation_readiness_tests.rs"]
#[cfg(not(target_os = "wasi"))]
mod animation_readiness_tests;

#[cfg(test)]
#[path = "gpu_wgpu/tests/animation_render_identity_test.rs"]
#[cfg(not(target_os = "wasi"))]
mod animation_render_identity_test;

#[cfg(test)]
#[path = "gpu_wgpu/tests/animation_revision_test.rs"]
#[cfg(not(target_os = "wasi"))]
mod animation_revision_test;

#[cfg(test)]
#[path = "gpu_wgpu/tests/animation_selected_residency_test.rs"]
#[cfg(not(target_os = "wasi"))]
mod animation_selected_residency_test;

#[cfg(test)]
#[path = "gpu_wgpu/tests/material_graph_gpu_tests.rs"]
#[cfg(not(target_os = "wasi"))]
mod material_graph_gpu_tests;

#[cfg(test)]
#[path = "gpu_wgpu/tests/multisample_tests.rs"]
#[cfg(not(target_os = "wasi"))]
mod multisample_tests;

#[cfg(test)]
#[path = "gpu_wgpu/tests/native_render_lighting_gpu_test.rs"]
#[cfg(not(target_os = "wasi"))]
mod native_render_lighting_gpu_test;

#[cfg(test)]
#[path = "gpu_wgpu/tests/native_sprite_gpu_tests.rs"]
#[cfg(not(target_os = "wasi"))]
mod native_sprite_gpu_tests;

#[cfg(test)]
#[path = "gpu_wgpu/tests/renderer_gpu_shadow_tests.rs"]
#[cfg(not(target_os = "wasi"))]
mod renderer_gpu_shadow_tests;

#[cfg(test)]
#[path = "gpu_wgpu/tests/static_resource_tests.rs"]
#[cfg(not(target_os = "wasi"))]
mod static_resource_tests;

#[cfg(test)]
#[path = "gpu_wgpu/tests/static_texture_async_tests.rs"]
#[cfg(not(target_os = "wasi"))]
mod static_texture_async_tests;

#[cfg(test)]
#[path = "gpu_wgpu/tests/sprite_resource_budget_tests.rs"]
#[cfg(not(target_os = "wasi"))]
mod sprite_resource_budget_tests;

#[cfg(test)]
#[path = "gpu_wgpu/tests/water_material_gpu_tests.rs"]
#[cfg(not(target_os = "wasi"))]
mod water_material_gpu_tests;

#[cfg(not(target_os = "wasi"))]
pub mod draw_types;

#[cfg(test)]
#[path = "gpu_wgpu/tests/native_sprite_restore_gpu_tests.rs"]
#[cfg(not(target_os = "wasi"))]
mod native_sprite_restore_gpu_tests;

#[cfg(not(target_os = "wasi"))]
pub fn feature_capability_declaration() -> ai_game_core::capabilities::Declaration {
    ai_game_core::capabilities::Declaration {id:"server:rendering-features",contract:1,provider:"ai-game-rendering",scope:"Explicit base/enhanced native rendering profiles, bounded automatic exposure/spatial lighting, declared fallback only; no backend/device/performance qualification",sdk:ai_game_core::capabilities::SdkAccess::EngineConsumed,requires:&[("server:rendering-basic",1)]}
}
#[cfg(not(target_os = "wasi"))]
pub fn post_capability_declaration() -> ai_game_core::capabilities::Declaration {
    ai_game_core::capabilities::Declaration {id:"server:advanced-imaging",contract:1,provider:"ai-game-rendering",scope:"Explicit rendering-features/2 bounded opaque screen reflections and HDR Bloom; effective adapter selection required; no full GI, performance or device qualification",sdk:ai_game_core::capabilities::SdkAccess::EngineConsumed,requires:&[("server:rendering-features",1)]}
}
#[cfg(not(target_os = "wasi"))]
pub fn mobile3d_capability_declaration() -> ai_game_core::capabilities::Declaration {
    ai_game_core::capabilities::Declaration {id:"server:rendering-mobile3d",contract:1,provider:"ai-game-rendering",scope:"Explicit rendering-mobile3d/1 opaque textured meshes, depth, directional light and screen UI. rendering-mobile3d/2 also supports selected skeletal clips with a vertex uniform palette. rendering-mobile3d/3 also admits camera-selected static mesh LOD. Version 4 adds dynamic sky, visual weather and wind-driven opaque ocean surfaces. Actual adapter admission required",sdk:ai_game_core::capabilities::SdkAccess::EngineConsumed,requires:&[("server:rendering-basic",1)]}
}

#[cfg(not(target_os = "wasi"))]
pub fn mobile2d_capability_declaration() -> ai_game_core::capabilities::Declaration {
    ai_game_core::capabilities::Declaration {id:"server:rendering-mobile2d",contract:1,provider:"ai-game-rendering",scope:"Explicit rendering-mobile2d/1 canvas, UI and text; rejects 3D content; actual adapter admission required; no device or performance qualification",sdk:ai_game_core::capabilities::SdkAccess::EngineConsumed,requires:&[("server:rendering-basic",1)]}
}
/// The implemented subset, not device or performance qualification.
#[cfg(not(target_os = "wasi"))]
pub fn capability_declaration() -> ai_game_core::capabilities::Declaration {
    ai_game_core::capabilities::Declaration {
        id: "server:rendering-basic", contract: 1, provider: "ai-game-rendering",
        scope: "Existing selected rendering contracts; not every effect or hardware feature",
        sdk: ai_game_core::capabilities::SdkAccess::EngineConsumed,
        requires: &[("platform:graphics-port", 1)],
    }
}

#[cfg(feature = "browser")]
pub mod browser;
