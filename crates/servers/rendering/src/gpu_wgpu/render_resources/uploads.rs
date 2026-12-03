//! Device-local ownership of unpublished uploads and their full budget reservations.
use super::*;
#[derive(Debug)]
pub(super) struct Mesh {
    pub protect: bool,
    pub admitted_at: Option<u64>,
    pub request: MeshRequest,
    pub model: static_glb::StaticModel,
    pub required: u64,
    pub template: Option<crate::gpu_wgpu::drawing::MeshBinding>,
    pub upload: static_mesh_gpu::upload::Upload,
    pub geometry: static_mesh_gpu::upload::Geometry,
}
#[derive(Debug)]
pub(super) struct Texture {
    pub admitted_at: Option<u64>,
    pub protect: bool,
    pub request: TextureRequest,
    pub image: image::RgbaImage,
    pub upload: static_mesh_gpu::upload::Image,
}
#[derive(Debug, Default, serde::Serialize)]
pub(super) struct Work {
    turns: u64,
    peak_bytes: usize,
    peak_work: usize,
    peak_parts: usize,
    peak_uploads: usize,
    peak_requests: usize,
    peak_staging: usize,
    used_turns: u64,
    total_bytes: u64,
    total_gpu_work: u64,
    total_cpu_parts: u64,
    byte_limited_turns: u64,
    work_limited_turns: u64,
    cpu_limited_turns: u64,
    pending_upload_turns: u64,
    waiting_preparation_turns: u64,
    unused_bytes_with_upload: u64,
    diagnostic_turns: Vec<serde_json::Value>,
    diagnostic_turns_omitted: u64,
    completed_uploads: Vec<serde_json::Value>,
    completed_uploads_omitted: u64,
    texture_audit: Vec<serde_json::Value>,
    texture_audit_omitted: u64,
}
impl Work {
    pub(super) fn textures(&mut self, key: &str, model: &static_glb::StaticModel) {
        if crate::render_timeline::clock().is_none() {
            return;
        }
        let mut seen = BTreeSet::new();
        for part in &model.parts {
            for (s, srgb) in [
                (part.texture.as_ref(), true),
                (part.emissive_texture.as_ref(), true),
                (part.normal_texture.as_ref(), false),
                (part.metallic_roughness_texture.as_ref(), false),
                (part.occlusion_texture.as_ref(), false),
                (part.auxiliary_texture.as_ref(), true),
            ] {
                if let Some(s) = s {
                    if !seen.insert(format!("{srgb}:{s:?}")) {
                        continue;
                    }
                    let image = &model.images[s.image];
                    let levels = if matches!(
                        s.min_filter,
                        Some(gltf::texture::MinFilter::Nearest | gltf::texture::MinFilter::Linear)
                    ) {
                        1
                    } else {
                        image.width().max(image.height()).ilog2() + 1
                    };
                    if let Some((hash, bytes)) = model.texture_mips.identity(s.image, srgb, levels)
                    {
                        if self.texture_audit.len() < 256 {
                            self.texture_audit.push(serde_json::json!({"model":key,"image":s.image,"hash":hash,"bytes":bytes,"srgb":srgb,"levels":levels,"sampler":format!("{:?}:{:?}:{:?}:{:?}",s.wrap_s,s.wrap_t,s.mag_filter,s.min_filter)}));
                        } else {
                            self.texture_audit_omitted += 1;
                        }
                    }
                }
            }
        }
    }
    pub fn finish(
        &mut self,
        budget: &static_mesh_gpu::upload::Budget,
        uploads: usize,
        reads: usize,
    ) {
        let initial = static_mesh_gpu::upload::Budget::default();
        self.turns += 1;
        let bytes = initial.bytes - budget.bytes;
        let work = initial.work - budget.work;
        let parts = initial.parts - budget.parts;
        let used = bytes > 0 || work > 0 || parts > 0;
        self.peak_parts = self.peak_parts.max(parts);
        self.peak_bytes = self.peak_bytes.max(bytes);
        self.peak_work = self.peak_work.max(work);
        self.used_turns += u64::from(used);
        self.total_bytes += bytes as u64;
        self.total_gpu_work += work as u64;
        self.total_cpu_parts += parts as u64;
        self.byte_limited_turns += u64::from(budget.blocked_bytes);
        self.work_limited_turns += u64::from(budget.blocked_work);
        self.cpu_limited_turns += u64::from(budget.blocked_parts);
        self.pending_upload_turns += u64::from(uploads > 0);
        self.waiting_preparation_turns += u64::from(!used && uploads == 0 && reads > 0);
        if uploads > 0 {
            self.unused_bytes_with_upload += budget.bytes as u64;
        }
        if (used || uploads > 0 || reads > 0)
            && let Some(at) = crate::render_timeline::clock()
        {
            if self.diagnostic_turns.len() < 256 {
                self.diagnostic_turns.push(serde_json::json!({"turn":self.turns,"atNs":at,"bytes":bytes,"gpuWork":work,"cpuParts":parts,
                    "pendingUploads":uploads,"pendingReads":reads,"blockedBytes":budget.blocked_bytes,"blockedGpuWork":budget.blocked_work,"blockedCpuParts":budget.blocked_parts}));
            } else {
                self.diagnostic_turns_omitted += 1;
            }
        }
    }
    fn completed(&mut self, key: &str, start: Option<u64>) {
        if let Some(start) = start
            && let Some(end) = crate::render_timeline::clock()
        {
            if self.completed_uploads.len() < 128 {
                self.completed_uploads
                    .push(serde_json::json!({"key":key,"admittedNs":start,"publishedNs":end}));
            } else {
                self.completed_uploads_omitted += 1;
            }
        }
    }
}
impl RenderResources {
    /// Ordinary selected animation shares the same per-frame upload allowance
    /// as static meshes and textures. Only a complete immutable prototype can
    /// enter the animation cache; pose encoding never drains this cold work.
    pub fn prepare_animation_static(
        &mut self,
        context: &mut UploadContext<'_>,
        model: &static_glb::StaticModel,
        hash: &str,
        path: &str,
        complete: bool,
    ) -> Result<bool, String> {
        let key = animation_gpu_cache::GpuCache::key(hash)?;
        self.gpu.animation_gpu.select(&key);
        if self.gpu.animation_gpu.bindings.contains_key(&key) {
            return Ok(true);
        }
        if !self.gpu.animation_gpu.pending.contains_key(&key) {
            self.gpu.animation_gpu.admit()?;
            let required = static_mesh_gpu::estimated_gpu_bytes(model)?;
            self.reserve(required, context.derived.bytes()?)?;
            self.gpu.animation_gpu.pending.insert(
                key.clone(),
                animation_gpu_cache::Pending {
                    required,
                    upload: Default::default(),
                },
            );
        }
        loop {
            let _phase = crate::render_timeline::resource_scope("animation.static-upload-slice");
            let pending = self.gpu.animation_gpu.pending.get_mut(&key).unwrap();
            let result = pending.upload.advance(
                context.device,
                context.queue,
                context.sprite_bind_group_layout,
                context.material_data_layout,
                context.white_texture,
                model,
                &mut self.gpu.upload_budget,
                context.observation.as_deref_mut().map(|trace| {
                    (
                        trace,
                        static_upload_events::Resource {
                            path,
                            hash: Some(hash),
                        },
                    )
                }),
                None,
                None,
            )?;
            if let Some(binding) = result {
                self.gpu.animation_gpu.pending.remove(&key);
                self.gpu.animation_gpu.bindings.insert(key, binding);
                self.gpu.animation_gpu.uploads += 1;
                return Ok(true);
            }
            if complete {
                // Explicit offscreen capture requests complete output. Ordinary
                // window frames return and submit their one bounded slice.
                context.queue.submit([]);
                self.finish_upload_turn();
                self.gpu.upload_budget = Default::default();
            } else {
                if let Some(wake) = self
                    .content
                    .mesh_reads
                    .as_ref()
                    .and_then(|lane| lane.wake.as_ref())
                {
                    wake();
                }
                return Ok(false);
            }
        }
    }
    pub(super) fn finish_upload_turn(&mut self) {
        self.gpu.upload_work.finish(
            &self.gpu.upload_budget,
            self.gpu.pending_meshes.len()
                + self.gpu.animation_gpu.pending.len()
                + usize::from(self.gpu.pending_texture.is_some()),
            self.gpu.mesh_requests.len() + usize::from(self.gpu.texture_request.is_some()),
        );
    }
    pub(super) fn record_staging(&mut self) {
        self.gpu.upload_work.peak_uploads = self
            .gpu
            .upload_work
            .peak_uploads
            .max(self.gpu.pending_meshes.len());
        self.gpu.upload_work.peak_requests = self
            .gpu
            .upload_work
            .peak_requests
            .max(self.gpu.mesh_requests.len());
        self.gpu.upload_work.peak_staging = self
            .gpu
            .upload_work
            .peak_staging
            .max(self.gpu.pending_meshes.len() + self.gpu.mesh_requests.len());
    }
    /// Only admitted CPU descriptions for currently demanded, unpublished objects.
    /// No vertices/pixels are copied; program handles survive the CPU/GPU handoff.
    pub fn prepared_materials(
        &mut self,
        items: &[RenderItem],
    ) -> Result<Vec<(Arc<crate::material::graph::Program>, bool)>, String> {
        if self.gpu.pending_meshes.is_empty() && self.gpu.mesh_requests.is_empty() {
            return Ok(Vec::new());
        }
        let mut required = BTreeMap::new();
        for item in items {
            let RenderItem::Mesh3D(draw) = item else {
                continue;
            };
            if self.gpu.mesh_cache.contains_key(&draw.cache_key) {
                continue;
            }
            let mut add = |program: &Arc<crate::material::graph::Program>,
                           sided: bool|
             -> Result<(), String> {
                if draw
                    .material
                    .as_ref()
                    .is_some_and(|m| m.mode != "pbr" || m.alpha != "opaque")
                    || draw.gpu.outline[0] > 0.
                {
                    return Err("MATERIAL_GRAPH_COMBINATION: runtime override requires opaque PBR without outline".into());
                }
                let sided = draw.material.as_ref().map_or(sided, |m| m.double_sided);
                required
                    .entry((program.hash.clone(), sided))
                    .or_insert_with(|| program.clone());
                Ok(())
            };
            let key = draw
                .terrain
                .as_ref()
                .map_or(draw.cache_key.as_str(), |t| t.base_key.as_str());
            if let Some(pending) = self.gpu.pending_meshes.get(key) {
                for part in &pending.model.parts {
                    if let Some(program) = &part.graph {
                        add(program, part.double_sided)?;
                    }
                }
            } else if draw.terrain.is_some()
                && let Some(base) = self.gpu.mesh_cache.get(key)
            {
                for part in &base.parts {
                    if let Some(program) = &part.graph {
                        add(program, part.double_sided)?;
                    }
                }
            } else if self.gpu.mesh_requests.contains_key(key)
                && let Some(lane) = &mut self.content.mesh_reads
                && let Some(model) = lane.peek_ready(key)?
            {
                for part in &model.parts {
                    if let Some(program) = &part.graph {
                        add(program, part.double_sided)?;
                    }
                }
            }
        }
        Ok(required
            .into_iter()
            .map(|((_, sided), program)| (program, sided))
            .collect())
    }

