//! Device-local scene demand and preparation. No window/surface or live World.
//! CPU asset admission remains in resources; this owner retires the derived GPU
//! scene state and decides what a complete frame needs before selection.
use crate::gpu_wgpu::drawing::{MeshBinding, Scene3DUniform, TextureBinding};
use crate::static_glb::StaticModel;
use crate::visual::draw::RenderItem;
use crate::{
    animation_draw, animation_frame_batch, animation_frame_binding, animation_frame_io,
    animation_lod, animation_selected_cadence, frame_upload_events, mesh_upload_events,
    native_controller_presentation, native_material_images, native_mesh_instance_work,
    native_mesh_instances, native_primitive_instances, native_sprite_instances, static_glb,
    static_texture_source, static_upload_events, ui_raster_v2,
};
use serde_json::{Value, json};
use std::{collections::BTreeSet, path::Path};
#[derive(Debug)]
pub struct RenderScene {
    pub(crate) entry: Option<crate::scene_entry::Admission>,
    pub(crate) entry_progress: (usize, usize),
    #[cfg(target_os="android")]
    pub(crate) startup:crate::gpu_wgpu::startup_region::Region,
    pub environment: Option<crate::native_environment::Binding>,
    pub reflection_gpu_bytes: u64,
    pub reflection_pending_bytes: u64,
    pub probe_gpu_bytes: u64,
    pub probe_pending_bytes: u64,
    pub(crate) lod_handoff: super::lod_handoff::Handoffs,
    pub deferred_objects: Vec<Option<String>>,
    pub resources: crate::render_resources::RenderResources,
    pub controller_output_keys: BTreeSet<String>,
    pub controller_gpu_payload_bytes: u64,
    pub visibility_work: crate::visibility::Work,
    pub visibility_last_frame: crate::visibility::Work,
    pub material_images: native_material_images::Bindings,
    pub mesh_instances: native_mesh_instances::Instances,
    pub mesh_instance_work: native_mesh_instance_work::Work,
    pub primitive_instances: native_primitive_instances::Instances,
    pub sprite_instances: native_sprite_instances::Instances,
    pub animation_skin_cache: crate::animation_frame_skin::FrameSkinCache,
    pub animation_input_charge: u64,
    pub static_upload_observation: Option<static_upload_events::Capture>,
    pub frame_upload_observation: Option<frame_upload_events::Capture>,
    pub mesh_upload_observation: Option<mesh_upload_events::Capture>,
    pub animation_read_work: animation_frame_io::Work,
    pub animation_bind_work: animation_frame_binding::Work,
    pub selected_animation_cadence: animation_selected_cadence::Cadence,
    pub selected_animation_deformations: u64,
    pub selected_animation_held_parts: u64,
    pub animation_skinner: crate::animation_pipeline_prepare::Slot,
    retention_root: Option<std::path::PathBuf>,
}
pub struct Gpu<'a> {
    pub mobile_skin_layout: Option<&'a wgpu::BindGroupLayout>,
    pub device: &'a wgpu::Device,
    pub health: &'a ai_game_platform_drivers::graphics::Health,
    pub generation: u64,
    pub queue: &'a wgpu::Queue,
    pub sprite_bind_group_layout: &'a wgpu::BindGroupLayout,
    pub material_data_layout: &'a wgpu::BindGroupLayout,
    pub white_texture: &'a TextureBinding,
}
/// Temporary split borrow, not an owner or a Renderer facade.
pub struct Access<'a> {
    pub state: &'a mut RenderScene,
    pub gpu: Gpu<'a>,
}
impl RenderScene {
    pub fn new(
        mesh_reads: Option<crate::content::ReadLane<static_glb::StaticModel>>,
        texture_reads: Option<crate::content::ReadLane<static_texture_source::Decoded>>,
    ) -> Self {
        let asynchronous = mesh_reads.is_some() || texture_reads.is_some();
        Self {
            #[cfg(target_os="android")]
            startup:Default::default(),
            entry: None,
            entry_progress: (0, 0),
            environment: None,
            reflection_gpu_bytes: 0,
            reflection_pending_bytes: 0,
            probe_gpu_bytes: 0,
            probe_pending_bytes: 0,
            lod_handoff: Default::default(),
            deferred_objects: Vec::new(),
            resources: crate::render_resources::RenderResources::new(mesh_reads, texture_reads),
            controller_output_keys: BTreeSet::new(),
            controller_gpu_payload_bytes: 0,
            visibility_work: crate::visibility::Work::default(),
            visibility_last_frame: crate::visibility::Work::default(),
            material_images: native_material_images::Bindings::default(),
            mesh_instances: native_mesh_instances::Instances::default(),
            mesh_instance_work: native_mesh_instance_work::Work::default(),
            primitive_instances: native_primitive_instances::Instances::default(),
            sprite_instances: Default::default(),
            animation_skin_cache: Default::default(),
            animation_input_charge: 0,
            static_upload_observation: None,
            frame_upload_observation: None,
            mesh_upload_observation: None,
            animation_read_work: animation_frame_io::Work::default(),
            animation_bind_work: animation_frame_binding::Work::default(),
            selected_animation_cadence: animation_selected_cadence::Cadence::default(),
            selected_animation_deformations: 0,
            selected_animation_held_parts: 0,
            animation_skinner: crate::animation_pipeline_prepare::Slot::new(asynchronous),
            retention_root: None,
        }
    }
    pub fn derived_gpu_payload_bytes(&self) -> Result<u64, String> {
        [
            self.animation_input_charge,
            self.mesh_instances.payload_bytes(),
            self.sprite_instances.payload_bytes(),
            self.primitive_instances.payload_bytes(),
            self.material_images.payload_bytes(),
            self.controller_gpu_payload_bytes,
            self.probe_gpu_bytes,
            self.reflection_gpu_bytes,
        ]
        .into_iter()
        .try_fold(0u64, |total, bytes| total.checked_add(bytes))
        .ok_or_else(|| "STATIC_RESOURCE_GPU_BUDGET_OVERFLOW".into())
    }
    // A candidate allocation is reserved until its effect owner installs it.
    // Keep reservations out of actual residency observations.
    pub fn derived_gpu_budget_bytes(&self) -> Result<u64, String> {
        self.derived_gpu_payload_bytes()?
            .checked_add(self.probe_pending_bytes)
            .and_then(|bytes| bytes.checked_add(self.reflection_pending_bytes))
            .ok_or_else(|| "STATIC_RESOURCE_GPU_BUDGET_OVERFLOW".into())
    }
    pub fn retain_static_resources(&mut self, items: &[RenderItem]) {
        self.resources.retain_static_resources(items);
    }
    pub fn selected_animation_output_bytes(&self) -> Result<u64, String> {
        self.resources.selected_animation_output_bytes()
    }
    pub fn static_asset_gpu_payload_bytes(&self, include_unused: bool) -> Result<u64, String> {
        self.resources
            .static_asset_gpu_payload_bytes(include_unused)
    }

