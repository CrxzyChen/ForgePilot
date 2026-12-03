//! Complete Rendering owner. Presentation supplies detached inputs and explicit operations.
use crate::*;
use winit::{dpi::PhysicalSize, window::Window};
/// Opaque restoration capability. No renderer, scene or resource owners escape.
pub struct SurfaceResume { instance:wgpu::Instance, device_generation:u64, generation:u64 }
impl SurfaceResume { pub fn instance(&self) -> &wgpu::Instance { &self.instance } }
/// Construction policy and explicitly requested diagnostics; contains no GPU owners.
#[derive(Default)]
pub struct RenderingSettings {
    pub scene_entry: Option<crate::scene_entry::Admission>,
    pub camera_surface: Option<crate::camera_surface::CameraSurface>,
    pub shadow_focus: Option<crate::shadow::CameraFocus>,
    pub quality: crate::quality::Tier,
    pub resource_budget: crate::resource_budget::Policy,
    pub gpu_shadow_diagnostics: bool,
    pub renderer_sprite_diagnostics: bool,
    pub controller_material_diagnostics: bool,
    pub animation_upload_diagnostics: bool,
    pub renderer_target_diagnostics: bool,
    pub live_gpu_diagnostics: bool,
}

#[derive(Default)]
pub struct RenderingServer {
    media_generation:u64,
    media_closed:bool,
    surface_lifetime: crate::surface_lifetime::Lifetime,
    features: Option<crate::features::Request>,
    pub settings: RenderingSettings,
    pub(crate) renderer_observation: Option<renderer_diagnostics::Request>,
    pub(crate) upload_observation: Option<renderer_diagnostics::Request>,
    pub(crate) static_upload_observation: Option<renderer_diagnostics::Request>,
    pub(crate) controller_upload_observation: Option<renderer_diagnostics::Request>,
    pub(crate) frame_upload_observation: Option<renderer_diagnostics::Request>,
    pub(crate) mesh_upload_observation: Option<renderer_diagnostics::Request>,
    pub(crate) upload_render_attempt: u64,
    pub(crate) gpu_observation: Option<renderer_diagnostics::Request>,
    pub(crate) rendering: visual::render::RenderService,
    pub(crate) renderer: Option<Renderer>,
    pub(crate) device_recovery: device_recovery::Recovery,
    pub(crate) lost_gpu_profile_segments: Vec<Value>,
    scene_items: Option<visual::draw::ResidentDraws>,
    sprite_restore: Option<SpriteRestoreProbe>,
}

