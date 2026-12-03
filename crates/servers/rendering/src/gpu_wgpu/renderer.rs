//! GPU pipelines, device objects and platform draw execution.

use crate::gpu_wgpu::drawing::{
    CameraUniform, GpuPrimitive, GpuSprite, Scene3DUniform, TextureBinding, Vertex,
    create_depth_target, create_white_texture, default_scene3d_uniform, painter_depth_state,
};
use crate::visual::draw::RenderItem;
use crate::visual::mesh::cube_vertices;

use crate::{
    controller_gpu_diagnostics, controller_upload_events, material_data_binding,
    native_controller_presentation, native_render_lighting, renderer_gpu_diagnostics,
    window_gpu_profile,
};
use image::{ImageBuffer, RgbaImage};
use std::{
    borrow::Cow,
    mem::size_of,
    path::Path,
    sync::Arc,
    time::{Duration, Instant},
};
use wgpu::util::DeviceExt;
use winit::{dpi::PhysicalSize, event_loop::OwnedDisplayHandle, window::Window};
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum FrameOutcome {
    Submitted,
    ResourcesPending,
    SurfaceSkipped,
}
#[derive(Debug)]
pub struct Renderer {
    pub(crate) media:super::media::Media,
    pub(crate) feature_selection: Option<crate::features::Selection>,
    feature_error: Option<String>,
    pub(crate) scene: super::render_pipeline::preparation::RenderScene,
    pub(crate) scene_pipeline: super::scene_pipeline_slot::Slot,
    mobile_forward: Option<super::render_pipeline::mobile_forward::Pipeline>,
    pub(crate) graphics: ai_game_platform_drivers::graphics::Graphics,
    pub(crate) controller_pass_work: native_controller_presentation::PassWork,
    pub(super) entry_instances: Option<wgpu::Buffer>,
    pub(crate) pipeline: wgpu::RenderPipeline,
    pub(crate) sprite_pipeline: wgpu::RenderPipeline,
    pub(crate) glyph_pipeline: wgpu::RenderPipeline,
    pub(crate) vertex_buffer: wgpu::Buffer,
    pub(crate) mesh_vertex_buffer: wgpu::Buffer,
    pub(crate) mesh_vertex_count: u32,
    pub(crate) camera_buffer: wgpu::Buffer,
    pub(crate) _ui_camera_buffer: wgpu::Buffer,
    pub(crate) bind_group: wgpu::BindGroup,
    pub(crate) ui_bind_group: wgpu::BindGroup,
    pub(crate) sprite_bind_group_layout: wgpu::BindGroupLayout,
    pub(crate) material_data_layout: wgpu::BindGroupLayout,
    pub(crate) white_data_bind_group: wgpu::BindGroup,
    pub(crate) scene3d_buffer: wgpu::Buffer,
    pub(crate) point_lighting_buffer: wgpu::Buffer,
    pub(crate) point_lighting_cache: native_render_lighting::LightingCache,
    pub(crate) depth_texture: wgpu::Texture,
    pub(crate) depth_view: wgpu::TextureView,
    pub(crate) multisample_target: crate::MultisampleTarget,
    pub(crate) clear_color: wgpu::Color,
    pub(crate) controller_upload_observation: Option<controller_upload_events::Capture>,
    pub(crate) white_texture: TextureBinding,
    pub(crate) gpu_profile: Option<window_gpu_profile::WindowGpuProfile>,
    pub(crate) live_gpu_diagnostics: bool,
    pub(crate) gpu_sample: Option<renderer_gpu_diagnostics::Sample>,
    mobile_trace:super::mobile_gpu_trace::Sampler,
    pub(crate) controller_gpu_observation: controller_gpu_diagnostics::Slot,
}

impl Renderer {
    #[cfg(feature = "inspection")]
    pub fn inspect_mesh_vertex_buffer(&self) -> &wgpu::Buffer {
        &self.mesh_vertex_buffer
    }
    #[cfg(feature = "inspection")]
    pub fn inspect_mesh_vertex_count(&self) -> u32 {
        self.mesh_vertex_count
    }
    #[cfg(feature = "inspection")]
    pub fn inspect_white_texture(&self) -> &super::drawing::TextureBinding {
        &self.white_texture
    }