    pub fn replace_native_scene_resources(&mut self, items: &[RenderItem]) -> Value {
        let receipt = self.retire_scene_content(items);
        self.sprite_instances.retain_draws(items);
        receipt
    }

    /// Scene replacement arrives before the window's new UI context. Its items
    /// cannot determine the size of the shared scene/UI sprite output pool.
    pub fn begin_native_scene_restore(&mut self, scene_items: &[RenderItem]) -> Value {
        self.sprite_instances.detach_for_restore();
        self.retire_scene_content(scene_items)
    }

    fn retire_scene_content(&mut self, items: &[RenderItem]) -> Value {
        self.animation_skinner.fence_pending();
        self.resources.gpu.demand.invalidate();
        self.retention_root = None;
        self.resources.content.light_probes.clear();
        self.resources.content.reflection_probes.clear();
        self.reflection_pending_bytes = 0;
        self.probe_pending_bytes = 0;
        self.lod_handoff = Default::default();
        self.deferred_objects = Vec::new();
        self.animation_skin_cache.discard_frame();
        self.animation_input_charge = self.animation_skin_cache.input_gpu_bytes();
        // Fence old asynchronous results even when the resource key is unchanged.
        let (mesh_cancelled, texture_cancelled) = self.resources.cancel_reads();
        self.material_images.retain_draws(items);
        self.retain_static_resources(items);
        self.resources.retire_unused_static();
        self.mesh_instances.retain_draws(items);
        self.primitive_instances.retain_draws(items);
        json!({"meshReadsCancelled":mesh_cancelled,
            "textureReadsCancelled":texture_cancelled,
            "residentMeshes":self.resources.gpu.mesh_cache.len(),"residentTextures":self.resources.gpu.texture_cache.len()})
    }

    pub fn release_controller_outputs(&mut self) {
        for key in std::mem::take(&mut self.controller_output_keys) {
            self.resources.gpu.mesh_cache.remove(&key);
        }
        self.controller_gpu_payload_bytes = 0;
    }
    pub fn static_gpu_payload_bytes(&self) -> Result<u64, String> {
        self.static_asset_gpu_payload_bytes(true)
    }