impl RenderingServer {
    /// Detached display-only pixels, never renderer handles or World inputs.
    pub fn media_frame(&mut self,frame:ai_game_core::media::Frame)->Result<(),String>{
        if self.media_closed{return Err("MEDIA_GPU_RETIRED".into());}
        if frame.generation<self.media_generation{return Err("MEDIA_GPU_STALE_GENERATION".into());}
        let renderer=self.renderer.as_mut().ok_or("MEDIA_GPU_NOT_READY")?;
        frame.validate()?;self.media_generation=frame.generation;
        renderer.media.upload(&renderer.graphics.device,&renderer.graphics.queue,renderer.graphics.config.format,frame)
    }
    pub fn media_clear(&mut self,generation:u64)->Result<(),String>{
        if generation<self.media_generation{return Err("MEDIA_GPU_STALE_GENERATION".into());}self.media_generation=generation;
        if let Some(renderer)=self.renderer.as_mut(){renderer.media.clear(generation)?;}Ok(())
    }
    pub fn media_observation(&self)->Value{self.renderer.as_ref().map_or(json!({"ready":false}),|r|{let mut v=r.media.report();v["ready"]=json!(true);v["deviceGeneration"]=json!(r.graphics.device_generation);v})}
    /// Synchronous native-surface retirement; CPU/scene/GPU ownership stays here.
    pub fn suspend_surface(&mut self) -> Result<Option<SurfaceResume>, String> {
        let generation=self.surface_lifetime.suspend()?;
        Ok(self.renderer.as_mut().map(|renderer| {
            drop(renderer.graphics.surface.take());
            SurfaceResume { instance:renderer.graphics.instance.clone(),
                device_generation:renderer.graphics.device_generation, generation }
        }))
    }
    /// A lease can only restore the exact suspended surface and GPU lifetimes.
    pub fn resume_surface(&mut self, lease:SurfaceResume, surface:wgpu::Surface<'static>, viewport:PhysicalSize<u32>) -> Result<(), String> {
        self.surface_lifetime.admit(lease.generation)?;
        let renderer=self.renderer.as_mut().ok_or("RENDER_SURFACE_OWNER_MISSING")?;
        if renderer.graphics.device_generation!=lease.device_generation {return Err("RENDER_SURFACE_GENERATION_STALE".into());}
        renderer.graphics.surface=Some(surface);renderer.resize(viewport);
        self.surface_lifetime.resume(lease.generation)
    }
    /// Startup may suspend before any renderer exists; no GPU lease exists then.
    pub fn resume_surface_startup(&mut self) -> Result<(), String> {
        if self.renderer.is_some() {return Err("RENDER_SURFACE_ALREADY_INITIALIZED".into());}
        if self.surface_lifetime.suspended() {
            let generation=self.surface_lifetime.suspend()?;self.surface_lifetime.resume(generation)?;
        }
        Ok(())
    }
    /// Cold default-window sizing; no device creation or runtime resolution adjustment.
    pub fn initial_window_extent(&self, requested: [u32; 2]) -> Result<Option<[u32; 2]>, String> {
        if self.renderer.is_some() || self.device_recovery.pending() {return Err("RENDER_FEATURE_COLD_SELECTION_REQUIRED".into());}
        self.features.as_ref().map(|request| request.initial_viewport(requested)).transpose()
    }
    pub fn select_features(&mut self,request:Option<crate::features::Request>)->Result<(),String> {
        if self.renderer.is_some() || self.device_recovery.pending() {return Err("RENDER_FEATURE_COLD_SELECTION_REQUIRED".into());}
        if let Some(request)=&request {request.validate()?;} self.features=request;Ok(())
    }
    /// Immutable semantic choice and copied facts, never backend inspection handles.
    pub fn feature_selection(&self)->Option<serde_json::Value> {
        self.renderer.as_ref().and_then(|r|r.feature_selection.as_ref().map(|s|serde_json::json!({"selection":s,"deviceGeneration":r.graphics.device_generation,"quality":self.settings.quality.name()})))
    }
    /// Copied device facts only; no backend ownership escapes the service.
    pub fn capability_snapshot(&self) -> Option<ai_game_platform_api::capabilities::Snapshot> {
        self.renderer.as_ref().map(|r| r.graphics.capability_snapshot())
    }
    #[cfg(feature = "inspection")]
    pub fn inspect_renderer(&self) -> &Option<Renderer> {
        &self.renderer
    }
    #[cfg(feature = "inspection")]
    pub fn inspect_renderer_mut(&mut self) -> &mut Option<Renderer> {
        &mut self.renderer
    }
    #[cfg(feature = "inspection")]
    pub fn inspect_draws(&self) -> &Option<ResidentDraws> {
        &self.scene_items
    }
    pub fn controller_frame(&self) -> Option<&Arc<controller_frame::ControllerFrame>> {
        self.rendering.frame.as_ref()
    }
    pub fn shared_versions(&self) -> Arc<draw_source::Versions> {
        self.rendering.resources.meshes.shared_versions()
    }
    pub fn controller_presentation_report(&self) -> Option<Value> {
        self.rendering.presentation.as_ref().map(|p| p.report())
    }
    pub fn has_controller_presentation(&self) -> bool {
        self.rendering.presentation.is_some()
    }
    pub fn controller_work(&self) -> Option<native_controller_residency::Work> {
        self.rendering.presentation.as_ref().map(|p| p.work())
    }
    pub fn controller_output_count(&self) -> usize {
        self.renderer
            .as_ref()
            .expect("diagnostic renderer")
            .scene
            .controller_output_keys
            .len()
    }
    pub fn draw_frame(&self) -> u64 {
        self.rendering.draw_frame
    }
    pub fn adapter_info(&self) -> Option<&wgpu::AdapterInfo> {
        self.renderer.as_ref().map(|r| &r.graphics.adapter_info)
    }
    pub fn initialize_offscreen(
        &mut self,
        width: u32,
        height: u32,
        live_diagnostics: bool,
    ) -> Result<(), String> {
        if self.features.is_some() {
            if width==0 || height==0 || width>4096 || height>4096 {return Err("OBSERVATION_VIEWPORT_BUDGET: expected 1..4096 pixels per axis".into());}
            let instance=ai_game_platform_drivers::graphics::Graphics::offscreen_instance()?;
            let previous=self.settings.live_gpu_diagnostics;
            self.settings.live_gpu_diagnostics=live_diagnostics;
            let result=self.initialize_device(instance,None,None,true,PhysicalSize::new(width,height),None,None);
            self.settings.live_gpu_diagnostics=previous;
            return result;
        }
        self.renderer = Some(if live_diagnostics {
            pollster::block_on(Renderer::create(
                ai_game_platform_drivers::graphics::Graphics::offscreen_instance()?,
                None,
                true,
                width,
                height,
                None,
                true,
            ))?
        } else {
            pollster::block_on(Renderer::offscreen(width, height))?
        });
        Ok(())
    }
    pub fn observe_controller_gpu(&mut self, request: renderer_diagnostics::Request) {
        self.renderer
            .as_mut()
            .expect("diagnostic renderer")
            .controller_gpu_observation
            .accept(request);
    }
    pub fn controller(&self) -> Option<Arc<native_controller_resources::Batch>> {
        self.rendering.resources.controller.clone()
    }
    pub fn install_controller(
        &mut self,
        controller: Option<Arc<native_controller_resources::Batch>>,
    ) {
        self.rendering.resources.controller = controller;
    }
    pub fn install_frame(&mut self, frame: Option<Arc<controller_frame::ControllerFrame>>) {
        self.rendering.frame = frame;
    }
    pub fn set_full_reference(&mut self, enabled: bool) {
        self.rendering.full_reference = enabled;
    }
    pub fn controller_report(&self) -> &Option<Value> {
        &self.rendering.report
    }
    pub fn take_controller_report(&mut self) -> Option<Value> {
        self.rendering.report.take()
    }
    pub fn mesh_report(&self) -> Value {
        self.rendering.resources.meshes.report()
    }
    pub fn drop_renderer(&mut self) {
        self.renderer.take();
    }
    pub fn renderer_released(&self) -> bool {
        self.renderer.is_none()
    }
    pub fn recovery_attempts(&self) -> u32 {
        self.device_recovery.attempts()
    }
    pub fn replace_controller(&mut self, frame: Option<Arc<controller_frame::ControllerFrame>>) {
        self.rendering.replace_shared(frame, self.renderer.as_mut());
    }
    pub fn retire_controller(&mut self) {
        self.rendering.retire(self.renderer.as_mut());
    }
    pub fn release_presentation(&mut self) {
        self.rendering.discard_device_state();
        if let Some(renderer) = &mut self.renderer {
            renderer.release_presentation_resources();
        }
    }
    pub fn replace_offscreen_scene(
        &mut self,
        snapshot: &Value,
        controller: Option<&controller_frame::ControllerFrame>,
    ) -> Result<Option<Value>, String> {
        if let Some(renderer) = &mut self.renderer {
            let items = self
                .rendering
                .resources
                .replacement_items(snapshot, controller)?;
            if let Some(p)=renderer.scene_pipeline.as_mut() {p.cancel_materials();}
            return Ok(Some(renderer.scene.replace_native_scene_resources(&items)));
        }
        Ok(None)
    }
    pub fn adapter_observation(&self) -> Option<String> {
        self.renderer
            .as_ref()
            .map(|r| format!("{:?}", r.graphics.adapter_info))
    }
    pub fn surface_observation(&self) -> Option<Value> {
        self.renderer.as_ref().and_then(|r|r.graphics.surface.as_ref().map(|_|json!({
  "presentMode":format!("{:?}",r.graphics.config.present_mode),
  "desiredMaximumFrameLatency":r.graphics.config.desired_maximum_frame_latency,
  "format":format!("{:?}",r.graphics.config.format),"width":r.graphics.config.width,"height":r.graphics.config.height})))
    }
    pub fn finish_gpu_profile(&self, deadline: Instant) -> Value {
        let mut report = match &self.renderer {
            Some(renderer) => match &renderer.gpu_profile {
                Some(profile) => profile.finish(
                    &renderer.graphics.device,
                    &renderer.graphics.queue,
                    deadline,
                ),
                None => {
                    json!({"status":"NOT_AVAILABLE","reason":"TIMESTAMP_QUERY_UNSUPPORTED","samples":[]})
                }
            },
            None => json!({"status":"NOT_AVAILABLE","reason":"RENDERER_UNAVAILABLE","samples":[]}),
        };
        if !self.lost_gpu_profile_segments.is_empty() {
            report["status"] = json!("INCOMPLETE");
            report["lostSegments"] = json!(self.lost_gpu_profile_segments);
        }
        report
    }
    pub fn has_renderer(&self) -> bool {
        self.renderer.is_some()
    }
    pub fn restore_surface(
        &mut self,
        surface: Option<wgpu::Surface<'static>>,
        generation: u64,
        viewport: PhysicalSize<u32>,
    ) -> Result<(), String> {
        if self.surface_lifetime.suspended() {return Err("RENDER_SURFACE_SUSPENDED".into());}
        let renderer = self
            .renderer
            .as_mut()
            .ok_or("RENDER_SURFACE_OWNER_MISSING")?;
        if renderer.graphics.device_generation != generation {
            return Err("RENDER_SURFACE_GENERATION_STALE".into());
        }
        renderer.graphics.surface = surface;
        renderer.resize(viewport);
        Ok(())
    }
    pub fn resize(&mut self, size: PhysicalSize<u32>) {
        if let Some(r) = &mut self.renderer {
            r.resize(size);
        }
    }
    pub fn set_wake(&mut self, wake: ai_game_platform_api::wait::Wake) {
        if let Some(r) = &mut self.renderer {
            r.set_wake(wake);
        }
    }
    pub fn visibility_work(&self) -> Option<crate::visibility::Work> {
        self.renderer
            .as_ref()
            .map(|r| r.scene.visibility_last_frame)
    }
    pub fn surface_recovery(&self) -> Option<(wgpu::Instance, u64)> {
        self.renderer
            .as_ref()
            .map(|r| (r.graphics.instance.clone(), r.graphics.device_generation))
    }
    pub fn pending(&self) -> bool {
        self.device_recovery.pending()
            || self
                .rendering
                .presentation
                .as_ref()
                .is_some_and(|p| p.pending())
    }
    pub fn deadline(&self) -> Option<Instant> {
        self.rendering
            .presentation
            .as_ref()
            .and_then(|p| p.deadline())
    }
    pub fn expire_pending(&mut self, now: Instant) -> Result<(), String> {
        self.rendering.expire_pending(now)
    }
    pub fn needs_temporal_frame(&self) -> bool {
        self.renderer
            .as_ref()
            .is_some_and(|r| r.needs_temporal_frame())
    }
    pub fn set_presentation_clock(&mut self, now: Instant, paused: bool, epoch: u64) {
        if let Some(r) = &mut self.renderer {
            r.set_presentation_clock(now, paused, epoch);
        }
    }
    pub fn install_shared(
        &mut self,
        frame: Option<Arc<controller_frame::ControllerFrame>>,
        versions: Arc<draw_source::Versions>,
    ) {
        self.rendering.install_shared(frame, versions);
    }
    pub fn invalidate_inputs(&mut self, count: u64) {
        self.rendering.invalidate_inputs(count);
    }
    pub fn clear_frame(&mut self) {
        self.rendering.frame = None;
        self.rendering.resources.meshes.install(None);
    }
    pub fn hide(&mut self) {
        self.rendering.discard_device_state();
        if let Some(r) = &mut self.renderer {
            r.scene.release_controller_outputs();
        }
    }
    pub fn cancel_inactive_observation(&mut self) {
        if self
            .renderer_observation
            .as_ref()
            .is_some_and(|request| !request.active())
        {
            self.renderer_observation.take();
        }
    }
    pub fn retire_ui(&mut self) -> Option<usize> {
        self.renderer
            .as_mut()
            .map(|r| crate::ui_raster_v2::retire(&mut r.scene.resources))
    }
    pub fn retire(&mut self) -> Option<Value> {
        self.media_closed=true;
        let _=self.media_clear(self.media_generation);
        self.rendering.retire(self.renderer.as_mut());
        self.renderer.as_mut().map(|r| {
   r.release_presentation_resources();
   let mut value=json!({"uploads":r.scene.resources.upload_observation(),"materials":r.scene_pipeline.as_ref().map(|p|p.material_observation()),"payloadBytes":r.scene.observed_owned_resource_gpu_payload_bytes().ok()});
   if r.scene.resources.gpu.glyph_atlas.work.pages_created>0 {value["glyphAtlas"]=r.scene.resources.gpu.glyph_atlas.observation();} value
  })
    }
    pub fn quality_targets(&self) -> Result<Option<Value>, String> {
        self.renderer
            .as_ref()
            .and_then(|r| r.scene_pipeline.as_ref())
            .map(|p| p.quality_targets())
            .transpose()
    }
    pub fn close_recovery(&mut self) {
        self.device_recovery.close();
    }
    pub fn resource_observation(&self) -> Option<Value> {
        self.renderer.as_ref().map(|renderer| { let mut value = json!({"uploads":renderer.scene.resources.upload_observation(),"materialPipelines":renderer.scene_pipeline.as_ref().map(|p|p.material_observation()),"meshWork":renderer.scene.resources.gpu.static_resource_work,"resourceDemandWork":renderer.scene.resources.gpu.demand.work,"instancePreparationWork":renderer.scene.mesh_instances.preparation_work,"meshReads":renderer.scene.resources.content.mesh_reads.as_ref().map(|lane|&lane.work),"textureReads":renderer.scene.resources.content.texture_reads.as_ref().map(|lane|&lane.work),"textureWork":renderer.scene.resources.gpu.static_texture_work,"residentMeshEntries":renderer.scene.resources.gpu.mesh_cache.len(),"residentTextureEntries":renderer.scene.resources.gpu.texture_cache.len(),"ownedPayloadBytes":renderer.scene.observed_owned_resource_gpu_payload_bytes().ok(),"scope":"before retirement; tracked payload, not physical VRAM"}); if renderer.scene.resources.gpu.glyph_atlas.work.pages_created>0 {value["glyphAtlas"]=renderer.scene.resources.gpu.glyph_atlas.observation();} value })
    }
    pub fn initialize_device(
        &mut self,
        instance: wgpu::Instance,
        window: Option<Arc<Window>>,
        surface: Option<wgpu::Surface<'static>>,
        capture: bool,
        viewport: PhysicalSize<u32>,
        profile: Option<u32>,
        wake: Option<ai_game_platform_api::wait::Wake>,
    ) -> Result<(), String> {
        let mut renderer = pollster::block_on(Renderer::create_selected(
            instance,
            window,
            surface,
            capture,
            viewport.width.max(1),
            viewport.height.max(1),
            profile,
            self.settings.live_gpu_diagnostics,
            self.features.clone(),
        ))?;
        renderer.set_quality(self.settings.quality);
        self.settings.resource_budget.install(&mut renderer)?;
        if let Some(wake) = wake {
            renderer.set_wake(wake);
        }
        self.renderer = Some(renderer);
        Ok(())
    }
    pub fn diagnostic(&mut self, event: DiagnosticRequest) {
        use DiagnosticRequest::*;
        match event {
            ControllerGpu(request) => {
                if self.rendering.resources.controller.is_none() {
                    request.fulfill(|| Err("PLAYER_CONTROL_CONTROLLER_UNAVAILABLE".into()));
                } else if let Some(renderer) = &mut self.renderer {
                    renderer.controller_gpu_observation.accept(request);
                } else {
                    request.fulfill(|| Err("PLAYER_CONTROL_RENDERER_UNAVAILABLE".into()));
                }
            }
            RendererGpu(r) => renderer_diagnostics::accept(&mut self.gpu_observation, r),
            FrameUploads(r) => renderer_diagnostics::accept(&mut self.frame_upload_observation, r),
            ControllerUploads(r) => {
                renderer_diagnostics::accept(&mut self.controller_upload_observation, r)
            }
            MeshUploads(r) => renderer_diagnostics::accept(&mut self.mesh_upload_observation, r),
            StaticUploads(r) => {
                renderer_diagnostics::accept(&mut self.static_upload_observation, r)
            }
            RendererUploads(r) => renderer_diagnostics::accept(&mut self.upload_observation, r),
            RendererResources(r) => renderer_diagnostics::accept(&mut self.renderer_observation, r),
        }
    }
}

