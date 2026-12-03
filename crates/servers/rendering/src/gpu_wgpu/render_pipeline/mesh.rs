//! Shared mesh encoding for every scene view. No feature or Renderer access.
use super::DrawResources;
use crate::gpu_wgpu::drawing::{GpuMesh3D, Vertex3D};
use glam::Mat4;
use std::{borrow::Cow, mem::size_of};
#[cfg(test)]
#[path = "auxiliary_culling_tests.rs"]
mod culling_tests;
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, PartialOrd, Ord)]
struct Variant {
    double_sided: bool,
    mirrored: bool,
    blend: bool,
    outline: bool,
    capture: bool,
}
impl Variant {
    fn surface(double_sided: bool, mirrored: bool, blend: bool, capture: bool) -> Self {
        Self {
            double_sided,
            mirrored,
            blend: blend && !capture,
            capture,
            outline: false,
        }
    }
    fn outline(mirrored: bool) -> Self {
        Self {
            mirrored,
            outline: true,
            ..Self::default()
        }
    }
}
#[derive(Debug, Clone)]
struct Variants {
    shader: wgpu::ShaderModule,
    layout: wgpu::PipelineLayout,
    pipelines: std::collections::BTreeMap<Variant, wgpu::RenderPipeline>,
}
impl Variants {
    pub fn new(
        device: &wgpu::Device,
        format: wgpu::TextureFormat,
        scene3d_bind_group_layout: &wgpu::BindGroupLayout,
        sprite_bind_group_layout: &wgpu::BindGroupLayout,
        material_data_layout: &wgpu::BindGroupLayout,
        program: Option<&crate::material::graph::Program>,
    ) -> Self {
        let mut source = format!(
            "{}\n{}\n{}\n{}",
            include_str!("../../player-mesh3d.wgsl"),
            include_str!("../../direct-pbr.wgsl"),
            super::shadow::DESKTOP_RECEIVER,
            include_str!("../../water-material.wgsl")
        );
        if let Some(program) = program {
            source = source.replace("// MATERIAL_GRAPH_SURFACE", "let graph = material_graph(input,base,emission,rough); base=graph.base; emission=graph.emission; rough=graph.rough;");
            source.push_str(&program.wgsl);
        }
        source.push_str(include_str!("../../scene-uniform.wgsl"));
        source.push_str(include_str!("../../blade-wind.wgsl"));
        source.push_str(include_str!("../../mesh-distance.wgsl"));
        source.push_str(concat!(include_str!("../../swell-packet.wgsl"), "\n", include_str!("../../water-waves.wgsl")));
        source.push_str(concat!(include_str!("sky-corners.wgsl"), include_str!("sky-radiance.wgsl"), "\n", include_str!("environment.wgsl")));
        source.push_str(include_str!("spatial.wgsl"));
        source.push_str(include_str!("environment-visibility.wgsl"));
        source.push_str(include_str!("light-probes.wgsl"));
        let mesh_shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("generic-player-mesh3d-shader"),
            source: wgpu::ShaderSource::Wgsl(Cow::Owned(source)),
        });
        let mesh_pipeline_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("generic-player-mesh3d-pipeline-layout"),
            bind_group_layouts: &[
                Some(&scene3d_bind_group_layout),
                Some(&sprite_bind_group_layout),
                Some(&sprite_bind_group_layout),
                Some(&material_data_layout),
            ],
            immediate_size: 0,
        });
        let mut result = Self {
            shader: mesh_shader,
            layout: mesh_pipeline_layout,
            pipelines: Default::default(),
        };
        if program.is_none() {
            // Default materials support every existing blend/outline/capture mode.
            for mirrored in [false, true] {
                for double_sided in [false, true] {
                    for blend in [false, true] {
                        result.ensure(
                            device,
                            format,
                            Variant::surface(double_sided, mirrored, blend, false),
                        );
                    }
                    result.ensure(
                        device,
                        format,
                        Variant::surface(double_sided, mirrored, false, true),
                    );
                }
                result.ensure(device, format, Variant::outline(mirrored));
            }
        }
        result
    }
    fn contains(&self, key: Variant) -> bool {
        self.pipelines.contains_key(&key)
    }
    fn get(&self, key: Variant) -> Result<&wgpu::RenderPipeline, String> {
        self.pipelines
            .get(&key)
            .ok_or_else(|| "MESH_PIPELINE_VARIANT_MISSING".into())
    }
    fn ensure(&mut self, device: &wgpu::Device, format: wgpu::TextureFormat, key: Variant) {
        if self.contains(key) {
            return;
        }
        let Variant {
            double_sided,
            mirrored,
            blend: alpha_blend,
            outline,
            capture,
        } = key;
        let front_face = if mirrored {
            wgpu::FrontFace::Cw
        } else {
            wgpu::FrontFace::Ccw
        };
        let cull_mode = if double_sided {
            None
        } else {
            Some(if outline {
                wgpu::Face::Front
            } else {
                wgpu::Face::Back
            })
        };
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("generic-player-mesh3d-pipeline"),
            layout: Some(&self.layout),
            vertex: wgpu::VertexState {
                module: &self.shader,
                entry_point: Some(if outline { "vs_outline" } else { "vs_main" }),
                buffers: &[
                    Some(wgpu::VertexBufferLayout {
                        array_stride: size_of::<Vertex3D>() as wgpu::BufferAddress,
                        step_mode: wgpu::VertexStepMode::Vertex,
                        attributes: &wgpu::vertex_attr_array![
                            0 => Float32x3,
                            1 => Float32x3,
                            7 => Float32x2,
                            12 => Float32x3,
                            14 => Float32x4
                        ],
                    }),
                    Some(wgpu::VertexBufferLayout {
                        array_stride: size_of::<GpuMesh3D>() as wgpu::BufferAddress,
                        step_mode: wgpu::VertexStepMode::Instance,
                        attributes: &wgpu::vertex_attr_array![
                            2 => Float32x4,
                            3 => Float32x4,
                            4 => Float32x4,
                            5 => Float32x4,
                            6 => Float32x4,
                            8 => Float32,
                            9 => Float32x3,
                            10 => Float32x3,
                            11 => Float32x4,
                            13 => Float32x3,
                            15 => Float32x3
                        ],
                    }),
                ],
                compilation_options: wgpu::PipelineCompilationOptions::default(),
            },
            fragment: Some(wgpu::FragmentState {
                module: &self.shader,
                entry_point: Some(if outline { "fs_outline" } else { "fs_main" }),
                targets: &[Some(wgpu::ColorTargetState {
                    format,
                    blend: Some(if alpha_blend {
                        wgpu::BlendState::ALPHA_BLENDING
                    } else {
                        wgpu::BlendState::REPLACE
                    }),
                    write_mask: wgpu::ColorWrites::ALL,
                })],
                compilation_options: wgpu::PipelineCompilationOptions::default(),
            }),
            primitive: wgpu::PrimitiveState {
                topology: wgpu::PrimitiveTopology::TriangleList,
                front_face,
                cull_mode,
                ..Default::default()
            },
            depth_stencil: Some(wgpu::DepthStencilState {
                format: wgpu::TextureFormat::Depth32Float,
                depth_write_enabled: Some(!alpha_blend),
                depth_compare: Some(wgpu::CompareFunction::Less),
                stencil: wgpu::StencilState::default(),
                bias: wgpu::DepthBiasState::default(),
            }),
            multisample: wgpu::MultisampleState {
                count: if capture { 1 } else { crate::SAMPLE_COUNT },
                ..Default::default()
            },
            multiview_mask: None,
            cache: None,
        });
        self.pipelines.insert(key, pipeline);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    #[ignore = "actual GPU; independent programs share the existing bounded resource pool"]
    fn independent_materials_prepare_in_bounded_pair() {
        let mut r = pollster::block_on(crate::Renderer::offscreen(64, 64)).unwrap();
        r.scene_pipeline
            .set_material_wake(std::sync::Arc::new(|| {}));
        let pending:Vec<_>=[0.2,0.8].into_iter().map(|x|(std::sync::Arc::new(crate::material::graph::compile(&serde_json::json!({"version":1,"nodes":[{"id":"c","op":"constant","value":[x,0.6,0.2]}],"outputs":{"baseColor":"c"}})).unwrap()),false)).collect();
        r.scene_pipeline
            .mesh
            .prepare(&r.graphics.device, &[], &pending)
            .unwrap();
        assert_eq!(
            r.scene_pipeline.material_observation()["jobs"]["submitted"],
            2
        );
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(20);
        while r.scene_pipeline.graph_work().0 < 2 {
            assert!(std::time::Instant::now() < deadline);
            r.scene_pipeline
                .mesh
                .prepare(&r.graphics.device, &[], &pending)
                .unwrap();
            std::thread::sleep(std::time::Duration::from_millis(1));
        }
        let work = r.scene_pipeline.material_observation();
        assert_eq!(work["jobs"]["peak_in_flight"], 2);
        assert_eq!(work["compilations"], 2);
        r.release_presentation_resources();
        assert_eq!(r.scene_pipeline.graph_work().0, 0);
        let out =
            std::path::PathBuf::from(std::env::var_os("AIGAME_STATIC_RESOURCE_ARTIFACTS").unwrap());
        std::fs::create_dir_all(&out).unwrap();
        std::fs::write(out.join("parallel-materials.json"),serde_json::to_vec_pretty(&serde_json::json!({"status":"PASS","work":work,"retiredGraphs":0,"workerLimit":ai_game_resources::pool::WORKERS})).unwrap()).unwrap();
    }
    #[test]
    #[ignore = "actual GPU, held compilation, partial frame and generation cancellation"]
    fn background_graph_partial_frame_cancellation_and_reentry() {
        use crate::visual::snapshot::{snapshot_render_items, snapshot_scene3d};
        let root = std::path::PathBuf::from(std::env::var_os("AIGAME_GRAPH_EVIDENCE").unwrap());
        let snapshot: serde_json::Value =
            serde_json::from_slice(&std::fs::read(root.join("snapshot.json")).unwrap()).unwrap();
        let mut items = snapshot_render_items(&snapshot).unwrap();
        items.push(crate::visual::draw::RenderItem::UiPrimitive(
            crate::gpu_wgpu::drawing::GpuPrimitive {
                position: [0., 0.],
                size: [100., 30.],
                layer: 1.,
                color: [1.; 4],
                basis: [1., 0., 0., 1.],
            },
        ));
        let mut r = pollster::block_on(crate::Renderer::offscreen(1280, 720)).unwrap();
        let scene = snapshot_scene3d(&snapshot, 1280, 720).unwrap();
        let camera = crate::gpu_wgpu::drawing::CameraUniform {
            origin: [0.; 2],
            extent: [1280., 720.],
            basis: [1., 0., 0., 1.],
        };
        assert!(
            r.preparation()
                .prepare(&items, scene, &root, true)
                .unwrap()
                .is_some()
        );
        let program = r
            .scene
            .resources
            .gpu
            .mesh_cache
            .iter()
            .flat_map(|(_, m)| &m.parts)
            .find_map(|p| p.graph.as_ref())
            .unwrap();
        let mut variants = std::collections::BTreeSet::new();
        for (mesh, _) in items.iter().filter_map(|i| match i {
            crate::visual::draw::RenderItem::Mesh3D(m) => Some((m, ())),
            _ => None,
        }) {
            if let Some(model) = r.scene.resources.gpu.mesh_cache.get(&mesh.cache_key) {
                for part in &model.parts {
                    if part.graph.is_some() {
                        let sided = mesh
                            .material
                            .as_ref()
                            .map_or(part.double_sided, |m| m.double_sided);
                        for mirrored in [false, true] {
                            for capture in [false, true] {
                                variants.insert(Variant::surface(sided, mirrored, false, capture));
                            }
                        }
                    }
                }
            }
        }
        let key = format!("material:0:{}:{variants:?}", program.hash);
        let (release, wait) = std::sync::mpsc::channel();
        let (started, entered) = std::sync::mpsc::channel();
        let mut jobs = crate::content::ReadLane::default();
        jobs.poll(&key, move || {
            started.send(()).unwrap();
            wait.recv().unwrap();
            Err("OLD_COMPILATION_FAILURE".into())
        })
        .unwrap();
        entered
            .recv_timeout(std::time::Duration::from_secs(5))
            .unwrap();
        r.scene_pipeline.mesh.jobs = Some(jobs);
        let outcome = r
            .render_with_publication(&items, camera, scene, &root, None, false, |_| Ok(()))
            .unwrap();
        assert_eq!(outcome, crate::gpu_wgpu::renderer::FrameOutcome::Submitted);
        assert!(!r.scene.deferred_objects.is_empty());
        assert_eq!(r.scene_pipeline.mesh.compilations, 0);
        r.scene_pipeline.cancel_materials();
        release.send(()).unwrap();
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(20);
        while r
            .render_with_publication(&items, camera, scene, &root, None, true, |_| Ok(()))
            .unwrap()
            != crate::gpu_wgpu::renderer::FrameOutcome::Submitted
        {
            assert!(std::time::Instant::now() < deadline);
            std::thread::sleep(std::time::Duration::from_millis(1));
        }
        let work = r.scene_pipeline.material_observation();
        assert_eq!(work["jobs"]["peak_in_flight"], 1);
        assert_eq!(work["jobs"]["cancelled"], 1);
        assert_eq!(work["jobs"]["discarded"], 1);
        let compiled = r.scene_pipeline.mesh.compilations;
        assert!(compiled > 0);
        for _ in 0..3 {
            assert!(r.render(&items, camera, scene, &root, None).unwrap());
        }
        assert_eq!(r.scene_pipeline.mesh.compilations, compiled);
        r.release_presentation_resources();
        assert_eq!(r.scene_pipeline.mesh.graphs.len(), 0);
        let out =
            std::path::PathBuf::from(std::env::var_os("AIGAME_STATIC_RESOURCE_ARTIFACTS").unwrap());
        std::fs::create_dir_all(&out).unwrap();
        std::fs::write(out.join("background-graph.json"),serde_json::to_vec_pretty(&serde_json::json!({"status":"PASS","partialFrameWhileWorkerHeld":true,"lateFailureDiscarded":true,"warmRecompiles":0,"retiredGraphs":0,"work":work})).unwrap()).unwrap();
    }
    #[test]
    #[ignore = "actual GPU; bounded demand-driven material graph pipeline variants"]
    fn graph_variants_prepare_only_needed_surface_modes() {
        let renderer = pollster::block_on(crate::Renderer::offscreen(64, 64)).unwrap();
        let mesh = &renderer.scene_pipeline.mesh;
        assert_eq!(
            mesh.default.pipelines.len(),
            14,
            "all ordinary material modes retained"
        );
        let program=crate::material::graph::compile(&serde_json::json!({"version":1,"nodes":[{"id":"c","op":"constant","value":[0.4,0.6,0.2]}],"outputs":{"baseColor":"c"}})).unwrap();
        let mut graph = Variants::new(
            &renderer.graphics.device,
            mesh.format,
            &mesh.scene_layout,
            &mesh.texture_layout,
            &mesh.material_layout,
            Some(&program),
        );
        assert!(graph.pipelines.is_empty());
        for double_sided in [false, true] {
            for _ in 0..2 {
                for mirrored in [false, true] {
                    for capture in [false, true] {
                        graph.ensure(
                            &renderer.graphics.device,
                            mesh.format,
                            Variant::surface(double_sided, mirrored, false, capture),
                        );
                    }
                }
            }
            assert_eq!(graph.pipelines.len(), if double_sided { 8 } else { 4 });
        }
        assert!(graph.pipelines.keys().all(|key| !key.blend && !key.outline));
        assert!(
            graph.get(Variant::outline(false)).is_err(),
            "unprepared variants must fail explicitly"
        );
        let root = std::path::PathBuf::from(
            std::env::var_os("AIGAME_STATIC_RESOURCE_ARTIFACTS").expect("artifact root"),
        );
        std::fs::create_dir_all(&root).unwrap();
        std::fs::write(root.join("graph-variants.json"),serde_json::to_vec_pretty(&serde_json::json!({"status":"PASS","defaultVariants":14,"oneSurfaceType":4,"twoSurfaceTypes":8,"repeatPreparationAdds":0,"unpreparedFails":true,"scope":"Actual WGPU pipeline creation; image parity and release verified separately."})).unwrap()).unwrap();
    }
}
#[derive(Debug)]
pub(super) struct MeshPipelines {
    sprites: super::sprite3d::Pipelines,
    default: Variants,
    graphs: std::collections::BTreeMap<String, Variants>,
    format: wgpu::TextureFormat,
    scene_layout: wgpu::BindGroupLayout,
    texture_layout: wgpu::BindGroupLayout,
    material_layout: wgpu::BindGroupLayout,
    pub compilations: u64,
    jobs: Option<crate::content::ReadLane<Variants>>,
    epoch: u64,
}
impl MeshPipelines {
    pub fn new(
        device: &wgpu::Device,
        scene: &wgpu::BindGroupLayout,
        texture: &wgpu::BindGroupLayout,
        material: &wgpu::BindGroupLayout,
        layouts: &super::owners::Layouts<'_>,
    ) -> Result<Self, String> {
        let format = super::SCENE_FORMAT;
        let depth = layouts.get("particle.depth")?;
        Ok(Self {
            sprites: super::sprite3d::Pipelines::new(device, format, scene, texture, depth),
            default: Variants::new(device, format, scene, texture, material, None),
            graphs: Default::default(),
            format,
            scene_layout: scene.clone(),
            texture_layout: texture.clone(),
            material_layout: material.clone(),
            compilations: 0,
            jobs: None,
            epoch: 0,
        })
    }
    pub fn set_wake(&mut self, wake: std::sync::Arc<dyn Fn() + Send + Sync>) {
        self.jobs
            .get_or_insert_with(crate::content::ReadLane::mesh_batch)
            .wake = Some(wake);
    }
    pub fn prepare(
        &mut self,
        device: &wgpu::Device,
        meshes: &[super::MeshDraw<'_>],
        pending: &[(std::sync::Arc<crate::material::graph::Program>, bool)],
    ) -> Result<(), String> {
        let mut required = std::collections::BTreeMap::new();
        for (mesh, part, model, instance) in meshes {
            if let Some(program) = model.and_then(|m| m.parts[*part].graph.as_ref()) {
                if mesh
                    .material
                    .as_ref()
                    .is_some_and(|p| p.mode != "pbr" || p.alpha != "opaque")
                    || instance.gpu.outline[0] > 0.0
                {
                    return Err("MATERIAL_GRAPH_COMBINATION: runtime override requires opaque PBR without outline".into());
                }
                let (_, variants) = required
                    .entry(program.hash.as_str())
                    .or_insert_with(|| (program, std::collections::BTreeSet::new()));
                let model_part = &model.unwrap().parts[*part];
                let double_sided = mesh
                    .material
                    .as_ref()
                    .map_or(model_part.double_sided, |m| m.double_sided);
                for mirrored in [false, true] {
                    for capture in [false, true] {
                        variants.insert(Variant::surface(double_sided, mirrored, false, capture));
                    }
                }
            }
        }
        for (program, sided) in pending {
            let (_, variants) = required
                .entry(program.hash.as_str())
                .or_insert_with(|| (program, std::collections::BTreeSet::new()));
            for mirrored in [false, true] {
                for capture in [false, true] {
                    variants.insert(Variant::surface(*sided, mirrored, false, capture));
                }
            }
        }
        if required.len() > 16 {
            return Err("MATERIAL_GRAPH_PIPELINE_BUDGET: maximum 16 live programs".into());
        }
        self.graphs
            .retain(|key, _| required.contains_key(key.as_str()));
        let key_for = |hash: &str, variants: &std::collections::BTreeSet<Variant>| {
            format!("material:{}:{hash}:{variants:?}", self.epoch)
        };
        let keys: Vec<_> = required
            .iter()
            .map(|(hash, (_, variants))| key_for(hash, variants))
            .collect();
        if let Some(jobs) = &mut self.jobs {
            jobs.retain(&keys.iter().map(String::as_str).collect());
        }
        let mut waiting = false;
        for (hash, (program, required)) in required {
            if self
                .graphs
                .get(hash)
                .is_some_and(|p| required.iter().all(|key| p.contains(*key)))
            {
                continue;
            }
            let key = key_for(hash, &required);
            let device = device.clone();
            let format = self.format;
            let scene = self.scene_layout.clone();
            let texture = self.texture_layout.clone();
            let material = self.material_layout.clone();
            let mut candidate = self.graphs.get(hash).cloned();
            let program = program.clone();
            let max_steps = required.len() + 1;
            let mut missing = required
                .into_iter()
                .filter(|key| candidate.as_ref().is_none_or(|p| !p.contains(*key)))
                .collect::<Vec<_>>()
                .into_iter();
            let mut compile = move || {
                // One backend operation per scheduler step. Error scopes never
                // survive a yield or cross the thread executing this operation.
                let oom = device.push_error_scope(wgpu::ErrorFilter::OutOfMemory);
                let internal = device.push_error_scope(wgpu::ErrorFilter::Internal);
                let validation = device.push_error_scope(wgpu::ErrorFilter::Validation);
                if candidate.is_none() {
                    let _cost =
                        crate::render_timeline::resource_scope("material-graph.module-prepare");
                    candidate = Some(Variants::new(
                        &device,
                        format,
                        &scene,
                        &texture,
                        &material,
                        Some(&program),
                    ));
                } else if let Some(variant) = missing.next() {
                    let _cost =
                        crate::render_timeline::resource_scope("material-graph.variant-prepare");
                    candidate.as_mut().unwrap().ensure(&device, format, variant);
                }
                for error in [
                    pollster::block_on(validation.pop()),
                    pollster::block_on(internal.pop()),
                    pollster::block_on(oom.pop()),
                ] {
                    if let Some(error) = error {
                        return Err(format!(
                            "MATERIAL_GRAPH_GPU_ERROR: {}: {error}",
                            program.hash
                        ));
                    }
                }
                if missing.len() == 0 {
                    Ok(candidate.take())
                } else {
                    Ok(None)
                }
            };
            let result = if let Some(jobs) = &mut self.jobs {
                jobs.poll_steps(&key, max_steps, compile)?
            } else {
                loop {
                    if let Some(value) = compile()? {
                        break Some(value);
                    }
                }
            };
            if let Some(candidate) = result {
                if self.graphs.insert(hash.to_owned(), candidate).is_none() {
                    self.compilations += 1;
                }
            } else {
                waiting = true;
            }
        }
        if waiting {
            if let Some(jobs) = &mut self.jobs {
                jobs.wake_if_idle();
            }
        }
        Ok(())
    }
    pub fn filter_ready(
        &self,
        selected: &mut super::selection::Selected<'_>,
        deferred: &mut Vec<Option<String>>,
    ) {
        // Remove the whole imported object, never one of its material parts.
        let mut pending = std::collections::BTreeSet::new();
        for (mesh, part, model, _) in &selected.meshes {
            if let Some(model) = model
                && let Some(program) = &model.parts[*part].graph
            {
                let sided = mesh
                    .material
                    .as_ref()
                    .map_or(model.parts[*part].double_sided, |m| m.double_sided);
                if !self.graphs.get(&program.hash).is_some_and(|p| {
                    [false, true].into_iter().all(|mirrored| {
                        [false, true].into_iter().all(|capture| {
                            p.contains(Variant::surface(sided, mirrored, false, capture))
                        })
                    })
                }) {
                    pending.insert(*mesh as *const crate::visual::draw::MeshDraw);
                }
            }
        }
        if pending.is_empty() {
            return;
        }
        let mut seen = std::collections::BTreeSet::new();
        selected.meshes.retain(|(mesh, _, _, _)| {
            let key = *mesh as *const crate::visual::draw::MeshDraw;
            if pending.contains(&key) {
                if seen.insert(key) {
                    deferred.push(mesh.semantic_id.clone());
                }
                false
            } else {
                true
            }
        });
        selected.ordered.retain(|(item, _, _, _, _, _)| match item {
            crate::visual::draw::RenderItem::Mesh3D(mesh) => {
                !pending.contains(&(mesh.as_ref() as *const _))
            }
            _ => true,
        });
        crate::render_timeline::mark("resources.wait-material-pipeline");
    }
    pub fn cancel(&mut self) {
        self.epoch = self.epoch.wrapping_add(1);
        if let Some(jobs) = &mut self.jobs {
            jobs.cancel();
        }
    }
    pub fn observation(&self) -> serde_json::Value {
        serde_json::json!({"epoch":self.epoch,"installed":self.graphs.len(),"compilations":self.compilations,"jobs":self.jobs.as_ref().map(|j|&j.work)})
    }
    pub fn retire(&mut self) {
        self.cancel();
        self.graphs.clear();
    }
    #[cfg(test)]
    pub fn work(&self) -> (usize, u64) {
        (self.graphs.len(), self.compilations)
    }
    pub fn encode(
        &self,
        draw: &DrawResources,
        pass: &mut wgpu::RenderPass<'_>,
        mesh: &crate::visual::draw::MeshDraw,
        part_index: usize,
        imported: Option<&crate::gpu_wgpu::drawing::MeshBinding>,
        instance: &crate::native_mesh_instances::Row,
        camera_mirrored: bool,
        scene_group: &wgpu::BindGroup,
        samples: u32,
        particle_depth: Option<&wgpu::BindGroup>,
        bindings: &mut super::pass_bindings::Bindings,
        auxiliary_view: Option<Mat4>,
    ) -> Result<bool, String> {
        let _encode = crate::render_timeline::sum_scope("command.mesh-encode");
        let part = imported.map(|m| &m.parts[part_index]);
        if let Some(surface) = mesh.sprite_surface {
            let uv = instance
                .sprite_buffer
                .as_ref()
                .ok_or("SPRITE_SURFACE_INSTANCE_MISSING")?;
            let texture = mesh
                .texture_cache_key
                .as_ref()
                .and_then(|key| draw.resources.gpu.texture_cache.get(key))
                .or_else(|| {
                    part.and_then(|p| p.texture)
                        .and_then(|i| imported.map(|m| &m.textures[i].texture))
                })
                .ok_or("SPRITE_SURFACE_TEXTURE_MISSING")?;
            if surface.uv[2] * (texture.dimensions[0] as f32) < 1.
                || surface.uv[3] * (texture.dimensions[1] as f32) < 1.
            {
                return Err("SPRITE_SURFACE_ATLAS_RESOLUTION".into());
            }
            if samples != crate::SAMPLE_COUNT {
                return Err("SPRITE_SURFACE_SAMPLE_COUNT".into());
            }
            let pipeline = self.sprites.get(surface.additive);
            let depth = particle_depth.ok_or("PARTICLE_DEPTH_MISSING")?;
            if let Some(view) = auxiliary_view {
                if !crate::visibility::mesh_visible(
                    mesh,
                    part,
                    view,
                    instance.gpu.outline[0].max(0.),
                )? {
                    return Ok(false);
                }
            }
            bindings.pipeline(pass, pipeline);
            bindings.group(pass, 2, depth);
            bindings.group(pass, 0, scene_group);
            bindings.group(pass, 1, &texture.bind_group);
            pass.set_vertex_buffer(
                0,
                part.map_or_else(|| draw.mesh_vertex_buffer.slice(..), |p| p.geometry.slice()),
            );
            pass.set_vertex_buffer(1, instance.buffer.slice(..));
            pass.set_vertex_buffer(2, uv.0.slice(..));
            pass.draw(
                0..part.map_or(draw.mesh_vertex_count, |p| p.vertex_count),
                0..1,
            );
            return Ok(true);
        }
        let pipelines = match part.and_then(|p| p.graph.as_ref()) {
            Some(program) => self
                .graphs
                .get(&program.hash)
                .ok_or("MATERIAL_GRAPH_PIPELINE_MISSING")?,
            None => &self.default,
        };
        let gpu = &instance.gpu;
        let instance_buffer = &instance.buffer;
        let mirrored =
            (Mat4::from_cols_array_2d(&gpu.model).determinant() < 0.0) != camera_mirrored;
        let double_sided = mesh
            .material
            .as_ref()
            .map_or_else(|| part.is_some_and(|p| p.double_sided), |m| m.double_sided);
        let blend = mesh.material.is_none() && part.is_some_and(|p| p.alpha_blend);
        let pipeline = pipelines.get(Variant::surface(
            double_sided,
            mirrored,
            blend,
            samples == 1,
        ))?;
        let texture = mesh
            .texture_cache_key
            .as_ref()
            .and_then(|key| draw.resources.gpu.texture_cache.get(key))
            .or_else(|| {
                part.and_then(|part| part.texture)
                    .and_then(|index| imported.map(|model| &model.textures[index].texture))
            })
            .unwrap_or(draw.white_texture);
        let emission_texture = part
            .and_then(|part| part.emissive_texture)
            .and_then(|index| imported.map(|model| &model.textures[index].texture))
            .unwrap_or(draw.white_texture);
        let data = draw
            .material_images
            .get(mesh, part_index)?
            .or_else(|| part.map(|p| &p.data_bind_group))
            .unwrap_or(draw.white_data_bind_group);
        let outline_pipeline =
            if samples > 1 && gpu.outline[0] > 0.0 && !part.is_some_and(|p| p.alpha_blend) {
                Some(pipelines.get(Variant::outline(mirrored))?)
            } else {
                None
            };
        // Resolve every pre-existing resource/variant prerequisite before deciding
        // whether this view can omit the draw. Main selection has already clipped.
        if let Some(view) = auxiliary_view {
            if !crate::visibility::mesh_visible(mesh, part, view, gpu.outline[0].max(0.))? {
                return Ok(false);
            }
        }
        bindings.pipeline(pass, pipeline);
        bindings.group(pass, 0, scene_group);
        bindings.group(pass, 1, &texture.bind_group);
        bindings.group(pass, 2, &emission_texture.bind_group);
        bindings.group(pass, 3, data);
        pass.set_vertex_buffer(
            0,
            part.map_or_else(
                || draw.mesh_vertex_buffer.slice(..),
                |value| value.geometry.slice(),
            ),
        );
        pass.set_vertex_buffer(1, instance_buffer.slice(..));
        pass.draw(
            0..part.map_or(draw.mesh_vertex_count, |value| value.vertex_count),
            0..1,
        );
        if let Some(outline) = outline_pipeline {
            bindings.pipeline(pass, outline);
            pass.draw(
                0..part.map_or(draw.mesh_vertex_count, |value| value.vertex_count),
                0..1,
            );
        }
        Ok(true)
    }
}