    pub(crate) fn observed_owned_resource_gpu_payload_bytes(&self) -> Result<u64, String> {
        self.resources.observed_owned_bytes(self.derived_gpu_payload_bytes()?)
    }
    pub fn owned_resource_gpu_payload_bytes(&self) -> Result<u64, String> {
        self.static_gpu_payload_bytes_including_unused(true)
    }

    pub fn static_gpu_payload_bytes_including_unused(
        &self,
        include_unused: bool,
    ) -> Result<u64, String> {
        self.resources
            .owned_bytes(include_unused, self.derived_gpu_payload_bytes()?)
    }
    pub fn replacement_budget(&self, previous_bytes: u64) -> Result<u64, String> {
        let retained = self
            .owned_resource_gpu_payload_bytes()?
            .checked_add(self.probe_pending_bytes)
            .and_then(|bytes| bytes.checked_add(self.reflection_pending_bytes))
            .ok_or("STATIC_RESOURCE_GPU_BUDGET_OVERFLOW")?
            .checked_sub(previous_bytes)
            .ok_or("STATIC_RESOURCE_GPU_BUDGET_OVERFLOW")?;
        self.resources
            .gpu
            .static_mesh_budget
            .checked_sub(retained)
            .ok_or_else(|| "STATIC_RESOURCE_GPU_BUDGET_EXCEEDED".into())
    }
    pub fn primitive_budget(&self) -> Result<u64, String> {
        let _cost = crate::render_timeline::scope("command.primitive-budget");
        self.replacement_budget(self.primitive_instances.payload_bytes())
    }
    pub fn retire(&mut self) {
        self.resources.content.light_probes.clear();
        self.resources.content.reflection_probes.clear();
        self.reflection_pending_bytes = 0;
        self.probe_gpu_bytes = 0;
        self.reflection_gpu_bytes = 0;
        self.probe_pending_bytes = 0;
        self.lod_handoff = Default::default();
        self.deferred_objects = Vec::new();
        self.animation_skin_cache.clear();
        self.animation_input_charge = 0;
        self.environment = None;
        self.resources.gpu.scene_texture_keys.clear();
        self.controller_output_keys.clear();
        self.controller_gpu_payload_bytes = 0;
        self.resources.clear_static();
        self.mesh_instances.clear();
        self.sprite_instances.clear();
        self.primitive_instances.clear();
        self.material_images.clear();
        self.resources.clear_animation();
        self.selected_animation_cadence.clear();
        self.animation_skinner.retire();
        self.retention_root = None;
    }
    pub fn set_generation(&mut self, snapshot: Option<&Value>) -> Result<(), String> {
        let admission = crate::render_timeline::resource_scope("generation.environment-admission");
        let environment = crate::native_environment::snapshot(snapshot)?;
        let key = environment.as_ref().map(|b| b.key());
        if self.environment.as_ref().map(|b| b.key()) != key {
            self.resources.gpu.scene_texture_keys.clear();
            self.resources.gpu.scene_texture_keys.extend(key);
        }
        self.environment = environment;
        drop(admission);
        if let Some(snapshot) = snapshot {
            let identity = crate::render_timeline::resource_scope("generation.identity");
            let generation = serde_json::to_string(&serde_json::json!([
                snapshot["sessionId"],
                snapshot["generation"],
                snapshot["payload"]["activeSceneId"]
            ]))
            .map_err(|e| e.to_string())?;
            drop(identity);
            if self
                .resources
                .content
                .animation_content_version
                .as_ref()
                .is_some_and(|previous| previous != &generation)
            {
                let selected =
                    crate::render_timeline::resource_scope("generation.selected-output-retire");
                self.resources.gpu.mesh_cache.retire_selected();
                drop(selected);
                let immutable =
                    crate::render_timeline::resource_scope("generation.immutable-boundary");
                self.resources
                    .content
                    .selected_animation_resources
                    .cancel_preparation();
                drop(immutable);
                let invalidation =
                    crate::render_timeline::resource_scope("generation.demand-invalidate");
                self.selected_animation_cadence.clear();
                self.resources.gpu.demand.invalidate();
                drop(invalidation);
                let fence = crate::render_timeline::resource_scope("generation.skinner-fence");
                self.animation_skinner.fence_pending();
                drop(fence);
            }
            self.resources.content.animation_content_version = Some(generation);
        }
        Ok(())
    }
}
impl Access<'_> {
    pub fn load_texture(
        &mut self,
        key: &str,
        path: &str,
        filter: wgpu::FilterMode,
        root: &Path,
        hash: Option<&str>,
    ) -> Result<bool, String> {
        self.load_texture_in_space(key, path, filter, root, hash, false)
    }
    fn uploads(
        &mut self,
    ) -> (
        &mut crate::render_resources::RenderResources,
        crate::render_resources::UploadContext<'_>,
    ) {
        (
            &mut self.state.resources,
            crate::render_resources::UploadContext {
                device: self.gpu.device,
                queue: self.gpu.queue,
                sprite_bind_group_layout: self.gpu.sprite_bind_group_layout,
                material_data_layout: self.gpu.material_data_layout,
                white_texture: self.gpu.white_texture,
                observation: self.state.static_upload_observation.as_mut(),
                derived: crate::render_resources::DerivedUsage {
                    meshes: &self.state.mesh_instances,
                    sprites: &self.state.sprite_instances,
                    primitives: &self.state.primitive_instances,
                    materials: &self.state.material_images,
                    controller_bytes: self.state.controller_gpu_payload_bytes,
                    skin_input_bytes: self.state.animation_input_charge,
                    probe_bytes: self.state.probe_gpu_bytes,
                    reflection_bytes: self.state.reflection_gpu_bytes,
                    reflection_pending_bytes: self.state.reflection_pending_bytes,
                    probe_pending_bytes: self.state.probe_pending_bytes,
                },
            },
        )
    }
    pub fn load_texture_in_space(
        &mut self,
        key: &str,
        path: &str,
        filter: wgpu::FilterMode,
        root: &Path,
        hash: Option<&str>,
        linear: bool,
    ) -> Result<bool, String> {
        let (resources, mut context) = self.uploads();
        resources.load_texture_in_space(&mut context, key, path, filter, root, hash, linear)
    }
    pub fn load_mesh(
        &mut self,
        key: &str,
        path: &str,
        root: &Path,
        hash: Option<&str>,
    ) -> Result<bool, String> {
        let (resources, mut context) = self.uploads();
        resources.load_mesh(&mut context, key, path, root, hash)
    }
    #[cfg(test)]
    pub fn animation_static_binding(
        &mut self,
        model: &StaticModel,
        hash: &str,
    ) -> Result<MeshBinding, String> {
        self.animation_static_binding_observed(model, hash, None)
    }
    pub fn animation_static_binding_observed(
        &mut self,
        model: &StaticModel,
        hash: &str,
        path: Option<&str>,
    ) -> Result<MeshBinding, String> {
        let (resources, mut context) = self.uploads();
        resources.animation_static_binding_observed(&mut context, model, hash, path)
    }
    pub fn reserve_static_gpu_payload(&mut self, required: u64) -> Result<(), String> {
        let derived_bytes = self.state.derived_gpu_budget_bytes()?;
        self.state.resources.reserve(required, derived_bytes)
    }
    pub fn prepare<'items>(
        &mut self,
        input: impl Into<crate::visual::draw::DrawInput<'items>>,
        scene3d: Scene3DUniform,
        asset_root: &Path,
        require_complete: bool,
    ) -> Result<Option<std::borrow::Cow<'items, [RenderItem]>>, String> {
        let input = input.into();
        let items = input.items();
        self.state.resources.gpu.glyph_atlas.generation(self.gpu.generation)?;
        self.state.deferred_objects.clear();
        let mut deferred = BTreeSet::new();
        let mut waiting_for_lod_mesh = BTreeSet::new();
        if self.state.retention_root.as_deref() != Some(asset_root) {
            self.state.lod_handoff = Default::default();
            self.state.resources.gpu.demand.invalidate();
            self.state.mesh_instances.invalidate();
        }
        let mut frame_ready = true;
        let retain_span = crate::render_timeline::scope("resources.retain");
        let changes = {
            let _cost = crate::render_timeline::scope("retain.static-assets");
            self.state.resources.retain_static_resources(input)
        };
        #[cfg(target_os="android")]
        if changes.statics && self.state.startup.streaming() {
            self.state.resources.trim_camera_cache()?;
        }
        if changes.materials {
            let _cost = crate::render_timeline::scope("retain.material-images");
            self.state.material_images.retain_draws(items);
        }
        if changes.layout {
            let _cost = crate::render_timeline::scope("retain.sprite-instances");
            self.state.sprite_instances.retain_draws(items);
        }
        let retain_animation = crate::render_timeline::scope("resources.retain-animation");
        if changes.animation || self.state.retention_root.as_deref() != Some(asset_root) {
            let _cost = crate::render_timeline::scope("retain.selected-resources");
            self.state
                .resources
                .content
                .selected_animation_resources
                .retain(asset_root, items)?;
            let selected_outputs: BTreeSet<_> = items
                .iter()
                .filter_map(|item| {
                    if let RenderItem::Mesh3D(draw) = item
                        && draw
                            .animation
                            .as_ref()
                            .is_some_and(|input| input.binding.is_selected())
                    {
                        Some(draw.cache_key.clone())
                    } else {
                        None
                    }
                })
                .collect();
            self.state
                .resources
                .gpu
                .mesh_cache
                .retain_selected(&selected_outputs);
            self.state.retention_root = Some(asset_root.to_owned());
        }
        let selected_cadence = crate::render_timeline::scope("retain.selected-cadence");
        self.state.selected_animation_cadence.begin_draws(
            items,
            asset_root,
            scene3d.camera_position,
        )?;
        drop(selected_cadence);
        let mut static_meshes_ready = true;
        if changes.instances || changes.layout {
            let _cost = crate::render_timeline::scope("retain.mesh-instances");
            self.state.mesh_instances.retain_draws(items);
        }
        if changes.layout {
            let _cost = crate::render_timeline::scope("retain.primitive-instances");
            self.state.primitive_instances.retain_draws(items);
        }
        self.state.resources.gpu.demand.acknowledge();
        let mut static_textures_ready = true;
        if let Some(b) = self.state.environment.clone() {
            frame_ready &= self.load_texture(
                &b.key(),
                b.image["projectPath"].as_str().unwrap(),
                wgpu::FilterMode::Linear,
                asset_root,
                Some(b.hash()),
            )?;
        }
        self.state.resources.gpu.bone_lod_cache.begin_frame();
        self.state.resources.content.animation_sources.begin_frame();
        self.state.resources.content.animation_models.begin_frame();
        self.state.resources.gpu.animation_gpu.begin_frame();
        drop(retain_animation);
        #[cfg(target_os="android")]
        self.state.startup.plan(items,scene3d)?;
        let mut load_slots = self.state.resources.gpu.demand.frame_loads();
        let mut entry_rows = Vec::new();
        if let Some(entry) = self.state.entry.as_ref().filter(|gate| gate.pending()) {
            let camera = glam::Vec3::from_slice(&scene3d.camera_position);
            let projection = glam::Mat4::from_cols_array_2d(&scene3d.view_projection);
            entry_rows = items.iter().map(|item| entry.policy.required(item, camera, projection)).collect::<Result<_, _>>()?;
            load_slots.sort_by_key(|slot| !entry_rows[*slot]);
        }
        let protect = crate::render_timeline::scope("resources.protect");
        // Scheduling LOD changes sampling time, not the published mesh version.
        // The full current demand remains selected before any allocation.
        // Only unadmitted static rows and dynamic rows need the original checks.
        for &slot in &load_slots {
            let item = &items[slot];
            if let RenderItem::Mesh3D(mesh) | RenderItem::MeshResource(mesh) = item {
                for (key, path, hash) in native_material_images::references(mesh) {
                    let ready = self.load_texture_in_space(
                        &key,
                        path,
                        wgpu::FilterMode::Linear,
                        asset_root,
                        Some(hash),
                        true,
                    )?;
                    static_textures_ready &= ready;
                    if !ready {
                        deferred.insert(slot);
                    }
                }
            }
            if let RenderItem::Mesh3D(mesh) | RenderItem::MeshResource(mesh) = item
                && let Some(animation) = &mesh.animation
                && matches!(
                    animation.binding.schema_version(),
                    Some(
                        "1.0.0"
                            | "1.1.0"
                            | "1.2.0"
                            | "1.3.0"
                            | "1.4.0"
                            | "1.5.0"
                            | "1.6.0"
                            | "1.7.0"
                            | "1.8.0"
                            | "1.9.0"
                    )
                )
            {
                self.state
                    .resources
                    .gpu
                    .animation_gpu
                    .protect_existing(&animation.mesh_hash);
            }
        }
        self.state
            .resources
            .gpu
            .animation_gpu
            .retire_unused_pending();
        drop(protect);
        drop(retain_span);
        // Finish bounded immutable reads even if their draw became invisible.
        // Scene/device replacement already fences both request and result.
        {
            let (resources, mut context) = self.uploads();
            resources.finish_static_reads(&mut context)?;
        }
        let animation_ready = self
            .state
            .resources
            .content
            .selected_animation_resources
            .prepare(asset_root, items)?;
        let pipeline_required = self.gpu.mobile_skin_layout.is_none() && self.state.resources.gpu.demand.pipeline_required();
        let pipeline_ready = self.state.animation_skinner.prepare(
            self.gpu.device,
            self.gpu.generation,
            self.gpu.health,
            pipeline_required,
        )?;
        let loads_span = crate::render_timeline::resource_scope("resources.loads");
        let frame_reads = animation_frame_io::FrameReads::begin()?;
        for &slot in &load_slots {
            let item = &items[slot];
            #[cfg(target_os="android")]
            if self.state.startup.postponed(slot) {
                deferred.insert(slot);
                continue;
            }
            let _cost = crate::render_timeline::sum_scope("resources.load-row");
            let mut ready = true;
            let mut static_admitted = true;
            if !animation_ready
                && !self
                    .state
                    .resources
                    .content
                    .selected_animation_resources
                    .item_ready(asset_root, item)?
            {
                ready = false;
            }
            if let RenderItem::Mesh3D(mesh) | RenderItem::MeshResource(mesh) = item
                && mesh.animation.is_some()
                && mesh.project_path.is_none()
            {
                return Err("Animated draw requires a published mesh".into());
            }
            if let RenderItem::Sprite(sprite) = item {
                if let Some(source) = &sprite.ui_raster {
                    let _kind = crate::render_timeline::sum_scope("resources.load-ui-raster");
                    ui_raster_v2::load(self, source, &sprite.cache_key, sprite.filter)?;
                } else {
                    let _kind = crate::render_timeline::sum_scope("resources.load-sprite-texture");
                    let sprite_ready = self.load_texture(
                        &sprite.cache_key,
                        &sprite.project_path,
                        sprite.filter,
                        asset_root,
                        sprite.expected_hash.as_deref(),
                    )?;
                    static_textures_ready &= sprite_ready;
                    frame_ready &= sprite_ready;
                    static_admitted &= sprite_ready;
                }
            }
            if let RenderItem::Mesh3D(mesh) | RenderItem::MeshResource(mesh) = item
                && let Some(project_path) = &mesh.project_path
            {
                if mesh.terrain.is_some() {
                    let _kind = crate::render_timeline::sum_scope("resources.load-terrain");
                    let (resources, mut context) = self.uploads();
                    let loaded = resources.load_surface(&mut context, mesh, asset_root)?;
                    static_meshes_ready &= loaded;
                    ready &= loaded;
                } else if mesh.animation.is_some() {
                    let _kind = crate::render_timeline::sum_scope("resources.load-animation");
                    if ready
                        && let Some(input) = &mesh.animation
                        && input.binding.is_selected()
                        && crate::animation_gpu_cache::cache_enabled()
                    {
                        let model = self
                            .state
                            .resources
                            .content
                            .selected_animation_resources
                            .model(asset_root, project_path, &input.mesh_hash)?;
                        let (resources, mut context) = self.uploads();
                        let complete = resources.content.mesh_reads.is_none();
                        ready &= resources.prepare_animation_static(
                            &mut context,
                            model.resource(),
                            &input.mesh_hash,
                            project_path,
                            complete,
                        )?;
                    }
                    if mesh.animation.as_ref().is_some_and(|input| {
                        input.binding.schema_version()
                            == Some(native_controller_presentation::BINDING)
                    }) {
                        if !self.state.controller_output_keys.contains(&mesh.cache_key)
                            || !self
                                .state
                                .resources
                                .gpu
                                .mesh_cache
                                .contains_key(&mesh.cache_key)
                        {
                            return Err(
                                "NATIVE_CONTROLLER_PLAYER_PRESENTATION_NOT_PUBLISHED".into()
                            );
                        }
                    }
                } else {
                    let _kind = crate::render_timeline::sum_scope("resources.load-static-mesh");
                    let loaded = self.load_mesh(
                        &mesh.cache_key,
                        project_path,
                        asset_root,
                        mesh.expected_hash.as_deref(),
                    )?;
                    if !loaded && ready && !deferred.contains(&slot) && mesh.lod_mesh_keys.len() == 2 {
                        waiting_for_lod_mesh.insert(slot);
                    }
                    static_meshes_ready &= loaded;
                    ready &= loaded;
                }
            }
            if let RenderItem::Mesh3D(mesh) | RenderItem::MeshResource(mesh) = item
                && let (Some(cache_key), Some(project_path)) =
                    (&mesh.texture_cache_key, &mesh.texture_project_path)
            {
                let _kind = crate::render_timeline::sum_scope("resources.load-mesh-texture");
                let loaded = self.load_texture(
                    cache_key,
                    project_path,
                    wgpu::FilterMode::Linear,
                    asset_root,
                    mesh.texture_expected_hash.as_deref(),
                )?;
                static_textures_ready &= loaded;
                if !loaded { waiting_for_lod_mesh.remove(&slot); }
                ready &= loaded;
            }
            // Keep CPU reads and bounded static uploads moving while pipelines compile.
            if !pipeline_ready
                && let RenderItem::Mesh3D(mesh) | RenderItem::MeshResource(mesh) = item
                && mesh.animation.as_ref().is_some_and(|a| {
                    a.binding.schema_version() != Some(native_controller_presentation::BINDING)
                })
            {
                ready = false;
            }
            if !ready {
                deferred.insert(slot);
            }
            if ready && static_admitted && !deferred.contains(&slot) {
                self.state.resources.gpu.demand.static_ready(slot);
            }
        }
        self.state
            .resources
            .gpu
            .demand
            .finish_loads(load_slots, input);
        if !frame_ready || !static_meshes_ready || !static_textures_ready || !animation_ready {
            if !static_meshes_ready {
                crate::render_timeline::mark("resources.wait-mesh");
            }
            if !static_textures_ready {
                crate::render_timeline::mark("resources.wait-texture");
            }
            // Reordered draws may consume the active result after an earlier miss.
            // No worker remains to wake that miss, including while simulation is paused.
            if !static_meshes_ready && let Some(lane) = &mut self.state.resources.content.mesh_reads
            {
                lane.wake_if_idle();
            }
            if !static_textures_ready
                && let Some(lane) = &mut self.state.resources.content.texture_reads
            {
                lane.wake_if_idle();
            }
        }
        // Sprite admission can already hold CPU glyphs. Submit the admitted
        // atlas batch before yielding a partial frame so a scene replacement
        // can retire the old painter while unrelated terrain is still loading.
        crate::glyph_atlas::flush(self)?;
        if !frame_ready || (require_complete && !deferred.is_empty()) {
            self.state.animation_read_work.add(frame_reads.verify()?);
            return Ok(None);
        }
        // A multi-part actor is installed atomically. Never commit its cadence
        // while any of its current-version parts are still absent.
        let actor = |item: &RenderItem| match item {
            RenderItem::Mesh3D(mesh) => mesh
                .animation
                .as_ref()
                .filter(|a| a.binding.is_selected())
                .and_then(|a| a.binding["state"]["instanceId"].as_str())
                .map(str::to_owned),
            _ => None,
        };
        let actors: BTreeSet<_> = deferred
            .iter()
            .filter_map(|&slot| actor(&items[slot]))
            .collect();
        #[cfg(target_os="android")]
        self.state.startup.prepared(items,&deferred,&actors,actor);
        self.state.selected_animation_cadence.defer_actors(&actors);
        if !entry_rows.is_empty() {
            let mut total = 0;
            let mut missing = 0;
            for (slot, item) in items.iter().enumerate().filter(|(slot, _)| entry_rows[*slot]) {
                total += 1;
                if deferred.contains(&slot) || actor(item).is_some_and(|id| actors.contains(&id)) { missing += 1; }
            }
            self.state.entry_progress = (total - missing, total);
            if missing > 0 {
                self.state.animation_read_work.add(frame_reads.verify()?);
                return Ok(None);
            }
        }
        #[cfg(target_os="android")]
        if self.state.startup.waiting_at_destination()? {
            self.state.animation_read_work.add(frame_reads.verify()?);
            return Ok(None);
        }
        let replacements = self.state.lod_handoff.prepare(
            input, &self.state.resources.gpu.mesh_cache, &mut deferred, &waiting_for_lod_mesh,
            require_complete, std::time::Instant::now(),
        );
        for (slot, item) in items.iter().enumerate() {
            if deferred.contains(&slot) || actor(item).is_some_and(|id| actors.contains(&id)) {
                self.state.deferred_objects.push(match item {
                    RenderItem::Mesh3D(mesh) | RenderItem::MeshResource(mesh) => {
                        mesh.semantic_id.clone()
                    }
                    _ => None,
                });
            }
        }
        let available = if deferred.is_empty() && replacements.is_empty() {
            std::borrow::Cow::Borrowed(items)
        } else {
            crate::render_timeline::mark("resources.partial-frame");
            std::borrow::Cow::Owned(
                items
                    .iter()
                    .enumerate()
                    .filter(|(slot, item)| {
                        !deferred.contains(slot)
                            && !actor(item).is_some_and(|id| actors.contains(&id))
                    })
                    .flat_map(|(slot, item)| {
                        let replacement = replacements.get(&slot);
                        std::iter::once(replacement.map_or(item, |r| &r.0).clone())
                            .chain(replacement.and_then(|r| r.1.clone()))
                    })
                    .collect::<Vec<_>>(),
            )
        };
        let items = available.as_ref();
        drop(loads_span);
        // Dynamic poses belong to a complete frame. The former mixed load loop
        // resampled and submitted skinning on every doomed resource retry.
        let pose_span = crate::render_timeline::resource_scope("resources.dynamic-animation");
        // One scene residency walk per frame, never one per animated draw.
        // Every later resource admission still charges the retained inputs.
        let input_budget = self
            .state
            .replacement_budget(self.state.animation_input_charge)?;
        let mut animation_frame = animation_frame_batch::FramePoseCache::default();
        animation_frame.skins = std::mem::take(&mut self.state.animation_skin_cache);
        animation_frame.skins.begin_frame();
        animation_frame.skins.input_budget(input_budget);
        self.state.animation_input_charge = animation_frame.skins.input_gpu_bytes();
        let mut pending_animation_draws = Vec::new();
        let mut animation_commands = crate::animation_gpu_batch::Batch::default();
        let prepared = (|| -> Result<(), String> {
            for item in items {
                if let RenderItem::Mesh3D(mesh) | RenderItem::MeshResource(mesh) = item
                    && let Some(animation) = &mesh.animation
                    && animation.binding.schema_version()
                        != Some(native_controller_presentation::BINDING)
                {
                    let presented =
                        animation_lod::prepare_draw(mesh, asset_root, scene3d.camera_position)?;
                    animation_draw::prepare_cached(
                        self,
                        &presented,
                        asset_root,
                        &mut animation_frame,
                        scene3d.camera_position,
                        &mut pending_animation_draws,
                        &mut animation_commands,
                    )?;
                }
            }
            self.state.animation_read_work.add(frame_reads.verify()?);
            animation_commands.submit(self.gpu.queue);
            animation_draw::finish_pending(self, &mut pending_animation_draws)?;
            self.state.resources.gpu.bone_lod_cache.end_frame();
            self.state.resources.content.animation_sources.end_frame();
            self.state.resources.content.animation_models.end_frame();
            self.state.resources.gpu.animation_gpu.end_frame();
            animation_frame.finish();
            self.state
                .animation_bind_work
                .add(animation_frame.bindings.work);
            Ok(())
        })();
        animation_frame.skins.finish_frame(prepared.is_ok());
        self.state.animation_input_charge = animation_frame.skins.input_gpu_bytes();
        self.state.animation_skin_cache = std::mem::take(&mut animation_frame.skins);
        prepared?;
        drop(pose_span);
        let instances_span = crate::render_timeline::resource_scope("resources.instances");
        let budget_sprites = crate::render_timeline::scope("resources.budget-sprites");
        let sprite_budget = self
            .state
            .replacement_budget(self.state.sprite_instances.payload_bytes())?;
        drop(budget_sprites);
        let sprites = crate::render_timeline::resource_scope("resources.sprites");
        self.state.sprite_instances.prepare_with_atlas(
            items,
            &self.state.resources.gpu.texture_cache,
            Some(&self.state.resources.gpu.glyph_atlas),
            &self.gpu.device,
            &self.gpu.queue,
            sprite_budget,
        )?;
        drop(sprites);
        let budget_materials = crate::render_timeline::scope("resources.budget-materials");
        let group_budget = self
            .state
            .replacement_budget(self.state.material_images.payload_bytes())?;
        drop(budget_materials);
        let materials = crate::render_timeline::scope("resources.materials");
        self.state.material_images.prepare_observed(
            items,
            &self.state.resources.gpu.mesh_cache,
            &self.state.resources.gpu.texture_cache,
            &self.gpu.device,
            &self.gpu.material_data_layout,
            &self.gpu.white_texture,
            group_budget,
            self.state.mesh_upload_observation.as_mut(),
        )?;
        drop(materials);
        let budget_meshes = crate::render_timeline::scope("resources.budget-meshes");
        let instance_budget = self
            .state
            .replacement_budget(self.state.mesh_instances.payload_bytes())?;
        drop(budget_meshes);
        let meshes = crate::render_timeline::resource_scope("resources.meshes");
        // Only the complete original collection can retain its bound identity.
        // A filtered partial frame uses its actual compacted private slot order.
        let instance_input = match &available {
            std::borrow::Cow::Borrowed(_) => input,
            std::borrow::Cow::Owned(items) => crate::visual::draw::DrawInput::Borrowed(items),
        };
        self.state.mesh_instances.prepare_resident(
            instance_input,
            &self.state.resources.gpu.mesh_cache,
            &self.gpu.device,
            &self.gpu.queue,
            instance_budget,
            self.state.mesh_upload_observation.as_mut(),
        )?;
        drop(meshes);
        drop(instances_span);
        Ok(Some(available))
    }
}