pub enum DiagnosticRequest {
    ControllerGpu(renderer_diagnostics::Request),
    RendererGpu(renderer_diagnostics::Request),
    FrameUploads(renderer_diagnostics::Request),
    ControllerUploads(renderer_diagnostics::Request),
    MeshUploads(renderer_diagnostics::Request),
    StaticUploads(renderer_diagnostics::Request),
    RendererUploads(renderer_diagnostics::Request),
    RendererResources(renderer_diagnostics::Request),
}
// Diagnostic-only, one pending restore; no retained render items or GPU owners.
struct SpriteRestoreProbe {
    source: Value,
    after_retention: native_sprite_instances::Work,
    attempts: u64,
    first_attempt: Option<Value>,
}
fn sprite_restore_source(snapshot: &Value) -> Value {
    json!({"session":snapshot["sessionId"].as_str().filter(|s|s.len()<=4096),
        "generation":snapshot["generation"].as_u64(),"tick":snapshot["tick"].as_u64()})
}
fn sprite_count(items: &[RenderItem]) -> usize {
    items
        .iter()
        .filter(|item| matches!(item, RenderItem::Sprite(_)))
        .count()
}
fn sprite_work_delta(
    before: native_sprite_instances::Work,
    after: native_sprite_instances::Work,
) -> Value {
    // A reset stays visible as null, never disguised as a zero-work interval.
    json!({"bufferAllocations":after.buffer_allocations.checked_sub(before.buffer_allocations),
        "bufferReleases":after.buffer_releases.checked_sub(before.buffer_releases),
        "outputUploads":after.output_uploads.checked_sub(before.output_uploads),
        "outputBytes":after.output_bytes.checked_sub(before.output_bytes),
        "uploadBatches":after.upload_batches.checked_sub(before.upload_batches)})
}

