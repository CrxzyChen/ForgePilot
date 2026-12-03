// Shared Player composition, compiled by desktop bin and mobile library.
mod entry;
mod host;
use host::GameHost;
mod bootstrap;
mod diagnostics;
#[cfg(test)]
mod legacy_scene_oracle;
mod package;
use ai_game_rendering::affine_camera3d;
use ai_game_rendering::animation_binding_cache;
use ai_game_rendering::animation_blend_tree;
use ai_game_rendering::animation_bone_lod;
use ai_game_rendering::animation_bone_lod_derive;
use ai_game_rendering::animation_bone_lod_quality;
use ai_game_rendering::animation_conservative_bounds;
use ai_game_rendering::animation_constraint_resource;
#[cfg(test)]
use ai_game_rendering::inspection::modules::animation_draw;
#[cfg(test)]
use legacy_scene_oracle::{scene_camera, scene_primitives};

use ai_game_rendering::animation_event_resource;
use ai_game_rendering::animation_events;
use ai_game_rendering::animation_frame_batch;
use ai_game_rendering::animation_frame_binding;
use ai_game_rendering::animation_frame_hierarchy;
use ai_game_rendering::animation_frame_io;
use ai_game_rendering::animation_frame_playback;
use ai_game_rendering::animation_hierarchy;
use ai_game_rendering::animation_ik;
use ai_game_rendering::animation_instance;
use ai_game_rendering::animation_layer_instance;
use ai_game_rendering::animation_layer_resource;
use ai_game_rendering::animation_layer_root_motion;
use ai_game_rendering::animation_layer_stack;
#[cfg(test)]
use ai_game_rendering::inspection::modules::animation_frame_skin;
#[cfg(test)]
use ai_game_rendering::inspection::modules::animation_gpu_batch;
#[cfg(test)]
use ai_game_rendering::inspection::modules::animation_gpu_cache;

use ai_game_rendering::animation_lod;
use ai_game_rendering::animation_machine;
use ai_game_rendering::animation_machine_resource;
use ai_game_rendering::animation_mesh;
use ai_game_rendering::animation_morph;
use ai_game_rendering::animation_morph_model;
use ai_game_rendering::animation_morph_resource;
use ai_game_rendering::animation_morph_retarget;
use ai_game_rendering::animation_morph_retarget_resource;
use ai_game_rendering::animation_node_capture;
use ai_game_rendering::animation_node_mesh;
#[cfg(test)]
use ai_game_rendering::inspection::modules::animation_node_draw;

use ai_game_rendering::animation_pose_layers;
#[cfg(test)]
use ai_game_rendering::inspection::modules::animation_pipeline_prepare;

use crate::content::animation_resource;
use ai_game_rendering::animation_retarget;
use ai_game_rendering::animation_retarget_resource;

use ai_game_rendering::animation_root_motion;
use ai_game_rendering::animation_root_resource;
use ai_game_rendering::animation_sampling;
use ai_game_rendering::animation_selected_cadence;

use crate::content::animation_selected_resources;
use crate::content::animation_snapshot;
#[cfg(test)]
use ai_game_rendering::inspection::modules::animation_skinning;
#[cfg(test)]
#[path = "test_support/animation_socket_resource.rs"]
mod animation_socket_resource;
use ai_game_rendering::animation_sockets;
mod audio;
mod media_session;
mod accessibility_host;
use ai_game_audio;
use ai_game_audio::decode as audio_inspection;
use ai_game_audio::master as audio_master;
mod commit_ledger;
mod commit_profile;
mod complete_frame_profile;
#[cfg(test)]
use ai_game_rendering::inspection::modules::controller_gpu_diagnostics;

use ai_game_rendering::controller_upload_events;
#[cfg(test)]
use ai_game_rendering::inspection::modules::device_recovery;
mod frame_profile_retirement;
use ai_game_rendering::frame_upload_events;
#[cfg(test)]
mod frame_upload_tests;
#[cfg(test)]
use ai_game_rendering::inspection::modules::instance_upload_batch;
#[cfg(test)]
use ai_game_rendering::inspection::modules::material_data_binding;

use ai_game_rendering::mesh_upload_events;
use ai_game_rendering::model_image_inspection;