    pub fn upload_observation(&self) -> serde_json::Value {
        let initial = static_mesh_gpu::upload::Budget::default();
        serde_json::json!({"sharedTextures":self.gpu.shared_textures.observation(),"utilization":&self.gpu.upload_work,"turns":self.gpu.upload_work.turns,"peakBytes":self.gpu.upload_work.peak_bytes.max(initial.bytes-self.gpu.upload_budget.bytes),
            "peakWork":self.gpu.upload_work.peak_work.max(initial.work-self.gpu.upload_budget.work),"byteLimit":initial.bytes,"workLimit":initial.work,
            "peakCpuParts":self.gpu.upload_work.peak_parts.max(initial.parts-self.gpu.upload_budget.parts),"cpuPartLimit":initial.parts,
            "peakPendingMeshes":self.gpu.upload_work.peak_uploads,"peakMeshRequests":self.gpu.upload_work.peak_requests,"peakStagingModels":self.gpu.upload_work.peak_staging,
            "pendingMeshes":self.gpu.pending_meshes.len(),"pendingAnimation":self.gpu.animation_gpu.pending.len(),"pendingTextures":usize::from(self.gpu.pending_texture.is_some()),
            "reservedBytes":self.gpu.pending_meshes.values().map(|p|p.required).sum::<u64>()+self.gpu.animation_gpu.pending.values().map(|p|p.required).sum::<u64>()+self.gpu.pending_texture.as_ref().map_or(0,|p|p.image.as_raw().len() as u64)})
    }
    pub(super) fn advance_uploads(
        &mut self,
        context: &mut UploadContext<'_>,
        complete: bool,
    ) -> Result<(), String> {
        loop {
            // This is also called on every cache hit. Aggregate within the
            // current frame so warm no-ops cannot exhaust the cold-event trace.
            let _cost = crate::render_timeline::sum_scope("static-upload.advance");
            for key in self.gpu.pending_meshes.keys().cloned().collect::<Vec<_>>() {
                let pending = self.gpu.pending_meshes.get_mut(&key).unwrap();
                let resource = static_upload_events::Resource {
                    path: &pending.request.path,
                    hash: pending.request.hash.as_deref(),
                };
                let binding = if let Some(template) = &pending.template {
                    if pending.geometry.advance(
                        context.device,
                        context.queue,
                        &pending.model,
                        &mut self.gpu.upload_budget,
                        context.observation.as_deref_mut().map(|t| (t, resource)),
                    )? {
                        if self.gpu.upload_budget.assemble(pending.model.parts.len()) {
                            Some(static_mesh_gpu::assemble_surface(
                                template,
                                &pending.model,
                                std::mem::take(&mut pending.geometry.result),
                            )?)
                        } else {
                            None
                        }
                    } else {
                        None
                    }
                } else {
                    pending.upload.advance(
                        context.device,
                        context.queue,
                        context.sprite_bind_group_layout,
                        context.material_data_layout,
                        context.white_texture,
                        &pending.model,
                        &mut self.gpu.upload_budget,
                        context.observation.as_deref_mut().map(|t| (t, resource)),
                        None,
                        Some(&mut self.gpu.shared_textures),
                    )?
                };
                if let Some(binding) = binding {
                    // Request identity is immutable from decode through publication.
                    if key != pending.request.key {
                        return Err("RESOURCE_CACHE_IDENTITY_MISMATCH".into());
                    }
                    let logical = if pending.template.is_some() {
                        binding.gpu_bytes
                    } else {
                        binding.payload_allocations().map(|(_, n)| n).sum()
                    };
                    if logical != pending.required {
                        return Err("STATIC_RESOURCE_UPLOAD_ACCOUNTING_MISMATCH".into());
                    }
                    let selected = pending.protect || self.gpu.residency.selected(true, &key);
                    let versioned = pending.request.hash.is_some();
                    self.gpu.upload_work.completed(&key, pending.admitted_at);
                    self.gpu.pending_meshes.remove(&key);
                    self.gpu.mesh_cache.insert(key.clone(), binding);
                    if versioned {
                        self.gpu.residency.insert(true, &key);
                        if !selected {
                            self.gpu.residency.unprotect(true, &key);
                        }
                    }
                    self.gpu.static_resource_work.gpu_uploads += 1;
                }
            }
            if let Some(pending) = &mut self.gpu.pending_texture {
                let filter = pending.request.filter;
                let sampler = wgpu::SamplerDescriptor {
                    mag_filter: filter,
                    min_filter: filter,
                    mipmap_filter: if filter == wgpu::FilterMode::Nearest {
                        wgpu::MipmapFilterMode::Nearest
                    } else {
                        wgpu::MipmapFilterMode::Linear
                    },
                    address_mode_u: wgpu::AddressMode::ClampToEdge,
                    address_mode_v: wgpu::AddressMode::ClampToEdge,
                    ..Default::default()
                };
                let resource = static_upload_events::Resource {
                    path: &pending.request.resource.path,
                    hash: pending.request.resource.hash.as_deref(),
                };
                if let Some(binding) = pending.upload.advance(
                    context.device,
                    context.queue,
                    context.sprite_bind_group_layout,
                    &[&pending.image],
                    &sampler,
                    !pending.request.linear,
                    false,
                    &mut self.gpu.upload_budget,
                    context.observation.as_deref_mut().map(|t| (t, resource)),
                    None,
                )? {
                    let key = pending.request.resource.key.clone();
                    let selected = pending.protect || self.gpu.residency.selected(false, &key);
                    if pending.request.resource.hash.is_some() {
                        self.gpu.residency.insert(false, &key);
                        if !selected {
                            self.gpu.residency.unprotect(false, &key);
                        }
                    }
                    self.gpu.upload_work.completed(&key, pending.admitted_at);
                    self.gpu.pending_texture = None;
                    self.gpu.texture_cache.insert(key, binding);
                    self.gpu.static_texture_work.gpu_uploads += 1;
                }
            }
            let pending = !self.gpu.pending_meshes.is_empty() || self.gpu.pending_texture.is_some();
            if !pending {
                break;
            }
            if complete {
                context.queue.submit([]);
                self.finish_upload_turn();
                self.gpu.upload_budget = Default::default();
            } else {
                // No file task is needed to wake the next upload slice, including pause.
                if let Some(wake) = self
                    .content
                    .mesh_reads
                    .as_ref()
                    .and_then(|l| l.wake.as_ref())
                    .or_else(|| {
                        self.content
                            .texture_reads
                            .as_ref()
                            .and_then(|l| l.wake.as_ref())
                    })
                {
                    wake();
                }
                break;
            }
        }
        Ok(())
    }
}
#[cfg(test)]
#[path = "animation_upload_tests.rs"]
mod animation_upload_tests;
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    #[ignore = "actual GPU; cross-model immutable texture aliases, bounded uploads and retirement"]
    fn shared_texture_upload_quota_identity_and_lifetime() {
        let mut r = pollster::block_on(crate::Renderer::offscreen(64, 64)).unwrap();
        r.scene.resources.content.mesh_reads = Some(crate::content::ReadLane::mesh_batch());
        let make = |rgba| {
            let mut m = static_glb::decode(&crate::static_upload_events::tests::glb()).unwrap();
            m.images[0] = image::RgbaImage::from_pixel(2048, 2048, image::Rgba(rgba));
            for p in &mut m.parts {
                if let Some(t) = &mut p.texture {
                    t.min_filter = Some(gltf::texture::MinFilter::LinearMipmapLinear);
                }
            }
            m.texture_mips =
                crate::content::mip::Prepared::for_model(&m.parts, &m.images, 64 * 1024 * 1024)
                    .unwrap();
            m.texture_mips
                .identify(&m.parts, &m.images, 64 * 1024 * 1024)
                .unwrap();
            m
        };
        let model = make([70, 100, 130, 255]);
        let required = static_mesh_gpu::estimated_gpu_bytes(&model).unwrap();
        let texture_bytes = model.texture_mips.identity(0, true, 12).unwrap().1;
        let state = &mut r.scene;
        let mut context = UploadContext {
            device: &r.graphics.device,
            queue: &r.graphics.queue,
            sprite_bind_group_layout: &r.sprite_bind_group_layout,
            material_data_layout: &r.material_data_layout,
            white_texture: &r.white_texture,
            observation: None,
            derived: DerivedUsage {
                meshes: &state.mesh_instances,
                sprites: &state.sprite_instances,
                primitives: &state.primitive_instances,
                materials: &state.material_images,
                controller_bytes: 0,
                skin_input_bytes: 0,
                probe_bytes: 0,
                reflection_bytes: 0,
                reflection_pending_bytes: 0,
                probe_pending_bytes: 0,
            },
        };
        let resources = &mut state.resources;
        resources
            .upload_mesh(&mut context, "a:v1", "a.glb", None, model)
            .unwrap();
        resources
            .upload_mesh(
                &mut context,
                "b:v1",
                "b.glb",
                None,
                make([70, 100, 130, 255]),
            )
            .unwrap();
        assert_eq!(resources.gpu.pending_meshes.len(), 2);
        assert!(resources.gpu.mesh_cache.is_empty());
        for _ in 0..8 {
            if resources.gpu.pending_meshes.is_empty() {
                break;
            }
            resources.finish_static_reads(&mut context).unwrap();
            context.queue.submit([]);
        }
        assert!(resources.gpu.pending_meshes.is_empty());
        resources.finish_static_reads(&mut context).unwrap();
        assert_eq!(
            resources.gpu.upload_work.total_bytes,
            required * 2 - texture_bytes
        );
        let a = &resources.gpu.mesh_cache["a:v1"];
        let b = &resources.gpu.mesh_cache["b:v1"];
        assert!(Arc::ptr_eq(&a.textures[0], &b.textures[0]));
        assert_eq!(
            a.payload_allocations().map(|(_, n)| n).sum::<u64>(),
            required
        );
        assert_eq!(
            resources.static_asset_gpu_payload_bytes(true).unwrap(),
            required * 2 - texture_bytes
        );
        let weak = Arc::downgrade(&a.textures[0]);
        assert_eq!(resources.gpu.shared_textures.observation()["hits"], 1);
        assert_eq!(
            resources.gpu.shared_textures.observation()["avoidedBytes"],
            texture_bytes
        );
        resources.gpu.mesh_cache.remove("a:v1");
        assert!(weak.upgrade().is_some());
        assert_eq!(
            resources.static_asset_gpu_payload_bytes(true).unwrap(),
            required
        );
        let before = resources.gpu.shared_textures.observation()["created"]
            .as_u64()
            .unwrap();
        resources
            .upload_mesh(
                &mut context,
                "a:v2",
                "a.glb",
                None,
                make([100, 70, 130, 255]),
            )
            .unwrap();
        for _ in 0..8 {
            if resources.gpu.pending_meshes.is_empty() {
                break;
            }
            resources.finish_static_reads(&mut context).unwrap();
            context.queue.submit([]);
        }
        assert!(!Arc::ptr_eq(
            &resources.gpu.mesh_cache["a:v2"].textures[0],
            &resources.gpu.mesh_cache["b:v1"].textures[0]
        ));
        assert_eq!(
            resources.gpu.shared_textures.observation()["created"],
            before + 1
        );
        let work = resources.upload_observation();
        assert!(work["peakBytes"].as_u64().unwrap() <= 8 * 1024 * 1024);
        assert!(work["peakWork"].as_u64().unwrap() <= 16);
        resources.clear_static();
        assert!(weak.upgrade().is_none());
        assert_eq!(resources.static_asset_gpu_payload_bytes(true).unwrap(), 0);
        assert_eq!(resources.gpu.shared_textures.observation()["live"], 0);
        assert_eq!(resources.gpu.shared_textures.observation()["entries"], 0);
        let out =
            std::path::PathBuf::from(std::env::var_os("AIGAME_STATIC_RESOURCE_ARTIFACTS").unwrap());
        std::fs::create_dir_all(&out).unwrap();
        std::fs::write(out.join("shared-textures.json"),serde_json::to_vec_pretty(&serde_json::json!({"status":"PASS","aliasesSameAllocation":true,"changedPixelsSeparate":true,"retiredBytes":0,"work":work})).unwrap()).unwrap();
    }
    #[test]
    fn upload_utilization_separates_work_and_waiting() {
        let mut work = Work::default();
        let mut budget = static_mesh_gpu::upload::Budget::default();
        work.finish(&budget, 0, 2);
        assert_eq!(work.waiting_preparation_turns, 1);
        budget.bytes -= 1024;
        budget.work = 0;
        assert!(!budget.item());
        work.finish(&budget, 2, 2);
        assert_eq!(work.total_bytes, 1024);
        assert_eq!(work.total_gpu_work, 16);
        assert_eq!(work.work_limited_turns, 1);
        assert_eq!(work.byte_limited_turns, 0);
        assert_eq!(work.pending_upload_turns, 1);
        assert_eq!(work.unused_bytes_with_upload, 8 * 1024 * 1024 - 1024);
        let mut budget = static_mesh_gpu::upload::Budget::default();
        assert!(budget.assemble(64));
        assert!(!budget.assemble(1));
        work.finish(&budget, 1, 0);
        assert_eq!(work.cpu_limited_turns, 1);
        assert_eq!(work.total_cpu_parts, 64);
        assert_eq!(work.used_turns, 2);
    }
    #[test]
    #[ignore = "actual GPU; independent bounded preparation/upload stages"]
    fn prepared_reads_overlap_full_upload_slots() {
        use sha2::Digest;
        let root =
            std::path::PathBuf::from(std::env::var_os("AIGAME_STATIC_RESOURCE_ARTIFACTS").unwrap());
        std::fs::create_dir_all(&root).unwrap();
        let mut r = pollster::block_on(crate::Renderer::offscreen(64, 64)).unwrap();
        let (wake, done) = std::sync::mpsc::channel();
        let owner = std::thread::current().id();
        let mut lane = crate::content::ReadLane::mesh_batch();
        lane.wake = Some(Arc::new(move || {
            if std::thread::current().id() != owner {
                let _ = wake.send(());
            }
        }));
        r.scene.resources.content.mesh_reads = Some(lane);
        let state = &mut r.scene;
        let mut context = UploadContext {
            device: &r.graphics.device,
            queue: &r.graphics.queue,
            sprite_bind_group_layout: &r.sprite_bind_group_layout,
            material_data_layout: &r.material_data_layout,
            white_texture: &r.white_texture,
            observation: None,
            derived: DerivedUsage {
                meshes: &state.mesh_instances,
                sprites: &state.sprite_instances,
                primitives: &state.primitive_instances,
                materials: &state.material_images,
                controller_bytes: 0,
                skin_input_bytes: 0,
                probe_bytes: 0,
                reflection_bytes: 0,
                reflection_pending_bytes: 0,
                probe_pending_bytes: 0,
            },
        };
        let resources = &mut state.resources;
        resources.gpu.upload_budget.bytes = 0;
        resources.gpu.upload_budget.work = 0;
        for (name, id) in [("held-a.glb", "a"), ("held-b.glb", "b")] {
            let hash = id.repeat(64);
            let key = static_mesh_gpu::versioned_key(name, &hash).unwrap();
            resources
                .upload_mesh(
                    &mut context,
                    &key,
                    name,
                    Some(&hash),
                    static_glb::decode(&crate::static_upload_events::tests::glb()).unwrap(),
                )
                .unwrap();
        }
        let reads: Vec<_> = (1..=3)
            .map(|n| {
                let path = format!("read-{n}.obj");
                let bytes = format!("v 0 0 0\nv {n} 0 0\nv 0 {n} 0\nf 1 2 3\n");
                std::fs::write(root.join(&path), &bytes).unwrap();
                let hash = format!("{:x}", sha2::Sha256::digest(bytes));
                (
                    static_mesh_gpu::versioned_key(&path, &hash).unwrap(),
                    path,
                    hash,
                )
            })
            .collect();
        for (key, path, hash) in &reads {
            assert!(
                !resources
                    .load_mesh(&mut context, key, path, &root, Some(hash))
                    .unwrap()
            );
        }
        for _ in 0..2 {
            done.recv_timeout(std::time::Duration::from_secs(10))
                .unwrap();
        }
        for (key, path, hash) in &reads {
            assert!(
                !resources
                    .load_mesh(&mut context, key, path, &root, Some(hash))
                    .unwrap()
            );
        }
        assert_eq!(resources.gpu.pending_meshes.len(), 2);
        assert_eq!(resources.gpu.mesh_requests.len(), 2);
        let lane = resources.content.mesh_reads.as_ref().unwrap();
        assert_eq!(lane.work.submitted, 2);
        assert_eq!(lane.work.delivered, 0);
        assert!(
            resources.gpu.mesh_cache.is_empty(),
            "no partial publication or overflow into a third slot"
        );
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(10);
        while reads
            .iter()
            .any(|(key, _, _)| !resources.gpu.mesh_cache.contains_key(key))
        {
            assert!(std::time::Instant::now() < deadline);
            resources.finish_static_reads(&mut context).unwrap();
            for (key, path, hash) in &reads {
                resources
                    .load_mesh(&mut context, key, path, &root, Some(hash))
                    .unwrap();
            }
            context.queue.submit([]);
            std::thread::yield_now();
        }
        assert_eq!(resources.gpu.static_resource_work.gpu_uploads, 5);
        let work = resources.upload_observation();
        assert_eq!(work["peakStagingModels"], 4);
        assert_eq!(work["peakPendingMeshes"], 2);
        assert_eq!(work["peakMeshRequests"], 2);
        assert!(work["peakBytes"].as_u64().unwrap() <= 8 * 1024 * 1024);
        assert!(work["peakWork"].as_u64().unwrap() <= 16);
        resources.clear_static();
        assert_eq!(resources.static_asset_gpu_payload_bytes(true).unwrap(), 0);
        std::fs::write(root.join("overlap.json"),serde_json::to_vec_pretty(&serde_json::json!({"status":"PASS","readyReadsWhileUploadsHeld":2,"thirdReadDeferred":true,"work":work,"retiredBytes":0})).unwrap()).unwrap();
    }
    #[test]
    #[ignore = "actual GPU; admitted material preparation precedes atomic mesh publication"]
    fn prepared_material_compiles_before_upload_and_reuses_at_publication() {
        use crate::visual::snapshot::{snapshot_render_items, snapshot_scene3d};
        let root = std::path::PathBuf::from(std::env::var_os("AIGAME_GRAPH_EVIDENCE").unwrap());
        let snapshot: serde_json::Value =
            serde_json::from_slice(&std::fs::read(root.join("snapshot.json")).unwrap()).unwrap();
        let mut draw = snapshot_render_items(&snapshot)
            .unwrap()
            .into_iter()
            .find_map(|i| match i {
                RenderItem::Mesh3D(m) => Some(m),
                _ => None,
            })
            .unwrap();
        let hash = "a".repeat(64);
        let key = static_mesh_gpu::versioned_key("pending.glb", &hash).unwrap();
        let target = Arc::make_mut(&mut draw);
        target.cache_key = key.clone();
        target.project_path = Some("pending.glb".into());
        target.expected_hash = Some(hash.clone());
        target.material = None;
        let items = vec![RenderItem::Mesh3D(draw)];
        let program=crate::material::graph::compile(&serde_json::json!({"version":1,"nodes":[{"id":"c","op":"constant","value":[0.4,0.6,0.2]}],"outputs":{"baseColor":"c"}})).unwrap();
        let program = Arc::new(program);
        let mut model = static_glb::decode(&crate::static_upload_events::tests::glb()).unwrap();
        for part in &mut model.parts {
            part.graph = Some(program.clone());
        }
        let mut r = pollster::block_on(crate::Renderer::offscreen(1280, 720)).unwrap();
        let (wake, done) = std::sync::mpsc::channel();
        let mut lane = crate::content::ReadLane::mesh_batch();
        lane.wake = Some(Arc::new(move || {
            let _ = wake.send(());
        }));
        lane.request(&key, move || Ok(model)).unwrap();
        done.recv_timeout(std::time::Duration::from_secs(5))
            .unwrap();
        r.scene.resources.content.mesh_reads = Some(lane);
        r.scene.resources.gpu.mesh_requests.insert(
            key.clone(),
            MeshRequest {
                key: key.clone(),
                path: "pending.glb".into(),
                hash: Some(hash.clone()),
                template: None,
            },
        );
        r.scene_pipeline.set_material_wake(Arc::new(|| {}));
        let pending = r.scene.resources.prepared_materials(&items).unwrap();
        assert!(!pending.is_empty());
        assert!(Arc::ptr_eq(&pending[0].0, &program));
        let mut selected = crate::gpu_wgpu::render_pipeline::selection::Selected {
            meshes: vec![],
            ordered: vec![],
        };
        let mut deferred = vec![];
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(20);
        while r.scene_pipeline.graph_work().0 == 0 {
            assert!(std::time::Instant::now() < deadline);
            r.scene_pipeline
                .prepare_materials(&r.graphics.device, &mut selected, &mut deferred, &pending)
                .unwrap();
            std::thread::sleep(std::time::Duration::from_millis(1));
        }
        assert!(
            !r.scene.resources.gpu.mesh_cache.contains_key(&key),
            "compiled material does not publish incomplete model"
        );
        assert_eq!(r.scene_pipeline.graph_work(), (1, 1));
        assert!(r.scene.resources.gpu.pending_meshes.is_empty());
        assert_eq!(
            r.scene
                .resources
                .content
                .mesh_reads
                .as_ref()
                .unwrap()
                .work
                .delivered,
            0,
            "inspection keeps ownership in the bounded result slot"
        );
        assert_eq!(r.scene.resources.upload_observation()["reservedBytes"], 0);
        r.scene.resources.gpu.upload_budget.bytes = 0;
        r.scene.resources.gpu.upload_budget.work = 0;
        assert!(
            !r.preparation()
                .load_mesh(&key, "pending.glb", &root, Some(&hash))
                .unwrap()
        );
        assert_eq!(r.scene.resources.gpu.pending_meshes.len(), 1);
        let uploading = r.scene.resources.prepared_materials(&items).unwrap();
        r.scene_pipeline
            .prepare_materials(&r.graphics.device, &mut selected, &mut deferred, &uploading)
            .unwrap();
        assert_eq!(r.scene_pipeline.graph_work(), (1, 1));
        let scene = snapshot_scene3d(&snapshot, 1280, 720).unwrap();
        let camera = crate::gpu_wgpu::drawing::CameraUniform {
            origin: [0.; 2],
            extent: [1280., 720.],
            basis: [1., 0., 0., 1.],
        };
        assert!(r.render(&items, camera, scene, &root, None).unwrap());
        assert!(r.scene.deferred_objects.is_empty());
        assert!(r.scene.resources.gpu.mesh_cache.contains_key(&key));
        assert_eq!(
            r.scene_pipeline.graph_work(),
            (1, 1),
            "CPU/GPU handoff cannot restart compilation"
        );
        let work = r.scene_pipeline.material_observation();
        r.release_presentation_resources();
        assert_eq!(r.scene_pipeline.graph_work().0, 0);
        assert_eq!(r.scene.owned_resource_gpu_payload_bytes().unwrap(), 0);
        let out =
            std::path::PathBuf::from(std::env::var_os("AIGAME_STATIC_RESOURCE_ARTIFACTS").unwrap());
        std::fs::create_dir_all(&out).unwrap();
        std::fs::write(out.join("early-material.json"),serde_json::to_vec_pretty(&serde_json::json!({"status":"PASS","compiledBeforePublication":true,"handoffRecompiles":0,"work":work,"retiredBytes":0})).unwrap()).unwrap();
    }
    #[test]
    #[ignore = "actual GPU, staged upload quotas and cancellation"]
    fn staged_upload_budget_atomic_publication_and_retirement() {
        let mut r = pollster::block_on(crate::Renderer::offscreen(64, 64)).unwrap();
        r.scene.resources.content.mesh_reads = Some(crate::content::ReadLane::mesh_batch());
        let make = || {
            let mut model = static_glb::decode(&crate::static_upload_events::tests::glb()).unwrap();
            assert!(!model.images.is_empty());
            model.images[0] =
                image::RgbaImage::from_pixel(2048, 2048, image::Rgba([70, 100, 130, 255]));
            model.texture_mips = crate::content::mip::Prepared::for_model(
                &model.parts,
                &model.images,
                128 * 1024 * 1024,
            )
            .unwrap();
            model
        };
        let model = make();
        let required = static_mesh_gpu::estimated_gpu_bytes(&model).unwrap();
        assert!(required > 8 * 1024 * 1024);
        let state = &mut r.scene;
        let mut context = UploadContext {
            device: &r.graphics.device,
            queue: &r.graphics.queue,
            sprite_bind_group_layout: &r.sprite_bind_group_layout,
            material_data_layout: &r.material_data_layout,
            white_texture: &r.white_texture,
            observation: None,
            derived: DerivedUsage {
                meshes: &state.mesh_instances,
                sprites: &state.sprite_instances,
                primitives: &state.primitive_instances,
                materials: &state.material_images,
                controller_bytes: 0,
                skin_input_bytes: 0,
                probe_bytes: 0,
                reflection_bytes: 0,
                reflection_pending_bytes: 0,
                probe_pending_bytes: 0,
            },
        };
        let resources = &mut state.resources;
        let hash = "a".repeat(64);
        let key = static_mesh_gpu::versioned_key("large.glb", &hash).unwrap();
        resources
            .upload_mesh(&mut context, &key, "large.glb", Some(&hash), model)
            .unwrap();
        assert!(
            !resources.gpu.mesh_cache.contains_key(&key),
            "partial texture cannot publish"
        );
        assert_eq!(
            resources.static_asset_gpu_payload_bytes(true).unwrap(),
            required,
            "charge full reservation before partial allocation"
        );
        assert!(
            resources
                .reserve(resources.gpu.static_mesh_budget - required + 1, 0)
                .is_err(),
            "private reservations enforce aggregate budget"
        );
        resources.cancel_reads();
        assert!(resources.gpu.pending_meshes.is_empty());
        assert_eq!(resources.static_asset_gpu_payload_bytes(true).unwrap(), 0);
        context.queue.submit([]);
        resources.gpu.upload_budget = Default::default();
        resources
            .upload_mesh(&mut context, &key, "large.glb", Some(&hash), make())
            .unwrap();
        let mut turns = 1;
        while !resources.gpu.mesh_cache.contains_key(&key) {
            let observation = resources.upload_observation();
            assert!(observation["peakBytes"].as_u64().unwrap() <= 8 * 1024 * 1024);
            assert!(observation["peakWork"].as_u64().unwrap() <= 16);
            context.queue.submit([]);
            resources.finish_static_reads(&mut context).unwrap();
            turns += 1;
            assert!(turns < 32);
        }
        assert!(turns >= 3);
        assert_eq!(
            resources.gpu.mesh_cache.get(&key).unwrap().gpu_bytes,
            required
        );
        assert_eq!(
            resources.static_asset_gpu_payload_bytes(true).unwrap(),
            required,
            "publication transfers reservation without double counting"
        );
        let report = resources.upload_observation();
        assert_eq!(report["reservedBytes"], 0);
        resources.clear_static();
        assert_eq!(resources.static_asset_gpu_payload_bytes(true).unwrap(), 0);
        let mut shared = static_glb::decode(&crate::static_upload_events::tests::glb()).unwrap();
        let bytes = crate::static_upload_events::tests::glb();
        shared.parts = (0..130)
            .map(|_| static_glb::decode(&bytes).unwrap().parts.remove(0))
            .collect();
        resources.gpu.upload_budget = Default::default();
        resources
            .upload_mesh(&mut context, &key, "large.glb", Some(&hash), shared)
            .unwrap();
        assert!(!resources.gpu.mesh_cache.contains_key(&key));
        assert_eq!(resources.upload_observation()["peakCpuParts"], 64);
        assert!(
            resources.gpu.upload_budget.work > 0,
            "shared bindings cannot spend the GPU creation quota"
        );
        resources.finish_static_reads(&mut context).unwrap();
        assert!(!resources.gpu.mesh_cache.contains_key(&key));
        resources.finish_static_reads(&mut context).unwrap();
        assert_eq!(resources.gpu.mesh_cache.get(&key).unwrap().parts.len(), 130);
        resources.clear_static();
        assert_eq!(resources.static_asset_gpu_payload_bytes(true).unwrap(), 0);
        let root =
            std::path::PathBuf::from(std::env::var_os("AIGAME_STATIC_RESOURCE_ARTIFACTS").unwrap());
        std::fs::create_dir_all(&root).unwrap();
        std::fs::write(root.join("staged-upload.json"),serde_json::to_vec_pretty(&serde_json::json!({"status":"PASS","turns":turns,"required":required,"work":report,"partialNotPublished":true,"cancelledReservationReleased":true,"aggregateBudgetEnforced":true,"retiredBytes":0})).unwrap()).unwrap();
    }
}