impl RenderingServer {
    pub fn cancel_sprite_restore(&mut self, status: &'static str) {
        if let Some(probe) = self.sprite_restore.take() {
            crate::render_timeline::restore_sprite_event(
                json!({"kind":"native-restore-sprite-cost/1",
                "stage":"no-complete-frame","status":status,"source":probe.source,"attempts":probe.attempts,
                "detailedAttemptLimit":16,"detailedAttemptsOmitted":probe.attempts.saturating_sub(16),
                "firstAttempt":probe.first_attempt,"atNs":crate::render_timeline::clock()}),
            );
        }
    }
}

use gpu_wgpu::drawing::default_scene3d_uniform;
use visual::draw::{RenderItem, ResidentDraws};
use visual::snapshot::{snapshot_3d_clear, snapshot_camera, snapshot_scene3d_with_surface};
pub struct FrameExecution {
    pub rendered: Result<bool, String>,
    pub resources_pending: bool,
    pub surface: bool,
    pub observation: Option<Value>,
}
impl RenderingServer {
    pub fn render_frame<S: draw_source::DrawSource + serde::Serialize>(
        &mut self,
        source: &S,
        ui_items: &[RenderItem],
        tick: u64,
        asset_root: &Path,
        capture: Option<&Path>,
        clock: impl FnOnce() -> Option<(Instant, bool, u64)>,
        autonomous: bool,
        begin_observation: impl FnOnce() -> Option<Value>,
    ) -> Option<FrameExecution> {
        let demand_span = crate::render_timeline::resource_scope("render.demand");
        let items_span = crate::render_timeline::scope("demand.items");
        let snapshot = source.header();
        let parse_trace = crate::render_timeline::device_section(c"farmengine.project-draws");
        let items = if let Some(items) = self.scene_items.take() {
            crate::render_timeline::point("demand.scene-reused", tick);
            Ok(items)
        } else {
            self.rendering
                .items(source)
                .map(|scene| ResidentDraws::new(scene, ui_items))
        };
        drop(parse_trace);
        let scene_len = items.as_ref().map_or(0, ResidentDraws::scene_len);
        drop(items_span);
        let mut resources_pending = false;
        if let Some(renderer) = &mut self.renderer {
            let camera = snapshot_camera(
                snapshot,
                renderer.graphics.config.width,
                renderer.graphics.config.height,
            );
            let scene3d = Some(snapshot).map_or_else(
                || Ok(default_scene3d_uniform()),
                |snapshot| {
                    snapshot_scene3d_with_surface(
                        snapshot,
                        renderer.graphics.config.width,
                        renderer.graphics.config.height,
                        self.settings.camera_surface.as_ref(),
                    )
                },
            );
            if let Some(snapshot) = Some(snapshot) {
                renderer.clear_color = snapshot_3d_clear(snapshot);
            }
            let shadow =
                Some(snapshot).map_or(Ok(None), crate::shadow::ShadowSettings::from_snapshot);
            let observation = begin_observation();
            if let (Some(profile), Some(observation)) = (&mut renderer.gpu_profile, &observation) {
                profile.observe(observation.clone());
            }
            let upload_request = self.upload_observation.take().filter(|r| r.active());
            self.upload_render_attempt = self.upload_render_attempt.saturating_add(1);
            if let Some(request) = &upload_request {
                renderer.scene.sprite_instances.observation =
                    Some(sprite_upload_events::Capture::new(
                        Some(snapshot),
                        renderer.graphics.device_generation,
                        self.upload_render_attempt,
                        Some(request.activity()),
                    ));
            }
            let static_request = self.static_upload_observation.take().filter(|r| r.active());
            if let Some(request) = &static_request {
                renderer.scene.static_upload_observation =
                    Some(static_upload_events::Capture::new(
                        Some(snapshot),
                        renderer.graphics.device_generation,
                        self.upload_render_attempt,
                        Some(request.activity()),
                    ));
            }
            let controller_request = self
                .controller_upload_observation
                .take()
                .filter(|r| r.active());
            if let Some(request) = &controller_request {
                let capture = controller_upload_events::Capture::new(
                    Some(snapshot),
                    renderer.graphics.device_generation,
                    self.upload_render_attempt,
                    Some(request.activity()),
                );
                renderer.controller_upload_observation =
                    Some(if self.settings.controller_material_diagnostics {
                        capture.with_materials()
                    } else {
                        capture
                    });
            }
            let mesh_request = self.mesh_upload_observation.take().filter(|r| r.active());
            if let Some(request) = &mesh_request {
                let observed = Some(serde_json::to_value(source).expect("Value serialization"));
                renderer.scene.mesh_upload_observation = Some(mesh_upload_events::Capture::new(
                    observed.as_ref(),
                    renderer.graphics.device_generation,
                    self.upload_render_attempt,
                    Some(request.activity()),
                ));
            }
            let frame_request = self.frame_upload_observation.take().filter(|r| r.active());
            if let Some(request) = &frame_request {
                renderer.scene.frame_upload_observation = Some(frame_upload_events::Capture::new(
                    Some(snapshot),
                    renderer.graphics.device_generation,
                    self.upload_render_attempt,
                    Some(request.activity()),
                ));
            }
            if self.settings.animation_upload_diagnostics
                && let Some(trace) = &mut renderer.scene.frame_upload_observation
            {
                trace.include_animation();
            }
            let sprite_before = self
                .sprite_restore
                .as_ref()
                .and_then(|_| items.as_ref().ok())
                .map(|items| {
                    (
                        renderer.scene.sprite_instances.live_slots(),
                        renderer.scene.sprite_instances.work,
                        sprite_count(&items[..scene_len]),
                        sprite_count(&items[scene_len..]),
                    )
                });
            drop(demand_span);
            if let Some(probe) = &self.sprite_restore {
                crate::render_timeline::restore_sprite_detail(probe.attempts < 16);
            }
            let rendered = items.as_ref().map_err(Clone::clone).and_then(|items| {
                        shadow.and_then(|mut settings| {
                            scene3d.and_then(|scene3d| {
                                {let _phase=crate::render_timeline::resource_scope("render.configure-scene");
                                renderer.configure_scene_output(Some(source as &dyn crate::draw_source::DrawSource))?;}
                                let range = match (&self.settings.shadow_focus, &mut settings) {
                                    (Some(policy), Some(settings)) => policy.apply(settings, snapshot, scene3d.view_projection, scene3d.camera_position)?,
                                    _ => None,
                                };
                                renderer.set_frame_shadows(settings, range);
                                if let Some((now, paused, epoch)) = clock() { renderer.set_presentation_clock(now, paused, epoch); }
                                {let _phase=crate::render_timeline::scope("render.controller");
                                if renderer.scene.entry.is_none() && let Some(entry) = &self.settings.scene_entry {
                                    entry.begin();
                                    renderer.scene.entry = Some(entry.clone());
                                }
                                if !self.rendering.prepare(renderer, &items, &scene3d)? {
                                    renderer.draw_entry_loading()?;
                                    return Ok(false);
                                }}
                                if let Some(request) = self.gpu_observation.take() {
                                    let source = Some(snapshot);
                                    let observation = json!({"tick":tick,"frame":self.rendering.draw_frame.saturating_add(1),"deviceGeneration":renderer.graphics.device_generation,"backend":format!("{:?}",renderer.graphics.adapter_info.backend),
                                        "sourceTick":source.and_then(|s|s["tick"].as_u64()),"sourceSession":source.and_then(|s|s["sessionId"].as_str()),"sourceGeneration":source.and_then(|s|s["generation"].as_u64())});
                                    renderer.gpu_sample = if self.settings.gpu_shadow_diagnostics {
                                        renderer_gpu_diagnostics::Sample::arm_with_shadow(&renderer.graphics.device, &renderer.graphics.queue, request, observation)
                                    } else {
                                        renderer_gpu_diagnostics::Sample::arm(&renderer.graphics.device, &renderer.graphics.queue, request, observation)
                                    };
                                }
                                let outcome = renderer.render_with_publication(items, camera, scene3d, asset_root, capture, capture.is_some(),
                                    |renderer|self.rendering.publish_for_draw(renderer))?;
                                if outcome == crate::gpu_wgpu::renderer::FrameOutcome::ResourcesPending {
                                    renderer.draw_entry_loading()?;
                                }
                                if outcome==crate::gpu_wgpu::renderer::FrameOutcome::ResourcesPending && autonomous{
                                    resources_pending = true;
                                    crate::render_timeline::mark("render.resource-deferred");
                                }
                                let presented=outcome==crate::gpu_wgpu::renderer::FrameOutcome::Submitted;
                                if !presented { renderer_gpu_diagnostics::Sample::fail(&mut renderer.gpu_sample, "PLAYER_CONTROL_GPU_FRAME_DEFERRED"); }
                                if presented && renderer.graphics.surface.is_some() {
                                    if let Some(request) = self.renderer_observation.take() {
                                        request.fulfill(|| {
                                            let sample = if self.settings.renderer_target_diagnostics { renderer_diagnostics::snapshot_with_frame_targets } else if self.settings.renderer_sprite_diagnostics { renderer_diagnostics::snapshot_with_sprites } else { renderer_diagnostics::snapshot };
                                            sample(renderer, &items, tick, self.rendering.draw_frame.saturating_add(1), Some(snapshot))
                                        });
                                    }
                                }
                                Ok(presented)
                            })
                        })
                    });
            if self.sprite_restore.is_some() {
                crate::render_timeline::restore_sprite_detail(false);
            }
            if let (Some(probe), Some((pool, work, scene_sprites, ui_sprites))) =
                (&mut self.sprite_restore, sprite_before)
            {
                probe.attempts = probe.attempts.saturating_add(1);
                let source = Some(sprite_restore_source(snapshot)).unwrap_or(Value::Null);
                let matching = source["session"].is_string()
                    && source["generation"].is_u64()
                    && source["session"] == probe.source["session"]
                    && source["generation"] == probe.source["generation"]
                    && source["tick"]
                        .as_u64()
                        .zip(probe.source["tick"].as_u64())
                        .is_some_and(|(now, restored)| now >= restored);
                let submitted = rendered.as_ref().is_ok_and(|presented| *presented)
                    && renderer.graphics.surface.is_some();
                let complete = submitted && renderer.scene.deferred_objects.is_empty() && matching;
                let after = renderer.scene.sprite_instances.work;
                let attempt = json!({"tick":tick,"atNs":crate::render_timeline::clock(),"source":source,
                    "deviceGeneration":renderer.graphics.device_generation,"matchingRestoredSource":matching,
                    "submitted":submitted,"complete":complete,"failed":rendered.is_err(),
                    "deferredObjects":renderer.scene.deferred_objects.len(),"sceneSprites":scene_sprites,"uiSprites":ui_sprites,
                    "poolBefore":pool,"poolAfter":renderer.scene.sprite_instances.live_slots(),
                    "workBefore":work,"workAfter":after,"workDelta":sprite_work_delta(work,after)});
                if complete {
                    let probe = self
                        .sprite_restore
                        .take()
                        .expect("pending restore diagnostic");
                    crate::render_timeline::restore_sprite_event(
                        json!({"kind":"native-restore-sprite-cost/1",
                        "stage":"first-complete-frame","status":"COMPLETE_SUBMITTED","source":probe.source,
                        "attempts":probe.attempts,"detailedAttemptLimit":16,"detailedAttemptsOmitted":probe.attempts.saturating_sub(16),
                        "firstAttempt":probe.first_attempt,"completeAttempt":attempt,
                        "sinceRetentionWorkDelta":sprite_work_delta(probe.after_retention,after),
                        "scope":"CPU upload calls and tracked payload; not GPU completion or physical VRAM"}),
                    );
                } else if probe.first_attempt.is_none() {
                    probe.first_attempt = Some(attempt);
                }
            }
            if let Ok(items) = items {
                self.scene_items = Some(items);
            }
            if let Some(request) = frame_request {
                let captured = renderer.scene.frame_upload_observation.take();
                request.fulfill(|| {
                    captured
                        .ok_or_else(|| "PLAYER_CONTROL_FRAME_UPLOADS_UNAVAILABLE".to_owned())
                        .and_then(|trace| trace.finish(&rendered))
                });
            }
            if let Some(request) = controller_request {
                let captured = renderer.controller_upload_observation.take();
                request.fulfill(|| {
                    captured
                        .ok_or_else(|| "PLAYER_CONTROL_CONTROLLER_UPLOADS_UNAVAILABLE".to_owned())
                        .and_then(|trace| trace.finish(&rendered))
                });
            }
            if let Some(request) = mesh_request {
                let captured = renderer.scene.mesh_upload_observation.take();
                request.fulfill(|| {
                    captured
                        .ok_or_else(|| "PLAYER_CONTROL_MESH_UPLOADS_UNAVAILABLE".to_owned())
                        .and_then(|trace| trace.finish(&rendered))
                });
            }
            if let Some(request) = static_request {
                let captured = renderer.scene.static_upload_observation.take();
                request.fulfill(|| {
                    captured
                        .ok_or_else(|| "PLAYER_CONTROL_STATIC_UPLOADS_UNAVAILABLE".to_owned())
                        .and_then(|trace| trace.finish(&rendered))
                });
            }
            if let Some(request) = upload_request {
                let captured = renderer.scene.sprite_instances.observation.take();
                request.fulfill(|| {
                    captured
                        .ok_or_else(|| "PLAYER_CONTROL_UPLOADS_UNAVAILABLE".to_owned())
                        .and_then(|trace| trace.finish(&rendered))
                });
            }
            return Some(FrameExecution {
                rendered,
                resources_pending,
                surface: renderer.graphics.surface.is_some(),
                observation,
            });
        }
        None
    }
}