use ai_game_presentation::projection::animation as animation_projection;
#[cfg(test)]
mod native_animation_projection_test;
use ai_game_rendering::native_camera_exposure;
use ai_game_rendering::native_camera_imaging;
use ai_game_rendering::native_camera3d_selected;
use ai_game_rendering::native_controller_attachments;
use ai_game_rendering::native_controller_bounds;
mod native_controller_delivery_probe;
#[cfg(test)]
use ai_game_rendering::inspection::modules::native_controller_gpu;
mod native_controller_lifecycle_probe;
#[cfg(test)]
use ai_game_rendering::inspection::modules::native_controller_presentation;
#[cfg(test)]
use ai_game_rendering::inspection::modules::native_controller_residency;
use ai_game_rendering::native_controller_palette;
use ai_game_rendering::native_controller_projection;
mod native_controller_residency_probe;
#[cfg(test)]
use ai_game_rendering::inspection::modules::native_environment;
use ai_game_rendering::native_controller_resources;
use ai_game_rendering::native_day_night;
use ai_game_rendering::native_directional_lights;
use ai_game_rendering::native_environment_visibility;
mod native_gpu_candidate_deadline;
#[cfg(test)]
use ai_game_rendering::inspection::modules::native_material_images;
#[cfg(test)]
use ai_game_rendering::inspection::modules::native_mesh_instances;
#[cfg(test)]
use ai_game_rendering::inspection::modules::native_primitive_instances;
use ai_game_rendering::native_light_probes;
use ai_game_rendering::native_material_selected;
use ai_game_rendering::native_mesh_instance_work;
use ai_game_rendering::native_mesh_lod;
use ai_game_rendering::native_point_lights;
use ai_game_rendering::native_reflection_probes;
use ai_game_rendering::native_render_lighting;

use ai_game_rendering::native_shapes_selected;
use ai_game_rendering::native_spatial_lighting;

#[cfg(test)]
use ai_game_rendering::inspection::modules::native_sprite_instances;

use ai_game_presentation::projection::sprites as sprite_projection;
use ai_game_presentation::ui::context as ui_context;
use ai_game_presentation::ui::styled as ui_styled;
mod native_ui_window_v2_probe;
use ai_game_rendering::native_weather;
mod player_control_stdio;
#[cfg(test)]
use ai_game_rendering::inspection::modules::renderer_frame_targets;
#[cfg(test)]
use ai_game_rendering::inspection::modules::renderer_gpu_diagnostics;
use ai_game_rendering::renderer_diagnostics;

use ai_game_resources::resource_decode_cost;
use ai_game_resources::resource_decode_live;
mod resource_decode_stdio;
use ai_game_rendering::content;
#[cfg(test)]
use ai_game_rendering::inspection::modules::render_resources;

use ai_game_rendering::sprite_upload_events;
use ai_game_rendering::static_upload_events;
mod persistence;
#[cfg(test)]
use ai_game_rendering::inspection::modules::ui_raster_v2;
mod ui_raster_v2_probe;

mod worker_cost_profile;

mod native_audio_lane;

mod native_audio_stdio;

mod native_audio_probe_owner;

mod native_audio_device_v2_probe;

mod native_audio_cursor_trace;

#[cfg(test)]
mod native_audio_projection_tests;

#[cfg(test)]
mod native_audio_v2_tests;
mod native_audio_validation;

use ai_game_interaction::audit as native_input_audit;
use ai_game_presentation::projection::camera2d;
mod native_host_observation;

#[path = "host/dispatch.rs"]
mod dispatch_host;
mod native_host_wait;
mod native_input_replay;

mod commit_admission;
use ai_game_presentation::budget as delivery_budget;
use ai_game_presentation::identity as commit_identity;
mod native_game_host;
use ai_game_rendering::native_mesh_parse_cache;
#[path = "host/persistence.rs"]
mod native_persistence_window;
use ai_game_presentation::projection::packet as projection_packet;

use ai_game_presentation;
#[cfg(test)]
mod read_model_grouped_tests;
#[cfg(test)]
mod ui_projection_tests;
use ai_game_presentation::projection;

#[path = "host/render.rs"]
mod host_render;
mod platform;
mod render_service_owner;
use ai_game_rendering::Renderer;
mod native_projection_refresh;

mod native_display_schedule;

#[path = "host/execution.rs"]
mod execution_host;
#[cfg(test)]
#[path = "presentation_pose_tests.rs"]
mod native_pose_preparation;
use ai_game_presentation::projection::components3d;
mod native_resource_validation;
use ai_game_rendering::native_resources;
#[cfg(test)]
mod native_scene_resource_tests;

use ai_game_presentation::ui::bundle as ui_bundle;
use ai_game_presentation::ui::bundle_v3 as ui_bundle_v3;
mod ui_validation;
use ai_game_presentation::delivery as visual_delivery;
use ai_game_presentation::ui::legacy as ui_legacy;
mod native_window_recovery;

#[cfg(test)]
mod player_save_sdk_tests;
#[cfg(test)]
mod r12_resource_tests;
#[cfg(test)]
mod r13_scene_tests;

mod game_host_profile;
use ai_game_rendering::render_timeline;
mod scheduling_probe;

use crate::content::static_glb;
#[cfg(test)]
use ai_game_rendering::inspection::modules::static_mesh_gpu;
use ai_game_rendering::resource_budget;

use crate::content::static_texture_source;
use ai_game_rendering::unicode_text;
mod window_exit;
mod window_router;
mod window_commands;
#[cfg(test)]
use ai_game_rendering::inspection::modules::window_gpu_profile;
mod window_input_probe;

use std::{
    borrow::Cow,
    collections::{BTreeMap, BTreeSet},
    env, fs,
    mem::size_of,
    path::{Path, PathBuf},
    process::ExitCode,
    sync::Arc,
    time::{Duration, Instant},
};