    #[cfg(feature = "inspection")]
    pub fn inspect_scene(&self) -> &super::render_pipeline::preparation::RenderScene {
        &self.scene
    }
    #[cfg(feature = "inspection")]
    pub fn inspect_scene_mut(&mut self) -> &mut super::render_pipeline::preparation::RenderScene {
        &mut self.scene
    }
    #[cfg(feature = "inspection")]
    pub fn inspect_graphics(&self) -> &ai_game_platform_drivers::graphics::Graphics {
        &self.graphics
    }
    #[cfg(feature = "inspection")]
    pub fn inspect_pipeline(&self) -> &super::render_pipeline::ScenePipeline {
        &self.scene_pipeline
    }
    #[cfg(feature = "inspection")]
    pub fn inspect_pipeline_mut(&mut self) -> &mut super::render_pipeline::ScenePipeline {
        &mut self.scene_pipeline
    }
    #[cfg(feature = "inspection")]
    pub fn inspect_preparation(&mut self) -> super::render_pipeline::preparation::Access<'_> {
        self.preparation()
    }
    pub fn dimensions(&self) -> [u32; 2] {
        [self.graphics.config.width, self.graphics.config.height]
    }
    pub fn adapter_info(&self) -> &wgpu::AdapterInfo {
        &self.graphics.adapter_info
    }
    pub fn ui_texture_work(&self) -> crate::ui_raster_v2::Work {
        self.scene.resources.gpu.ui_texture_work
    }
    pub fn sprite_work(&self) -> crate::native_sprite_instances::Work {
        self.scene.sprite_instances.work
    }
    pub fn texture_work(&self) -> &crate::content::static_texture_source::Work {
        &self.scene.resources.gpu.static_texture_work
    }
    pub fn texture_count(&self) -> usize {
        self.scene.resources.gpu.texture_cache.len()
    }
    pub fn ui_source_count(&self) -> usize {
        self.scene.resources.content.ui_texture_sources.len()
    }
    pub fn set_presentation_clock(&mut self, now: std::time::Instant, paused: bool, epoch: u64) {
        if let Some(p)=self.scene_pipeline.as_mut() {p.set_presentation_clock(now, paused, epoch);}
        if let Some(p)=self.mobile_forward.as_mut() {p.set_clock(now,paused,epoch);}
    }
    pub fn needs_temporal_frame(&self) -> bool {
        self.scene.lod_handoff.active() || self.scene_pipeline.as_ref().is_some_and(|p|p.needs_temporal_frame()) || self.mobile_forward.as_ref().is_some_and(|p|p.needs_temporal_frame())
    }
    pub(crate) fn preparation(&mut self) -> super::render_pipeline::preparation::Access<'_> {
        super::render_pipeline::preparation::Access {
            state: &mut self.scene,
            gpu: super::render_pipeline::preparation::Gpu {
                mobile_skin_layout: self.mobile_forward.as_ref().and_then(|pipeline| pipeline.skin_layout.as_ref()),
                device: &self.graphics.device,
                health: &self.graphics.health,
                generation: self.graphics.device_generation,
                queue: &self.graphics.queue,
                sprite_bind_group_layout: &self.sprite_bind_group_layout,
                material_data_layout: &self.material_data_layout,
                white_texture: &self.white_texture,
            },
        }
    }

    pub fn set_wake(&mut self, wake: ai_game_platform_api::wait::Wake) {
        self.scene
            .resources
            .content
            .light_probes
            .set_wake(wake.0.clone());
        self.scene.animation_skinner.set_wake(wake.0.clone());
        self.scene
            .resources
            .content
            .reflection_probes
            .set_wake(wake.0.clone());
        self.graphics
            .health
            .watch(&self.graphics.device, Some(wake.clone()));
        if let Some(lane) = &mut self.scene.resources.content.texture_reads {
            lane.wake = Some(wake.0.clone());
        }
        if let Some(lane) = &mut self.scene.resources.content.mesh_reads {
            lane.wake = Some(wake.0.clone());
        }
        self.scene
            .resources
            .content
            .selected_animation_resources
            .set_wake(wake.0.clone());
        if let Some(p)=self.scene_pipeline.as_mut() {p.set_material_wake(wake.0.clone());}
        self.graphics.wake = Some(wake);
    }

    pub fn release_presentation_resources(&mut self) {
        if let Some(p)=self.scene_pipeline.as_mut() {p.retire(&self.graphics.queue, !self.graphics.health.lost());}
        self.scene.retire();
    }
    #[allow(clippy::too_many_lines)]
    pub async fn new(
        display: OwnedDisplayHandle,
        window: Arc<Window>,
        capture_surface: bool,
        gpu_profile_limit: Option<u32>,
        live_gpu_diagnostics: bool,
    ) -> Result<Self, String> {
        let instance = ai_game_platform_drivers::graphics::Graphics::window_instance(display)?;
        let size = window.inner_size();
        Self::create(
            instance,
            Some(window),
            capture_surface,
            size.width.max(1),
            size.height.max(1),
            gpu_profile_limit,
            live_gpu_diagnostics,
        )
        .await
    }

    pub async fn offscreen(width: u32, height: u32) -> Result<Self, String> {
        if width == 0 || height == 0 || width > 4096 || height > 4096 {
            return Err("OBSERVATION_VIEWPORT_BUDGET: expected 1..4096 pixels per axis".to_owned());
        }
        Self::create(
            ai_game_platform_drivers::graphics::Graphics::offscreen_instance()?,
            None,
            true,
            width,
            height,
            None,
            false,
        )
        .await
    }

    #[allow(clippy::too_many_lines)]
    pub(crate) async fn create(
        instance: wgpu::Instance,
        window: Option<Arc<Window>>,
        capture_surface: bool,
        width: u32,
        height: u32,
        gpu_profile_limit: Option<u32>,
        live_gpu_diagnostics: bool,
    ) -> Result<Self, String> {
        let surface =
            ai_game_platform_drivers::graphics::Graphics::surface(&instance, window.as_ref())?;
        Self::create_with_surface(
            instance,
            window,
            surface,
            capture_surface,
            width,
            height,
            gpu_profile_limit,
            live_gpu_diagnostics,
        )
        .await
    }

    #[allow(clippy::too_many_lines)]
    pub(crate) async fn create_with_surface(
        instance: wgpu::Instance,
        window: Option<Arc<Window>>,
        surface: Option<wgpu::Surface<'static>>,
        capture_surface: bool,
        width: u32,
        height: u32,
        gpu_profile_limit: Option<u32>,
        live_gpu_diagnostics: bool,
    ) -> Result<Self, String> {
        Self::create_selected(instance,window,surface,capture_surface,width,height,gpu_profile_limit,live_gpu_diagnostics,None).await
    }
    #[allow(clippy::too_many_arguments)]
    pub(crate) async fn create_selected(
        instance: wgpu::Instance, window: Option<Arc<Window>>, surface: Option<wgpu::Surface<'static>>,
        capture_surface: bool,width:u32,height:u32,gpu_profile_limit:Option<u32>,live_gpu_diagnostics:bool,
        features:Option<crate::features::Request>,
    )->Result<Self,String> {
        let mut feature_selection=None;
        let pass_profile = std::env::var_os("AIGAME_GPU_PASS_PROFILE");
        let timestamps = gpu_profile_limit.is_some() || live_gpu_diagnostics;
        // Rendering owns its capability and diagnostic requirements. Reject
        // unbounded profiling before any platform adapter work, as before.
        window_gpu_profile::pass_profile_features(
            wgpu::Features::all(),
            timestamps,
            gpu_profile_limit,
            pass_profile.as_deref(),
        )?;
        let (graphics, gpu_profile) =
            ai_game_platform_drivers::graphics::Graphics::create_with_surface(
                instance,
                window,
                surface,
                ai_game_platform_api::graphics::SurfaceRequest {
                    size: [width, height],
                    capture: capture_surface,
                },
                if features.as_ref().is_some_and(|r| r.ray_queries) { wgpu::Features::EXPERIMENTAL_RAY_QUERY } else { wgpu::Features::empty() },
                |adapter| {
                    let facts=ai_game_platform_drivers::graphics::facts(adapter);
                    if features.is_none() {crate::features::legacy(&facts)?;}
                    if let Some(request)=&features {
                        let selected=request.resolve(&facts)?;
                        selected.viewport(width,height)?;
                        feature_selection=Some(selected);
                    }
                    if std::env::var_os("AIGAME_ANIMATION_PROFILE").is_some() {
                        eprintln!("animation-profile-adapter {:?}", adapter.get_info());
                    }
                    let mut diagnostic_features=window_gpu_profile::pass_profile_features(
                        adapter.features(),
                        timestamps,
                        gpu_profile_limit,
                        pass_profile.as_deref(),
                    )?;
                    if cfg!(target_os="android") && features.as_ref().is_some_and(|request| request.tier==crate::features::Tier::Mobile3d)
                        && adapter.features().contains(super::mobile_gpu_trace::features()) {
                        diagnostic_features |= super::mobile_gpu_trace::features();
                    }
                    let mut limits = match (adapter.get_info().backend, features.as_ref().map(|r| r.tier)) {
                        // The canvas uses vertex/instance buffers, uniforms and sampled 2D
                        // textures. GLES 3.0 has no compute or shader storage buffers.
                        (wgpu::Backend::Gl, Some(crate::features::Tier::Mobile2d | crate::features::Tier::Mobile3d)) => wgpu::Limits::downlevel_webgl2_defaults(),
                        _ => wgpu::Limits::default(),
                    };
                    if features.is_some() {limits.max_texture_dimension_2d=facts.max_texture_dimension_2d;}
                    if features.as_ref().is_some_and(|r|r.tier==crate::features::Tier::Mobile2d) {
                        // Shared canvas shaders exchange color, UV and glyph bounds.
                        // This is a Rendering requirement, not a fabricated
                        // adapter limit or a target-specific Platform fallback.
                        limits.max_inter_stage_shader_variables=3;
                    }
                    if features.as_ref().is_some_and(|r|r.tier==crate::features::Tier::Mobile3d) {
                        // Four interpolants and front_facing for double-sided materials.
                        limits.max_inter_stage_shader_variables=5;
                    }
                    Ok((diagnostic_features,limits))
                },
                |stage| {
                    crate::render_timeline::resource_scope(match stage {
                        ai_game_platform_api::graphics::DeviceStage::Adapter => "startup.adapter",
                        ai_game_platform_api::graphics::DeviceStage::Device => "startup.device",
                        ai_game_platform_api::graphics::DeviceStage::SurfaceConfiguration => {
                            "startup.surface-configure"
                        }
                    })
                },
                |device| {
                    gpu_profile_limit
                        .filter(|_| device.features().contains(wgpu::Features::TIMESTAMP_QUERY))
                        .map(|limit| window_gpu_profile::WindowGpuProfile::new(device, limit))
                        .transpose()
                },
            )
            .await?;
        if let Some(selection)=feature_selection.as_mut().filter(|s|s.requested.ray_queries) {
            selection.ray_queries_active=graphics.device.features().contains(wgpu::Features::EXPERIMENTAL_RAY_QUERY);
            if !selection.ray_queries_active {selection.reasons.push("WATER_REFLECTIONS_TO_SKY");}
        }
        let scope_device=graphics.device.clone();
        let operation=|| {
        let phase = crate::render_timeline::resource_scope("startup.primitives");
        let device = &graphics.device;
        let queue = &graphics.queue;
        let config = &graphics.config;
        let window = &graphics.window;
        let vertices = [
            Vertex {
                position: [0.0, 0.0],
            },
            Vertex {
                position: [1.0, 0.0],
            },
            Vertex {
                position: [1.0, 1.0],
            },
            Vertex {
                position: [0.0, 0.0],
            },
            Vertex {
                position: [1.0, 1.0],
            },
            Vertex {
                position: [0.0, 1.0],
            },
        ];
        let vertex_buffer = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("generic-player-quad"),
            contents: bytemuck::cast_slice(&vertices),
            usage: wgpu::BufferUsages::VERTEX,
        });
        let mesh_vertices = cube_vertices();
        let mesh_vertex_count = u32::try_from(mesh_vertices.len())
            .map_err(|_| "3D mesh vertex count exceeds u32".to_owned())?;
        let mesh_vertex_buffer = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("generic-player-cube-mesh"),
            contents: bytemuck::cast_slice(&mesh_vertices),
            usage: super::ray_scene::vertex_usage(device) | wgpu::BufferUsages::VERTEX | wgpu::BufferUsages::COPY_SRC,
        });
        let camera_buffer = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("generic-player-camera"),
            contents: bytemuck::bytes_of(&CameraUniform {
                basis: [1., 0., 0., 1.],
                origin: [0.0, 0.0],
                extent: [32.0, 18.0],
            }),
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        });
        let ui_camera_buffer = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("generic-player-ui-camera"),
            contents: bytemuck::bytes_of(&CameraUniform {
                basis: [1., 0., 0., 1.],
                origin: [0.0, 0.0],
                extent: [1280.0, 720.0],
            }),
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        });
        let bind_group_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("generic-player-bind-group-layout"),
            entries: &[wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: wgpu::ShaderStages::VERTEX,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: None,
                },
                count: None,
            }],
        });
        let bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("generic-player-bind-group"),
            layout: &bind_group_layout,
            entries: &[wgpu::BindGroupEntry {
                binding: 0,
                resource: camera_buffer.as_entire_binding(),
            }],
        });
        let ui_bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("generic-player-ui-bind-group"),
            layout: &bind_group_layout,
            entries: &[wgpu::BindGroupEntry {
                binding: 0,
                resource: ui_camera_buffer.as_entire_binding(),
            }],
        });
        let scene3d_buffer = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("generic-player-scene3d"),
            contents: bytemuck::bytes_of(&default_scene3d_uniform()),
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        });
        let point_lighting_buffer = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("generic-player-point-lighting"),
            contents: bytemuck::bytes_of(&native_render_lighting::prepare(&[])?),
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        });
        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("generic-player-shader"),
            source: wgpu::ShaderSource::Wgsl(Cow::Borrowed(include_str!("../player.wgsl"))),
        });
        let pipeline_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("generic-player-pipeline-layout"),
            bind_group_layouts: &[Some(&bind_group_layout)],
            immediate_size: 0,
        });
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("generic-player-pipeline"),
            layout: Some(&pipeline_layout),
            vertex: wgpu::VertexState {
                module: &shader,
                entry_point: Some("vs_main"),
                buffers: &[
                    Some(wgpu::VertexBufferLayout {
                        array_stride: size_of::<Vertex>() as wgpu::BufferAddress,
                        step_mode: wgpu::VertexStepMode::Vertex,
                        attributes: &wgpu::vertex_attr_array![0 => Float32x2],
                    }),
                    Some(wgpu::VertexBufferLayout {
                        array_stride: size_of::<GpuPrimitive>() as wgpu::BufferAddress,
                        step_mode: wgpu::VertexStepMode::Instance,
                        attributes: &wgpu::vertex_attr_array![1 => Float32x2, 2 => Float32x2, 3 => Float32, 4 => Float32x4, 5 => Float32x4],
                    }),
                ],
                compilation_options: wgpu::PipelineCompilationOptions::default(),
            },
            fragment: Some(wgpu::FragmentState {
                module: &shader,
                entry_point: Some("fs_main"),
                targets: &[Some(wgpu::ColorTargetState {
                    format: config.format,
                    blend: Some(wgpu::BlendState::ALPHA_BLENDING),
                    write_mask: wgpu::ColorWrites::ALL,
                })],
                compilation_options: wgpu::PipelineCompilationOptions::default(),
            }),
            primitive: wgpu::PrimitiveState::default(),
            depth_stencil: Some(painter_depth_state()),
            multisample: wgpu::MultisampleState { count: crate::SAMPLE_COUNT, ..Default::default() },
            multiview_mask: None,
            cache: None,
        });
        drop(phase);
        let phase = crate::render_timeline::resource_scope("startup.sprites");
        let sprite_bind_group_layout =
            device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
                label: Some("generic-player-sprite-layout"),
                entries: &[
                    wgpu::BindGroupLayoutEntry {
                        binding: 0,
                        visibility: wgpu::ShaderStages::VERTEX_FRAGMENT,
                        ty: wgpu::BindingType::Texture {
                            sample_type: wgpu::TextureSampleType::Float { filterable: true },
                            view_dimension: wgpu::TextureViewDimension::D2,
                            multisampled: false,
                        },
                        count: None,
                    },
                    wgpu::BindGroupLayoutEntry {
                        binding: 1,
                        visibility: wgpu::ShaderStages::FRAGMENT,
                        ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                        count: None,
                    },
                ],
            });
        let sprite_shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("generic-player-sprite-shader"),
            source: wgpu::ShaderSource::Wgsl(Cow::Borrowed(include_str!("../player-sprite.wgsl"))),
        });
        let sprite_pipeline_layout =
            device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
                label: Some("generic-player-sprite-pipeline-layout"),
                bind_group_layouts: &[Some(&bind_group_layout), Some(&sprite_bind_group_layout)],
                immediate_size: 0,
            });
        let make_sprite_pipeline = |glyph:bool| device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("generic-player-sprite-pipeline"),
            layout: Some(&sprite_pipeline_layout),
            vertex: wgpu::VertexState {
                module: &sprite_shader,
                entry_point: Some(if glyph {"vs_glyph"}else{"vs_main"}),
                buffers: &[
                    Some(wgpu::VertexBufferLayout {
                        array_stride: size_of::<Vertex>() as wgpu::BufferAddress,
                        step_mode: wgpu::VertexStepMode::Vertex,
                        attributes: &wgpu::vertex_attr_array![0 => Float32x2],
                    }),
                    Some(wgpu::VertexBufferLayout {
                        array_stride: size_of::<GpuSprite>() as wgpu::BufferAddress,
                        step_mode: wgpu::VertexStepMode::Instance,
                        attributes: &wgpu::vertex_attr_array![
                            1 => Float32x2,
                            2 => Float32x2,
                            3 => Float32,
                            4 => Float32,
                            5 => Float32x4,
                            6 => Float32x2,
                            7 => Float32x2,
                            8 => Float32x2
                        ],
                    }),
                    Some(wgpu::VertexBufferLayout {
                        array_stride: 16,
                        step_mode: wgpu::VertexStepMode::Instance,
                        attributes: &wgpu::vertex_attr_array![9=>Float32x4],
                    }),
                    glyph.then_some(wgpu::VertexBufferLayout {array_stride:16,step_mode:wgpu::VertexStepMode::Instance,attributes:&wgpu::vertex_attr_array![10=>Float32x4]}),
                ],
                compilation_options: wgpu::PipelineCompilationOptions::default(),
            },
            fragment: Some(wgpu::FragmentState {
                module: &sprite_shader,
                entry_point: Some(if glyph {"fs_glyph"}else{"fs_main"}),
                targets: &[Some(wgpu::ColorTargetState {
                    format: config.format,
                    blend: Some(wgpu::BlendState::ALPHA_BLENDING),
                    write_mask: wgpu::ColorWrites::ALL,
                })],
                compilation_options: wgpu::PipelineCompilationOptions::default(),
            }),
            primitive: wgpu::PrimitiveState::default(),
            depth_stencil: Some(painter_depth_state()),
            multisample: wgpu::MultisampleState {
                count: crate::SAMPLE_COUNT,
                ..Default::default()
            },
            multiview_mask: None,
            cache: None,
        });
        let sprite_pipeline=make_sprite_pipeline(false);
        let glyph_pipeline=make_sprite_pipeline(true);
        drop(phase);
        let phase = crate::render_timeline::resource_scope("startup.scene");
        let material_data_layout = material_data_binding::layout(&device);
        let tier=feature_selection.as_ref().map(|s|s.actual);
        let surface_only=matches!(tier, Some(crate::features::Tier::Mobile2d | crate::features::Tier::Mobile3d));
        let white_texture = create_white_texture(&device, &queue, &sprite_bind_group_layout);
        let mobile_forward=(tier==Some(crate::features::Tier::Mobile3d)).then(||
            super::render_pipeline::mobile_forward::Pipeline::new(device,queue,config.format,&scene3d_buffer,&sprite_bind_group_layout,
                feature_selection.as_ref().is_some_and(|selection| selection.requested.mobile_skins),
                feature_selection.as_ref().is_some_and(|s|s.requested.mobile_climate),
                feature_selection.as_ref().is_some_and(|s|s.requested.mobile_static_shadows),
                feature_selection.as_ref().is_some_and(|s|s.requested.animated_shadows),
                feature_selection.as_ref().filter(|s|s.requested.mobile_environment).map(|_|&white_texture.view),
                &material_data_layout)).transpose()?;
        let mut scene_pipeline = super::scene_pipeline_slot::Slot(if surface_only {None} else {Some(super::render_pipeline::ScenePipeline::new(
            &device,
            config.format,
            &sprite_bind_group_layout,
            &material_data_layout,
            &scene3d_buffer,
            &point_lighting_buffer,
        )?)});
        drop(phase);
        let phase = crate::render_timeline::resource_scope("startup.targets");
        if let Some(p)=scene_pipeline.as_mut() {p.select_features(feature_selection.as_ref());}
        let (depth_texture, depth_view) = create_depth_target(&device, &config, !surface_only);
        let multisample_target = crate::MultisampleTarget::for_pass(&device, &config, surface_only);
        let white_data_bind_group = material_data_binding::bind(
            &device,
            &material_data_layout,
            &white_texture,
            &white_texture,
        );
        drop(phase);
        let texture_reads = window.as_ref().map(|_| crate::content::ReadLane::default());
        let mesh_reads = window
            .as_ref()
            .map(|_| crate::content::ReadLane::mesh_batch());
        Ok(Self {
            media:Default::default(),
            feature_selection, feature_error:None,
            scene_pipeline,
            mobile_forward,
            scene: {
                let mut scene=super::render_pipeline::preparation::RenderScene::new(mesh_reads, texture_reads);
                // Only the full scene pipeline consumes mesh sections for water obstacles.
                scene.resources.prepare_waterlines=!surface_only;
                scene
            },
            graphics,
            pipeline,
            sprite_pipeline,
            glyph_pipeline,
            vertex_buffer,
            mesh_vertex_buffer,
            mesh_vertex_count,
            camera_buffer,
            entry_instances: None,
            _ui_camera_buffer: ui_camera_buffer,
            bind_group,
            ui_bind_group,
            sprite_bind_group_layout,
            material_data_layout,
            white_data_bind_group,
            scene3d_buffer,
            point_lighting_buffer,
            point_lighting_cache: native_render_lighting::LightingCache::default(),
            depth_texture,
            depth_view,
            multisample_target,
            clear_color: wgpu::Color {
                r: 0.018,
                g: 0.027,
                b: 0.045,
                a: 1.0,
            },
            controller_pass_work: Default::default(),
            controller_upload_observation: None,
            gpu_profile,
            live_gpu_diagnostics,
            gpu_sample: None,
            mobile_trace:Default::default(),
            controller_gpu_observation: Default::default(),
            white_texture,
        })
        };
        if features.is_some() {super::feature_guard::checked(&scope_device,operation)} else {operation()}
    }

    fn prepare_mobile_environment(&mut self)->Result<bool,String> {
        let key=self.scene.environment.as_ref().map(|binding|binding.key());
        let state=self.mobile_forward.as_ref().unwrap().environment.as_ref().unwrap();
        self.scene.reflection_gpu_bytes=state.bytes();
        if let (Some(binding),Some(key))=(&self.scene.environment,&key) {
            let Some(texture)=self.scene.resources.gpu.texture_cache.get(key) else {return Ok(false)};
            let extra=state.additional(binding,texture.dimensions)?;
            if extra!=0 {self.preparation().reserve_static_gpu_payload(extra)?;}
        }
        let source=self.scene.environment.as_ref().zip(key.as_ref()).map(|(b,k)|
            self.scene.resources.gpu.texture_cache.get(k).map(|tex|(b,tex)).ok_or("NATIVE_ENVIRONMENT_SOURCE_NOT_READY")).transpose()?;
        let pipeline=self.mobile_forward.as_mut().unwrap();
        let env=pipeline.environment.as_mut().unwrap();
        let changed=env.prepare(&self.graphics.device,&self.graphics.queue,source)?;
        self.scene.reflection_gpu_bytes=env.bytes();
        if changed {pipeline.rebind_environment(&self.graphics.device);}
        Ok(true)
    }

    pub(crate) fn set_quality(&mut self, quality: crate::quality::Tier) {
        if let Some(p)=self.scene_pipeline.as_mut(){p.quality=quality;}
        if let Some(p)=self.mobile_forward.as_mut(){p.quality=quality;}
    }
    pub fn resize(&mut self, size: PhysicalSize<u32>) {
        if size.width>0 && size.height>0 {
            if let Some(selected)=&self.feature_selection {if let Err(error)=selected.viewport(size.width,size.height) {self.feature_error=Some(error);return;}}
        }
        let device=self.graphics.device.clone();
        let selected=self.feature_selection.is_some();
        let mut operation=||{
            if !self.graphics.resize(size) {return Ok(());}
            (self.depth_texture,self.depth_view)=create_depth_target(&device,&self.graphics.config,self.scene_pipeline.as_ref().is_some());
            self.multisample_target=crate::MultisampleTarget::for_pass(&device,&self.graphics.config,self.scene_pipeline.as_ref().is_none());
            Ok(())
        };
        let result=if selected {super::feature_guard::checked(&device,operation)} else {operation()};
        if let Err(error)=result {self.feature_error=Some(error);}
    }

    pub(crate) fn set_frame_shadows(&mut self, settings: Option<crate::shadow::ShadowSettings>, range: Option<crate::shadow::ShadowRange>) {
        if let Some(pipeline) = self.scene_pipeline.as_mut() { pipeline.shadow.settings = settings; pipeline.shadow.range = range; }
        if let Some(shadows) = self.mobile_forward.as_mut().and_then(|p| p.shadows.as_mut()) {
            shadows.settings = settings;
            shadows.range = range;
        }
    }

    pub fn configure_scene_output(
        &mut self,
        snapshot: Option<&dyn crate::draw_source::DrawSource>,
    ) -> Result<(), String> {
        if let Some(error)=&self.feature_error {return Err(error.clone());}
        if self.graphics.health.lost() {
            return Err("RENDER_DEVICE_LOST".into());
        }
        if let Some(mobile)=self.mobile_forward.as_mut(){
            let settings=snapshot.map(|s|crate::shadow::ShadowSettings::from_snapshot(s.header())).transpose()?.flatten();
            if let Some(shadows)=mobile.shadows.as_mut(){shadows.settings=settings;}
            else if settings.is_some(){return Err("RENDER_MOBILE3D_SHADOW_UNSUPPORTED".into());}
        }
        {
            let _phase = crate::render_timeline::resource_scope("configure.set-generation");
            self.scene.set_generation(snapshot.map(|s| s.header()))?;
        }
        if let Some(mobile) = &mut self.mobile_forward {
            if self.scene.environment.is_some() && mobile.environment.is_none(){return Err("RENDER_MOBILE3D_COMPONENT_UNSUPPORTED:render:environment".into());}
            mobile.configure(snapshot.map(|s|s.header()))?;
        }
        if self.scene_pipeline.as_ref().is_none() {return Ok(());}
        {
            let _phase = crate::render_timeline::resource_scope("configure.light-probes");
            self.scene
                .resources
                .content
                .light_probes
                .configure(snapshot)?;
        }
        {
            let _phase = crate::render_timeline::resource_scope("configure.reflection-probes");
            self.scene
                .resources
                .content
                .reflection_probes
                .configure(snapshot)?;
        }
        {
            let _phase = crate::render_timeline::resource_scope("configure.pending");
            self.scene.reflection_gpu_bytes = self.scene_pipeline.required_mut()?.reflection_payload_bytes();
            self.scene.reflection_pending_bytes = self.scene_pipeline.required_mut()?.reflection_additional_bytes(
                self.scene.environment.as_ref(),
                self.scene.resources.content.reflection_probes.prepared(),
            )?;
            self.scene.probe_gpu_bytes = self.scene_pipeline.required_mut()?.light_probe_payload_bytes();
            self.scene.probe_pending_bytes = self.scene_pipeline.required_mut()?.light_probe_additional_bytes(
                self.scene.resources.content.light_probes.prepared(),
            )?;
        }
        {
            let _phase = crate::render_timeline::resource_scope("configure.modules");
            self.scene_pipeline.required_mut()?
                .configure_output(&self.graphics.queue, snapshot)?;
        }
        let _phase = crate::render_timeline::resource_scope("configure.lighting");
        let lights = snapshot.map(|s| s.header()).map_or_else(
            || native_render_lighting::prepare(&[]),
            native_render_lighting::from_snapshot,
        )?;
        if self.point_lighting_cache.changed(lights) {
            self.graphics.queue.write_buffer(
                &self.point_lighting_buffer,
                0,
                bytemuck::bytes_of(&lights),
            );
            if let Some(trace) = &mut self.scene.frame_upload_observation {
                trace.buffer("point-light-uniform", std::mem::size_of_val(&lights), false);
            }
        }
        Ok(())
    }

    pub fn render(
        &mut self,
        items: &[RenderItem],
        camera: CameraUniform,
        scene3d: Scene3DUniform,
        asset_root: &Path,
        capture_path: Option<&Path>,
    ) -> Result<bool, String> {
        self.render_with_publication(
            items,
            camera,
            scene3d,
            asset_root,
            capture_path,
            true,
            |_| Ok(()),
        )
        .map(|outcome| outcome == FrameOutcome::Submitted)
    }

    pub(crate) fn render_with_publication<'items>(
        &mut self,
        input: impl Into<crate::visual::draw::DrawInput<'items>>,
        camera: CameraUniform,
        scene3d: Scene3DUniform,
        asset_root: &Path,
        capture_path: Option<&Path>,
        require_complete: bool,
        publish_ready: impl FnOnce(&mut Self) -> Result<(), String>,
    ) -> Result<FrameOutcome, String> {
        let input = input.into();
        #[cfg(target_os="android")]
        let filtered = if let Some(mobile) = &self.mobile_forward {
            let sun = mobile.shadows.as_ref()
                .map(|s|s.projection(scene3d.light_direction[..3].try_into().unwrap(),mobile.quality))
                .transpose()?.flatten().map(|(m,_)|glam::Mat4::from_cols_array(&m));
            let _region_trace=crate::render_timeline::device_section(c"farmengine.working-set");
            self.scene.startup.working_set(input,scene3d,sun,mobile.ray_scene.is_some())?
        } else {None};
        #[cfg(target_os="android")]
        let input = filtered.as_deref().map_or(input,crate::visual::draw::DrawInput::Resident);
        let items = input.items();
        if let Some(error)=&self.feature_error {return Err(error.clone());}
        if self.graphics.health.lost() {
            return Err("RENDER_DEVICE_LOST".into());
        }
        if self.scene_pipeline.as_ref().is_none() && self.mobile_forward.is_none() && items.iter().any(|i|matches!(i,RenderItem::Mesh3D(_)|RenderItem::MeshResource(_))) {return Err("RENDER_MOBILE2D_DRAW_UNSUPPORTED".into());}
        let resource_span = crate::render_timeline::scope("render.resources-upload");
        if let Some(pipeline)=self.scene_pipeline.as_mut() {
        self.scene.probe_gpu_bytes = pipeline.light_probe_payload_bytes();
        if !self
            .scene
            .resources
            .content
            .light_probes
            .prepare(asset_root)?
            || !self
                .scene
                .resources
                .content
                .reflection_probes
                .prepare(asset_root)?
        {
            return Ok(FrameOutcome::ResourcesPending);
        }
        // Keep old + candidate allocations in every following upload/instance
        // budget until installation. A deferred frame must recheck the budget.
        self.scene.probe_pending_bytes = pipeline
            .light_probe_additional_bytes(self.scene.resources.content.light_probes.prepared())?;
        self.scene.reflection_gpu_bytes = pipeline.reflection_payload_bytes();
        self.scene.reflection_pending_bytes = pipeline.reflection_additional_bytes(
            self.scene.environment.as_ref(),
            self.scene.resources.content.reflection_probes.prepared(),
        )?;
        if self.scene.probe_pending_bytes > 0 || self.scene.reflection_pending_bytes > 0 {
            let retained = self.scene.derived_gpu_budget_bytes()?;
            self.scene.resources.reserve(0, retained)?;
        }
        }
        let visibility_before = self.scene.visibility_work;
        self.graphics
            .queue
            .write_buffer(&self.camera_buffer, 0, bytemuck::bytes_of(&camera));
        if let Some(trace) = &mut self.scene.frame_upload_observation {
            trace.buffer("camera2d-uniform", std::mem::size_of_val(&camera), false);
        }
        self.graphics
            .queue
            .write_buffer(&self.scene3d_buffer, 0, bytemuck::bytes_of(&scene3d));
        if let Some(trace) = &mut self.scene.frame_upload_observation {
            trace.buffer("scene3d-uniform", std::mem::size_of_val(&scene3d), false);
        }
        let resource_trace = crate::render_timeline::device_section(c"farmengine.frame-resources");
        let available =
            match self
                .preparation()
                .prepare(input, scene3d, asset_root, require_complete)
            {
                Ok(available) => available,
                Err(error) => {
                    self.scene.resources.gpu.demand.invalidate();
                    self.scene.mesh_instances.invalidate();
                    return Err(error);
                }
            };
        drop(resource_trace);
        let reflections_ready = if let Some(pipeline)=self.scene_pipeline.as_mut() {
        let ready = pipeline.prepare_reflections(
            &self.graphics.device,
            &self.graphics.queue,
            self.scene.environment.as_ref(),
            self.scene.resources.content.reflection_probes.prepared(),
            self.scene.resources.gpu.upload_quota(),
        )?;
        self.scene.reflection_gpu_bytes = pipeline.reflection_payload_bytes();
        self.scene.reflection_pending_bytes = 0;
            ready
        } else if available.is_some() && self.mobile_forward.as_ref().is_some_and(|m|m.environment.is_some()) {
            self.prepare_mobile_environment()?
        } else {true};
        if available.is_none() || !reflections_ready {
            self.graphics.queue.submit([]);
            if let Some(wake) = &self.graphics.wake {
                wake.signal();
            }
            return Ok(FrameOutcome::ResourcesPending);
        }
        let available = available.unwrap();
        if let Some(mobile) = &mut self.mobile_forward { mobile.prepare(&self.graphics.queue,scene3d,items,&self.scene.resources.gpu.mesh_cache)?; }
        let pending_materials = self.scene.resources.prepared_materials(items)?;
        let items = available.as_ref();
        drop(resource_span);
        // Isolated per-part validation completes while CPU resources prepare.
        // Bind only a validated front, before visibility/sorting/encoding borrow
        // its vertices and bounds. An unfinished candidate never adds a wait.
        {
            let _phase = crate::render_timeline::scope("render.late-publication");
            if let Err(error) = publish_ready(self) {
                self.scene.mesh_instances.invalidate();
                return Err(error);
            }
            // A late controller publication normally changes only geometry.
            // A new cold/material/part binding must re-admit instance constants
            // before borrowing it for selection; never repeat resource/pose work.
            if self
                .scene
                .mesh_instances
                .needs_resource_refresh(&self.scene.resources.gpu.mesh_cache)
            {
                let instance_input = match &available {
                    std::borrow::Cow::Borrowed(_) => input,
                    std::borrow::Cow::Owned(items) => {
                        crate::visual::draw::DrawInput::Borrowed(items)
                    }
                };
                let refreshed = (|| {
                    let budget = self
                        .scene
                        .replacement_budget(self.scene.mesh_instances.payload_bytes())?;
                    self.scene.mesh_instances.prepare_resident(
                        instance_input,
                        &self.scene.resources.gpu.mesh_cache,
                        &self.graphics.device,
                        &self.graphics.queue,
                        budget,
                        self.scene.mesh_upload_observation.as_mut(),
                    )
                })();
                if let Err(error) = refreshed {
                    self.scene.resources.gpu.demand.invalidate();
                    self.scene.mesh_instances.invalidate();
                    return Err(error);
                }
            }
        }
        // These commands and uploads do not depend on the acquired image.
        // Prepare them while prior GPU/presentation work can still be running.
        let prepare_span = crate::render_timeline::resource_scope("render.prepare-command");
        let encoder_span = crate::render_timeline::scope("command.encoder");
        let mut encoder =
            self.graphics
                .device
                .create_command_encoder(&wgpu::CommandEncoderDescriptor {
                    label: Some("generic-player-encoder"),
                });
        drop(encoder_span);
        let primitive_budget = self.scene.primitive_budget();
        let select_trace = crate::render_timeline::device_section(c"farmengine.select");
        let previously_deferred = self.scene.deferred_objects.len();
        let selected = super::render_pipeline::selection::collect(
            super::render_pipeline::selection::Inputs {
                resources: &self.scene.resources,
                mesh_instances: &self.scene.mesh_instances,
                primitive_instances: &mut self.scene.primitive_instances,
                visibility_work: &mut self.scene.visibility_work,
                trace: self.scene.frame_upload_observation.as_mut(),
                primitive_budget,
            },
            &super::render_pipeline::preparation::Gpu {
                mobile_skin_layout: self.mobile_forward.as_ref().and_then(|pipeline| pipeline.skin_layout.as_ref()),
                device: &self.graphics.device,
                health: &self.graphics.health,
                generation: self.graphics.device_generation,
                queue: &self.graphics.queue,
                sprite_bind_group_layout: &self.sprite_bind_group_layout,
                material_data_layout: &self.material_data_layout,
                white_texture: &self.white_texture,
            },
            items,
            scene3d,
            |selected| {
                if let Some(pipeline)=self.scene_pipeline.as_mut() {pipeline.prepare_materials(
                    &self.graphics.device,
                    selected,
                    &mut self.scene.deferred_objects,
                    &pending_materials,
                )} else {Ok(())}
            },
        )?;
        drop(select_trace);
        let entry_materials_pending = self.scene.entry.as_ref().is_some_and(|entry| entry.pending())
            && self.scene.deferred_objects.len() > previously_deferred;
        if entry_materials_pending || (require_complete && !self.scene.deferred_objects.is_empty()) {
            self.graphics.queue.submit([]);
            return Ok(FrameOutcome::ResourcesPending);
        }
        let draw = super::render_pipeline::DrawResources {
            environment: self.scene.environment.as_ref(),
            light_probes: self.scene.resources.content.light_probes.prepared(),
            resources: &self.scene.resources,
            material_images: &self.scene.material_images,
            white_texture: &self.white_texture,
            white_data_bind_group: &self.white_data_bind_group,
            mesh_vertex_buffer: &self.mesh_vertex_buffer,
            mesh_vertex_count: self.mesh_vertex_count,
            primitive_instances: &self.scene.primitive_instances,
            sprite_instances: &self.scene.sprite_instances,
            pipeline: &self.pipeline,
            sprite_pipeline: &self.sprite_pipeline,
            glyph_pipeline: &self.glyph_pipeline,
            vertex_buffer: &self.vertex_buffer,
            bind_group: &self.bind_group,
            ui_bind_group: &self.ui_bind_group,
        };
        let mut traced_passes=None;
        if let Some(pipeline)=self.mobile_forward.as_mut(){
            if let Some(ray)=pipeline.ray_scene.as_mut() {
                let _trace = crate::render_timeline::device_section(c"farmengine.ray-scene");
                let eye = scene3d.camera_position;
                let visible_water = super::ray_scene::receivers(&selected.ordered, eye, glam::Mat4::from_cols_array_2d(&scene3d.view_projection));
                let resident_water = super::ray_scene::resident_receivers(&selected.meshes, eye).or(visible_water);
                // Hidden receivers prefetch a bounded geometry batch during travel.
                // Only visible receivers publish a new TLAS or radiance atlas.
                // A newly opened local region cannot release input while its
                // nearby reflection geometry is still cold behind the camera.
                #[cfg(target_os="android")]
                let opening = self.scene.startup.counts.is_some_and(|(ready,total,_)| ready == total);
                #[cfg(not(target_os="android"))]
                let opening = false;
                let required = visible_water.is_some() || opening;
                if let Some(receivers) = resident_water {
                    // When reflection publication is the only gate, reuse this validated
                    // camera and draw set for completed batches instead of rerunning uploads,
                    // animation and scene selection for every small GPU fence.
                    let deadline = std::time::Instant::now() + std::time::Duration::from_millis(18);
                    loop {
                        if ray.prepare(&self.graphics.device,&self.graphics.queue,&mut encoder,&selected.meshes,&draw,eye,receivers,visible_water,opening, if matches!(available, std::borrow::Cow::Borrowed(_)) { input.identity() } else { None })? { break; }
                        if required
                            && let Some(remaining) = deadline.checked_duration_since(std::time::Instant::now())
                            && ray.finish_batch_within(&self.graphics.device,remaining)? {continue;}
                        if let Some(wake) = &self.graphics.wake { wake.signal(); }
                        if required { return Ok(FrameOutcome::ResourcesPending); }
                        break;
                    }
                } else if resident_water.is_none() && ray.has_geometry() { ray.retire(); }
            }
            let _trace = crate::render_timeline::device_section(c"farmengine.shadow");
            traced_passes=self.mobile_trace.begin(&self.graphics.device,&self.graphics.queue);
            if let Some(sample)=&traced_passes {sample.mark(&mut encoder,0);}
            pipeline.cast_shadows(&self.graphics.device,&self.graphics.queue,&mut encoder,scene3d,&selected.meshes,&draw,&mut self.scene.visibility_work)?;
            if let Some(sample)=&traced_passes {sample.mark(&mut encoder,1);}
        }
        let mut prepared = if let Some(pipeline)=self.scene_pipeline.as_mut() {super::render_pipeline::execution::Frame::Full(pipeline.prepare(
            &self.graphics.device,
            &self.graphics.queue,
            &self.graphics.config,
            scene3d,
            &self.depth_texture,
            &self.depth_view,
            self.clear_color,
            &selected.meshes,
            &selected.ordered,
            &draw,
            &self.sprite_bind_group_layout,
        )?)} else {super::render_pipeline::execution::Frame::surface(&selected.ordered,&draw,&self.depth_view,self.clear_color,
            self.mobile_forward.as_ref().map(|pipeline|(pipeline,glam::Mat4::from_cols_array_2d(&scene3d.view_projection).determinant()>0.)))};
        self.scene.probe_gpu_bytes = self.scene.resources.content.light_probes.gpu_bytes();
        self.scene.probe_pending_bytes = 0;
        let encode_trace = crate::render_timeline::device_section(c"farmengine.encode-offscreen");
        prepared.encode_available(
            &self.graphics.device,
            &self.graphics.queue,
            &mut encoder,
            None,
            self.gpu_profile.as_ref(),
            self.gpu_sample.as_ref(),
            self.scene.frame_upload_observation.as_mut(),
            &mut self.scene.visibility_work,
            &mut self.controller_pass_work,
        )?;
        drop(encode_trace);
        drop(prepare_span);
        // Acquire only at the target-dependent boundary. All platform fences
        // remain intact; a skipped/failed acquire drops the unsubmitted encoder.
        let acquire_span = crate::render_timeline::scope("render.acquire");
        let acquired = self.graphics.acquire().inspect_err(|_| {
            if let Some(profile) = &self.gpu_profile {
                profile.discard_nodes();
            }
        })?;
        let frame = match acquired {
            ai_game_platform_drivers::graphics::Acquired::Frame(frame) => Some(frame),
            ai_game_platform_drivers::graphics::Acquired::Offscreen => None,
            ai_game_platform_drivers::graphics::Acquired::Skipped => {
                if let Some(profile) = &self.gpu_profile {
                    profile.discard_nodes();
                }
                self.graphics.queue.submit([]);
                return Ok(FrameOutcome::SurfaceSkipped);
            }
        };
        drop(acquire_span);
        let encode_span = crate::render_timeline::scope("render.encode");
        let offscreen = if frame.is_none() {
            Some(
                self.graphics
                    .device
                    .create_texture(&wgpu::TextureDescriptor {
                        label: Some("player-offscreen-observation"),
                        size: wgpu::Extent3d {
                            width: self.graphics.config.width,
                            height: self.graphics.config.height,
                            depth_or_array_layers: 1,
                        },
                        mip_level_count: 1,
                        sample_count: 1,
                        dimension: wgpu::TextureDimension::D2,
                        format: self.graphics.config.format,
                        usage: wgpu::TextureUsages::RENDER_ATTACHMENT
                            | wgpu::TextureUsages::COPY_SRC,
                        view_formats: &[],
                    }),
            )
        } else {
            None
        };
        let texture = frame
            .as_ref()
            .map(|frame| &frame.texture)
            .or(offscreen.as_ref())
            .ok_or("missing render target")?;
        let view = texture.create_view(&wgpu::TextureViewDescriptor::default());
        if let Some(sample)=&traced_passes {sample.mark(&mut encoder,2);}
        let encode_trace = crate::render_timeline::device_section(c"farmengine.encode-surface");
        prepared.encode_available(
            &self.graphics.device,
            &self.graphics.queue,
            &mut encoder,
            Some(&super::render_pipeline::MainTarget {
                color: &self.multisample_target.view,
                resolve: &view,
            }),
            self.gpu_profile.as_ref(),
            self.gpu_sample.as_ref(),
            self.scene.frame_upload_observation.as_mut(),
            &mut self.scene.visibility_work,
            &mut self.controller_pass_work,
        )?;
        drop(encode_trace);
        if let Some(sample)=&traced_passes {sample.mark(&mut encoder,3);sample.resolve(&mut encoder);}
        let work = prepared.finish()?;
        if self.media.private() && capture_path.is_some(){return Err("MEDIA_CAMERA_READBACK_FORBIDDEN".into());}
        self.media.draw(&mut encoder,&view,[self.graphics.config.width,self.graphics.config.height]);
        self.scene.probe_gpu_bytes = self.scene_pipeline.as_ref().map_or(0,|p|p.light_probe_payload_bytes());
        self.scene.visibility_work.main_submissions += work.main_submissions;
        self.scene.visibility_work.auxiliary_candidates += work.auxiliary_candidates;
        self.scene.visibility_work.auxiliary_culled += work.auxiliary_culled;
        self.scene.visibility_work.auxiliary_submissions += work.auxiliary_submissions;
        self.controller_pass_work.main_submissions += work.controller_submissions;
        if let Some(profile) = &mut self.gpu_profile {
            profile.capture_exposure(
                &self.graphics.device,
                &mut encoder,
                self.scene_pipeline.as_ref().and_then(|p|p.exposure_observation()),
            );
        }
        let readback = capture_path.map(|_| {
            let row_bytes = (self.graphics.config.width * 4).div_ceil(256) * 256;
            let buffer = self.graphics.device.create_buffer(&wgpu::BufferDescriptor {
                label: Some("player-window-smoke-readback"),
                size: u64::from(row_bytes) * u64::from(self.graphics.config.height),
                usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
                mapped_at_creation: false,
            });
            encoder.copy_texture_to_buffer(
                texture.as_image_copy(),
                wgpu::TexelCopyBufferInfo {
                    buffer: &buffer,
                    layout: wgpu::TexelCopyBufferLayout {
                        offset: 0,
                        bytes_per_row: Some(row_bytes),
                        rows_per_image: None,
                    },
                },
                wgpu::Extent3d {
                    width: self.graphics.config.width,
                    height: self.graphics.config.height,
                    depth_or_array_layers: 1,
                },
            );
            (buffer, row_bytes)
        });
        if let Some(sample) = &self.gpu_sample {
            sample.resolve(&mut encoder);
        }
        drop(encode_span);
        let commands = {
            let _phase = crate::render_timeline::resource_scope("render.encoder-finish");
            encoder.finish()
        };
        {
            let _phase = crate::render_timeline::resource_scope("render.submit");
            self.graphics.queue.submit(Some(commands));
            self.scene.resources.gpu.glyph_atlas.submitted(&self.graphics.queue);
        }
        if let Some(sample)=traced_passes {sample.submitted();}
        let _after_submit = crate::render_timeline::resource_scope("render.after-submit");
        if let Some(p)=self.scene_pipeline.as_mut() {p.submitted();}
        if let Some(sample) = &mut self.gpu_sample {
            sample.submitted();
        }
        if let Some(profile) = &mut self.gpu_profile {
            profile.submitted(self.graphics.device_generation);
        }
        if let (Some(path), Some((buffer, row_bytes))) = (capture_path, readback) {
            let (sender, receiver) = std::sync::mpsc::channel();
            buffer
                .slice(..)
                .map_async(wgpu::MapMode::Read, move |result| {
                    let _ = sender.send(result);
                });
            self.graphics
                .device
                .poll(wgpu::PollType::wait_indefinitely())
                .map_err(|error| error.to_string())?;
            receiver
                .recv_timeout(Duration::from_secs(5))
                .map_err(|error| error.to_string())?
                .map_err(|error| error.to_string())?;
            let mapped = buffer
                .slice(..)
                .get_mapped_range()
                .map_err(|error| error.to_string())?;
            let mut pixels = Vec::with_capacity(
                (self.graphics.config.width * self.graphics.config.height * 4) as usize,
            );
            for row in mapped.chunks_exact(row_bytes as usize) {
                pixels.extend_from_slice(&row[..(self.graphics.config.width * 4) as usize]);
            }
            if matches!(
                self.graphics.config.format,
                wgpu::TextureFormat::Bgra8Unorm | wgpu::TextureFormat::Bgra8UnormSrgb
            ) {
                for pixel in pixels.chunks_exact_mut(4) {
                    pixel.swap(0, 2);
                }
            }
            drop(mapped);
            buffer.unmap();
            let frame_image: RgbaImage = ImageBuffer::from_raw(
                self.graphics.config.width,
                self.graphics.config.height,
                pixels,
            )
            .ok_or_else(|| "invalid GPU readback dimensions".to_owned())?;
            frame_image
                .save(path)
                .map_err(|error| format!("GPU frame capture failed: {error}"))?;
        }
        if let Some(frame) = frame {
            {
                let _phase = crate::render_timeline::scope("render.present");
                self.graphics.present(frame);
                if let Some(entry) = &self.scene.entry { entry.presented(); }
                #[cfg(target_os="android")]
                self.scene.startup.presented()?;
            }
            if let Some(sample) = &mut self.gpu_sample {
                sample.presented();
            }
            if let Some(profile) = &mut self.gpu_profile {
                profile.presented();
            }
        }
        self.scene.visibility_last_frame = self.scene.visibility_work.since(visibility_before);
        self.scene.selected_animation_cadence.commit()?;
        Ok(FrameOutcome::Submitted)
    }
}