impl RenderingServer {
    pub fn replace_scene(
        &mut self,
        snapshot: &Value,
        controller: Option<&controller_frame::ControllerFrame>,
        tick: u64,
    ) -> Result<Option<Value>, String> {
        let mut receipt = None;
        if let Some(renderer) = &mut self.renderer {
            let items = self
                .rendering
                .resources
                .replacement_items(snapshot, controller)?;
            let sprite_before = crate::render_timeline::restore_sprite_enabled().then(|| {
                (
                    renderer.scene.sprite_instances.live_slots(),
                    renderer.scene.sprite_instances.work,
                    sprite_count(&items),
                )
            });
            if let Some(p)=renderer.scene_pipeline.as_mut() {p.cancel_materials();}
            receipt = Some(renderer.scene.begin_native_scene_restore(&items));
            if let Some(entry) = &self.settings.scene_entry {
                entry.begin();
                renderer.scene.entry_progress = (0, 0);
            }
            if let Some((pool, work, scene_sprites)) = sprite_before {
                let after = renderer.scene.sprite_instances.work;
                let source = sprite_restore_source(snapshot);
                crate::render_timeline::restore_sprite_event(
                    json!({"kind":"native-restore-sprite-cost/1",
                    "stage":"replacement-retain","source":source,"tick":tick,"atNs":crate::render_timeline::clock(),
                    "deviceGeneration":renderer.graphics.device_generation,"sceneItems":items.len(),"sceneSprites":scene_sprites,
                    "poolBefore":pool,"poolAfter":renderer.scene.sprite_instances.live_slots(),
                    "workBefore":work,"workAfter":after,"workDelta":sprite_work_delta(work,after)}),
                );
                self.sprite_restore = Some(SpriteRestoreProbe {
                    source,
                    after_retention: after,
                    attempts: 0,
                    first_attempt: None,
                });
            }
            if let Some(presentation) = &mut self.rendering.presentation {
                presentation.detach(renderer);
            }
        }

        Ok(receipt)
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum RecoveryProgress {
    Ready,
    Pending,
    Completed,
}
impl RenderingServer {
    pub fn poll_device(&self) -> Result<(), String> {
        if let Some(renderer) = &self.renderer
            && let Err(error) = renderer.graphics.device.poll(wgpu::PollType::Poll)
            && !renderer.graphics.health.lost()
        {
            return Err(format!("RENDER_DEVICE_POLL: {error}"));
        }
        Ok(())
    }
    pub fn device_lost(&self) -> bool {
        self.renderer
            .as_ref()
            .is_some_and(|r| r.graphics.health.lost())
    }
    pub fn begin_recovery(
        &mut self,
        profile_limit: Option<u32>,
        boundary: impl FnOnce(),
    ) -> Result<(), String> {
        self.rendering.resources.meshes.install(None);
        let mut previous = self.renderer.take().expect("lost renderer exists");
        renderer_gpu_diagnostics::Sample::fail(
            &mut previous.gpu_sample,
            "PLAYER_CONTROL_GPU_DEVICE_LOST",
        );
        previous
            .controller_gpu_observation
            .fail("PLAYER_CONTROL_GPU_DEVICE_LOST");
        if let Some(request) = self.gpu_observation.take() {
            request.fulfill(|| Err("PLAYER_CONTROL_GPU_DEVICE_LOST".into()));
        }
        if let Some(profile) = &previous.gpu_profile {
            self.lost_gpu_profile_segments
                .push(profile.unavailable("DEVICE_GENERATION_LOST_BEFORE_READBACK"));
        } else if profile_limit.is_some() {
            self.lost_gpu_profile_segments.push(json!({"status":"NOT_AVAILABLE",
                            "reason":"LOST_DEVICE_TIMESTAMP_QUERY_UNSUPPORTED","deviceGeneration":previous.graphics.device_generation,"samples":[]}));
        }
        boundary();
        self.rendering.discard_device_state();
        self.device_recovery.begin(previous)
    }
    pub fn poll_recovery(&mut self, size: PhysicalSize<u32>) -> Result<RecoveryProgress, String> {
        if !self.device_recovery.pending() {
            return Ok(RecoveryProgress::Ready);
        }
        match self.device_recovery.poll()? {
            Some(mut renderer) => {
                renderer.set_quality(self.settings.quality);
                renderer.resize(size);
                self.renderer = Some(renderer);
                Ok(RecoveryProgress::Completed)
            }
            None => Ok(RecoveryProgress::Pending),
        }
    }
    pub fn frame_identity(&self) -> Option<&native_controller_residency::Identity> {
        self.rendering.frame.as_ref().map(|f| &f.identity)
    }
    pub fn device_generation(&self) -> Option<u64> {
        self.renderer.as_ref().map(|r| r.graphics.device_generation)
    }
    pub fn invalidate_draws(&mut self) {
        self.scene_items = None;
    }
    pub fn replace_ui(&mut self, ui: &[RenderItem]) {
        if let Some(items) = &mut self.scene_items {
            items.replace_ui(ui);
        }
    }
    pub fn presented(&mut self) {
        self.rendering.presented();
    }
    pub fn presentation_observation(&self, applied_inputs: u64) -> Value {
        let renderer = self.renderer.as_ref().expect("submitted renderer");
        json!({"appliedInputs":applied_inputs,
    "width":renderer.graphics.config.width,"height":renderer.graphics.config.height,"visibility":"NOT_MEASURED", "resourceDeferredObjects":renderer.scene.deferred_objects,
    "resourceLodHandoff":{"heldObjects":renderer.scene.lod_handoff.held,"blendingObjects":renderer.scene.lod_handoff.blending},
    "controller":self.rendering.presentation.as_ref().map(|p|p.report())})
    }
    pub fn destroy_device(&self) {
        if let Some(r) = &self.renderer {
            r.graphics.health.destroy(&r.graphics.device);
        }
    }
    pub fn collect_submitted(&mut self) -> Result<(), String> {
        if let Some(r) = &mut self.renderer {
            self.rendering.collect_submitted(r)?;
        }
        Ok(())
    }
}

impl RenderingServer {
    pub fn poll_observations(&mut self) {
        if let Some(renderer) = &mut self.renderer {
            renderer_gpu_diagnostics::Sample::poll(&mut renderer.gpu_sample);
            if renderer.controller_gpu_observation.occupied() {
                let scope = self.rendering.frame.as_ref().map(|frame| {
                    controller_gpu_diagnostics::source_scope(&frame.identity, &frame.catalog)
                });
                renderer.controller_gpu_observation.poll(scope.as_ref());
            }
        }
        if self.gpu_observation.as_ref().is_some_and(|r| !r.active()) {
            self.gpu_observation.take();
        }
    }
}

impl RenderingServer {
    pub fn residency_observation(&self) -> Option<Value> {
        self.renderer.as_ref().map(|renderer| {

                let mesh_payload_bytes={let mut allocations=std::collections::BTreeSet::new();renderer.scene.resources.gpu.mesh_cache.values().flat_map(|binding|binding.payload_allocations()).filter(|(id,_)|allocations.insert(std::sync::Arc::as_ptr(id))).map(|(_,bytes)|bytes).sum::<u64>()};
                let mut report = json!({
                "deviceGeneration":renderer.graphics.device_generation,
                "presentMode":format!("{:?}",renderer.graphics.config.present_mode),
                "desiredMaximumFrameLatency":renderer.graphics.config.desired_maximum_frame_latency,
                "adapter":format!("{:?}",renderer.graphics.adapter_info),
                "contract":"static-mesh-residency/1","work":renderer.scene.resources.gpu.static_resource_work,
                "backgroundReads":renderer.scene.resources.content.mesh_reads.as_ref().map(|lane|&lane.work),
                "textureWork":renderer.scene.resources.gpu.static_texture_work,
                "meshInstanceOutputWork":{"main":renderer.scene.mesh_instance_work,"shadow":renderer.scene_pipeline.as_ref().map(|p|p.shadow.depth.raster.instance_work.get()),"cached":renderer.scene.mesh_instances.work,"liveCachedOutputs":renderer.scene.mesh_instances.live_outputs(),"residentCachedBufferBytes":renderer.scene.mesh_instances.payload_bytes(),"scope":"Actual private allocations/uploads; cached final layout is shared by main/depth. Payload excludes driver overhead, render targets, total residency and performance qualification."},
                "visibilityWork":renderer.scene.visibility_work,
                "primitiveInstanceOutputWork":renderer.scene.primitive_instances.work,
                "primitiveCachedOutputCount":renderer.scene.primitive_instances.live_outputs(),
                "primitiveCachedPayloadBytes":renderer.scene.primitive_instances.payload_bytes(),
                "animationReadWork":renderer.scene.animation_read_work,
                "animationBindWork":renderer.scene.animation_bind_work,
                "selectedAnimationResources":{"work":renderer.scene.resources.content.selected_animation_resources.work,"residency":renderer.scene.resources.content.selected_animation_resources.residency()},
                "selectedAnimationCadence":{"work":renderer.scene.selected_animation_cadence.work,"residentActors":renderer.scene.selected_animation_cadence.resident_actors(),"deformations":renderer.scene.selected_animation_deformations,"heldParts":renderer.scene.selected_animation_held_parts,"gpuOutputBytes":renderer.scene.selected_animation_output_bytes().ok(),"scope":"Derived binding1.9 immutable CPU versions, actor presentation cadence and actual retained output buffer payload; excludes transient GPU scratch, driver overhead and full performance qualification."},
                "animationReadScope":"Actual successful frame dependency reads and FrameReads cache byte copies; includes end-frame integrity rereads, excludes other animation copies, parse/pose/GPU/performance qualification.",
                "visibilityLastFrameWork":renderer.scene.visibility_last_frame,
                "materialImageBindings":{"work":renderer.scene.material_images.work,"residentSettingsBufferBytes":renderer.scene.material_images.payload_bytes(),"scope":"Actual source data-image binding groups and material settings allocations; textures included in standalone texture residency, excludes driver overhead/whole-frame qualification"},
                "backgroundTextureReads":renderer.scene.resources.content.texture_reads.as_ref().map(|lane|&lane.work),
                "cpuResourcePool":ai_game_resources::pool::snapshot(),
                "residentMeshes":renderer.scene.resources.gpu.mesh_cache.len(),
                "residentGpuPayloadBytes":mesh_payload_bytes,
                "gpuPayloadBudgetBytes":renderer.scene.resources.gpu.static_mesh_budget,
                "combinedStaticGpuPayloadBytes":renderer.scene.static_gpu_payload_bytes().ok(),
                "residentStandaloneTextures":renderer.scene.resources.gpu.texture_cache.len(),
                "combinedStaticGpuScope":"Unique static mesh, animation prototype and standalone sprite/override texture payload; excludes dynamic animation outputs, render targets, driver overhead and total CPU memory.",
                "scope":"Static mesh renderer only; GPU payload includes vertices, material uniforms and mip chains, excludes animation, overrides, targets, driver overhead and performance qualification."
                });
                report["resourceDemandWork"] = json!(renderer.scene.resources.gpu.demand.work);
                report["animationPipelinePreparation"] = renderer.scene.animation_skinner.observation();
                report["ownedResourceGpuPayloadBytes"] = json!(renderer.scene.observed_owned_resource_gpu_payload_bytes().ok());
                report["ownedResourceGpuScope"] = json!("Unique static assets plus retained mesh/primitive instance buffers, material bindings, selected animation outputs and controller allocations; excludes frame targets, driver overhead and physical VRAM.");
                report

 })
    }
}