use bytemuck::{Pod, Zeroable};
use glam::{Mat4, Quat, Vec3};
use image::{ImageBuffer, Rgba, RgbaImage};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use wgpu::util::DeviceExt;
use winit::{
    application::ApplicationHandler,
    dpi::PhysicalSize,
    event::{ElementState, MouseButton, WindowEvent},
    event_loop::{ActiveEventLoop, ControlFlow, EventLoop, OwnedDisplayHandle},
    keyboard::{KeyCode, PhysicalKey},
    window::{Window, WindowId},
};

#[cfg(test)]
const TICK_INTERVAL: Duration = Duration::from_micros(16_667);

#[cfg(test)]
fn due_fixed_ticks(elapsed: Duration, interval: Duration, remaining: Option<u64>) -> u32 {
    let due = (elapsed.as_nanos() / interval.as_nanos()).min(8) as u32;
    remaining.map_or(due, |limit| due.min(limit.min(u64::from(u32::MAX)) as u32))
}

fn main() -> ExitCode {
    presentation_observation::install();
    let _timeline = render_timeline::Owner::new("interaction");
    if std::env::args().any(|argument| argument == "--font-license") {
        print!("{}", unicode_text::LICENSE);
        return ExitCode::SUCCESS;
    }
    match entry::run() {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("[player] {error}");
            ExitCode::FAILURE
        }
    }
}

#[cfg(test)]
#[path = "application_tests.rs"]
mod tests;

#[cfg(test)]
mod rendering_visibility_tests;

use ai_game_rendering;

#[cfg(test)]
#[path = "rendering_integration/sprite_upload_lifecycle_tests.rs"]
mod rendering_sprite_upload_lifecycle_tests;

#[cfg(test)]
#[path = "rendering_integration/resource_decode_live_tests.rs"]
mod rendering_resource_decode_live_tests;

#[cfg(test)]
#[path = "rendering_integration/resource_decode_cost_tests.rs"]
mod rendering_resource_decode_cost_tests;

#[cfg(test)]
#[path = "rendering_integration/native_camera_exposure_tests.rs"]
mod rendering_native_camera_exposure_tests;

#[cfg(test)]
#[path = "rendering_integration/catalog_tests.rs"]
mod rendering_catalog_tests;

#[cfg(test)]
#[path = "rendering_integration/mesh_parse_tests.rs"]
mod rendering_mesh_parse_tests;

#[cfg(test)]
#[path = "rendering_integration/ui_raster_tests.rs"]
mod rendering_ui_raster_tests;

#[cfg(test)]
#[path = "rendering_integration/actual_resident_observation_preserves_vertices_work_and_held_cadence.rs"]
mod rendering_actual_resident_observation_preserves_vertices_work_and_held_cadence;

#[cfg(test)]
#[path = "rendering_integration/controller_upload_actual_gpu_cold_hot_held_selected_failure_device_and_output_parity.rs"]
mod rendering_controller_upload_actual_gpu_cold_hot_held_selected_failure_device_and_output_parity;

#[cfg(test)]
#[path = "rendering_integration/environment_visibility_versions_bounds_and_projection.rs"]
mod rendering_environment_visibility_versions_bounds_and_projection;

mod render_output;

#[cfg(test)]
mod presentation_delivery_tests;
#[cfg(test)]
mod presentation_detached_history_tests;

#[cfg(test)]
mod ui_bundle_tests;
mod ui_configuration;
mod ui_files;
mod ui_host;

mod presentation_observation;

// Concrete capability selection; all execution algorithms live in Application.
type ExecutionOwner = ai_game_application::execution::ExecutionOwner<persistence::Context>;
#[cfg(test)]
mod application_candidate_tests;
#[cfg(test)]
mod application_capture_tests;
#[cfg(test)]
mod application_dispatch_tests;
#[cfg(test)]
mod application_execution_tests;
#[cfg(test)]
mod application_index_tests;
#[cfg(test)]
mod application_restore_tests;
#[cfg(test)]
mod application_save_tests;
#[cfg(test)]
mod application_scene_tests;
#[cfg(test)]
mod application_source_tests;

#[cfg(test)]
mod application_output_tests;

#[cfg(not(test))]
use ai_game_rendering::data::ui_texture as ui_raster_v2;

#[cfg(not(test))]
use ai_game_rendering::data::controller as native_controller_residency;

#[cfg(not(test))]
use ai_game_rendering::data::environment as native_environment;

#[cfg(not(test))]
use ai_game_rendering::data::asset as static_mesh_gpu;

use ai_game_rendering::diagnostics::controller_gpu as native_controller_gpu_probe;

mod capability_host;
mod network_host;

#[cfg(test)]
mod provider_tests;

#[cfg(test)]
#[path = "application_structured_progress_tests.rs"]
mod structured_progress;

#[cfg(test)]
#[path = "application_save_evolution_tests.rs"]
mod save_evolution;

#[cfg(test)]
mod debug_progress_load_tests;

#[cfg(test)]
mod debug_progress_save_tests;
#[cfg(test)]
mod debug_world_tests;
