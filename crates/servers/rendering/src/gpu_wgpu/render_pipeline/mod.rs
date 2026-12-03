//! Device-local scene preparation, selection, pass composition and encoding.
//! Preparation owns derived state; passes borrow it. Neither receives a Renderer
//! or simulation world. Platform acquisition/submission stays outside this module.
pub(crate) mod lod_handoff;
mod bindings;
mod day_sky;
mod foliage_trail;
mod depth_geometry;
mod environment;
pub(crate) mod environment_visibility;
mod frame;
mod geometry;
pub mod imaging;
mod light_probes;
mod main_draw;
pub(crate) mod execution;
mod mesh;
mod mobile_climate;
pub(super) mod mobile_environment;
mod surface_clock;
pub(crate) mod mobile_forward;
pub(crate) mod mobile_skin;
mod owners;
mod particle_depth;
mod pass_bindings;
use crate::pipeline as plan;
pub mod preparation;
#[cfg(test)]
mod scene_interaction_tests;
pub mod selection;
mod shadow;
pub mod shadow_depth;
mod spatial;
mod specular;
mod sprite3d;
mod water;
mod water_interaction;
mod weather;

use crate::gpu_wgpu::drawing::{MeshBinding, Scene3DUniform, TextureBinding};
use crate::{native_mesh_instances, visual::draw::RenderItem};
use mesh::MeshPipelines;

pub type MeshDraw<'a> = (
    &'a crate::visual::draw::MeshDraw,
    usize,
    Option<&'a MeshBinding>,
    &'a native_mesh_instances::Row,
);
pub type OrderedDraw<'a> = (
    &'a RenderItem,
    usize,
    i32,
    f32,
    usize,
    Option<(&'a native_mesh_instances::Row, Option<&'a MeshBinding>)>,
);

pub struct DrawResources<'a> {
    pub environment: Option<&'a crate::native_environment::Binding>,
    pub light_probes: Option<&'a crate::content::light_probes::PreparedProbes>,
    pub resources: &'a crate::render_resources::RenderResources,
    pub material_images: &'a crate::native_material_images::Bindings,
    pub white_texture: &'a TextureBinding,
    pub white_data_bind_group: &'a wgpu::BindGroup,
    pub mesh_vertex_buffer: &'a wgpu::Buffer,
    pub mesh_vertex_count: u32,
    pub primitive_instances: &'a crate::native_primitive_instances::Instances,
    pub sprite_instances: &'a crate::native_sprite_instances::Instances,
    pub pipeline: &'a wgpu::RenderPipeline,
    pub sprite_pipeline: &'a wgpu::RenderPipeline,
    pub glyph_pipeline: &'a wgpu::RenderPipeline,
    pub vertex_buffer: &'a wgpu::Buffer,
    pub bind_group: &'a wgpu::BindGroup,
    pub ui_bind_group: &'a wgpu::BindGroup,
}
pub struct MainTarget<'a> {
    pub color: &'a wgpu::TextureView,
    pub resolve: &'a wgpu::TextureView,
}
#[derive(Default)]
pub struct EncodeWork {
    pub main_submissions: u64,
    pub controller_submissions: u64,
    pub auxiliary_passes: u32,
    pub auxiliary_candidates: u64,
    pub auxiliary_culled: u64,
    pub auxiliary_submissions: u64,
}
pub const SCENE_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rgba16Float;
// Sole built-in composition root; registration order is not a resource dependency.
owners::register! { setup;
    pub shadow: shadow::Shadows = shadow::Shadows::new(setup.device, setup.texture_layout, true)?,
    water: water::Captures = water::Captures::new(setup.device, SCENE_FORMAT),
    environment: environment::Environment = environment::Environment::new(setup.device),
    spatial: spatial::Spatial = spatial::Spatial::new(setup.device),
    environment_visibility: environment_visibility::Visibility = environment_visibility::Visibility::new(setup.device),
    light_probes: light_probes::Probes = light_probes::Probes::new(setup.device),
    imaging: imaging::Imaging = imaging::Imaging::new(setup.device, setup.output_format),
    particle_depth: particle_depth::Depth = particle_depth::Depth::new(setup.device),
    weather: weather::Weather = weather::Weather::default(),
    geometry: geometry::Geometry = geometry::Geometry::default(),
}
/// The complete dependency-checked frame, before acquiring a window image.
/// Its borrowed resources cannot be replaced while commands are being built.
pub struct PreparedFrame<'a> {
    mesh: &'a MeshPipelines,
    passes: Vec<frame::Node<'a>>,
    plan: plan::Plan,
    targets: frame::Targets<'a>,
    execution: plan::Execution,
    work: EncodeWork,
    clear: wgpu::Color,
    color_bounds: Option<(usize, usize)>,
    ordered: &'a [OrderedDraw<'a>],
    draw: &'a DrawResources<'a>,
}
impl ScenePipeline {
    pub fn reflection_payload_bytes(&self) -> u64 {
        self.environment.specular.payload_bytes()
    }
    pub fn reflection_additional_bytes(
        &self,
        environment: Option<&crate::native_environment::Binding>,
        probes: Option<&crate::content::reflection_probes::PreparedProbes>,
    ) -> Result<u64, String> {
        self.environment
            .specular
            .additional_bytes(environment.map(|e| e.key()).as_deref(), probes)
    }
    pub fn prepare_reflections(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        environment: Option<&crate::native_environment::Binding>,
        probes: Option<&crate::content::reflection_probes::PreparedProbes>,
        budget: &mut crate::static_mesh_gpu::upload::Budget,
    ) -> Result<bool, String> {
        self.environment.specular.advance(
            device,
            queue,
            environment.map(|e| e.key()).as_deref(),
            probes,
            budget,
        )
    }
    pub fn light_probe_payload_bytes(&self) -> u64 {
        self.light_probes.active_payload_bytes()
    }
    pub fn light_probe_additional_bytes(
        &self,
        candidate: Option<&crate::content::light_probes::PreparedProbes>,
    ) -> Result<u64, String> {
        self.light_probes.additional_bytes(candidate)
    }
    pub fn cancel_materials(&mut self) {
        self.mesh.cancel();
    }
    pub fn material_observation(&self) -> serde_json::Value {
        self.mesh.observation()
    }
    pub fn prepare_materials(
        &mut self,
        device: &wgpu::Device,
        selected: &mut selection::Selected<'_>,
        deferred: &mut Vec<Option<String>>,
        pending: &[(std::sync::Arc<crate::material::graph::Program>, bool)],
    ) -> Result<(), String> {
        self.mesh.prepare(device, &selected.meshes, pending)?;
        self.mesh.filter_ready(selected, deferred);
        Ok(())
    }
    pub fn set_material_wake(&mut self, wake: std::sync::Arc<dyn Fn() + Send + Sync>) {
        self.mesh.set_wake(wake);
    }

    #[cfg(test)]
    pub fn graph_work(&self) -> (usize, u64) {
        self.mesh.work()
    }
    pub fn prepare<'a>(
        &'a mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        config: &wgpu::SurfaceConfiguration,
        scene: Scene3DUniform,
        depth: &wgpu::Texture,
        depth_view: &'a wgpu::TextureView,
        clear: wgpu::Color,
        meshes: &[MeshDraw<'a>],
        ordered: &'a [OrderedDraw<'a>],
        draw: &'a DrawResources<'a>,
        texture_layout: &wgpu::BindGroupLayout,
    ) -> Result<PreparedFrame<'a>, String> {
        let scene_layout = self.bindings.layout.clone();
        let input = owners::Input {
            scene_layout: &scene_layout,
            quality: self.quality,
            device,
            queue,
            config,
            scene,
            depth,
            meshes,
            draw,
            texture_layout,
        };
        let mut draft = frame::Draft::new();
        draft.targets.export("scene.depth", depth_view)?;
        // All resource owners publish their own frame contributions. No effect-
        // specific result is carried by the coordinator between these stages.
        let (bindings, mesh) = {
            let _phase = crate::render_timeline::resource_scope("prepare.modules");
            self.prepare_modules(&input, &mut draft)?
        };
        {
            let _phase = crate::render_timeline::resource_scope("prepare.bindings");
            bindings.prepare(device, &draft.sources)?;
        }

        let frame::Draft {
            mut nodes,
            targets,
            sources,
            mut transparent_instances,
        } = draft;
        {
            let _phase = crate::render_timeline::resource_scope("prepare.node-validation");
            for node in &mut nodes {
                if let frame::Node::Color(frame::Color { draws: frame::Draws::Transparent(batches), .. }) = node {
                    *batches = std::mem::take(&mut transparent_instances);
                }
                node.validate(&targets, bindings, &sources)?;
            }
        }
        let passes = nodes;
        let plan = {
            let _phase = crate::render_timeline::resource_scope("prepare.plan");
            plan::compile(
                &passes.iter().map(|p| p.access()).collect::<Vec<_>>(),
                &[],
                &[frame::OUTPUT],
            )?
        };
        let mut colors = plan.steps.iter().filter_map(|step| match *step {
            plan::Step::Pass(i) if matches!(passes[i], frame::Node::Color(_)) => Some(i),
            _ => None,
        });
        let color_bounds = colors
            .next()
            .map(|first| (first, colors.last().unwrap_or(first)));
        Ok(PreparedFrame {
            mesh,
            passes,
            plan,
            targets,
            execution: plan::Execution::default(),
            work: EncodeWork::default(),
            clear,
            color_bounds,
            ordered,
            draw,
        })
    }
    pub fn retire(&mut self, queue: &wgpu::Queue, device_alive: bool) {
        // Consumers release borrowed image references before producer retirement.
        self.bindings.retire();
        self.mesh.retire();
        for owner in self.owners_mut() {
            owner.retire(queue, device_alive);
        }
    }
    pub fn hdr_resolved(&self) -> Option<&wgpu::Texture> {
        self.imaging.hdr_resolved()
    }
    pub fn set_presentation_clock(&mut self, now: std::time::Instant, paused: bool, epoch: u64) {
        self.imaging.set_presentation_clock(now, paused, epoch);
    }
    pub fn needs_temporal_frame(&self) -> bool {
        self.imaging.needs_temporal_frame()
    }
    pub fn exposure_observation(
        &self,
    ) -> Option<(
        &wgpu::Buffer,
        &str,
        crate::window_gpu_profile::ExposureInputs,
    )> {
        self.imaging.exposure_observation()
    }
    pub fn submitted(&mut self) {
        for owner in self.owners_mut() {
            owner.submitted();
        }
    }
    pub fn inventory(&self) -> Result<owners::Inventory<'_>, String> {
        let mut result = owners::Inventory::default();
        for owner in self.owners() {
            owner.inventory(&mut result)?;
        }
        Ok(result)
    }
    /// Cold inspection from the render owner; never accumulate frame history.
    pub fn quality_targets(&self) -> Result<serde_json::Value, String> {
        let inventory = self.inventory()?;
        let textures: Vec<_> = inventory.textures.iter()
            .filter(|t| t.auxiliary || t.role == "shadow-depth")
            .map(|t| serde_json::json!({"role":t.role,"width":t.texture.width(),"height":t.texture.height(),
                "samples":t.texture.sample_count(),"format":format!("{:?}",t.texture.format())})).collect();
        let buffers: Vec<_> = inventory.buffers.iter().map(|(role, buffer, budgeted)|
            serde_json::json!({"role":role,"payloadBytes":buffer.size(),"resourceBudget":budgeted})).collect();
        let effect_textures = inventory
            .textures
            .iter()
            .map(|t| crate::renderer_frame_targets::describe(t.role, t.texture, t.resource_budget))
            .collect::<Result<Vec<_>, _>>()?;
        Ok(
            serde_json::json!({"version":"native-render-quality/1","tier":self.quality.name(),"textures":textures,
                "effectTextures":effect_textures,"effectBuffers":buffers,"effectCounters":inventory.counters}),
        )
    }
}
impl PreparedFrame<'_> {
    /// Run the compiled order until an unavailable external output is needed.
    /// The same executor resumes after acquisition; command kind never partitions it.
    /// Neither invocation submits. Dropping an incomplete frame discards commands.
    pub fn encode_available(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        encoder: &mut wgpu::CommandEncoder,
        target: Option<&MainTarget<'_>>,
        profile: Option<&crate::window_gpu_profile::WindowGpuProfile>,
        sample: Option<&crate::renderer_gpu_diagnostics::Sample>,
        mut trace: Option<&mut crate::frame_upload_events::Capture>,
        visibility: &mut crate::visibility::Work,
        controllers: &mut crate::native_controller_presentation::PassWork,
    ) -> Result<(), String> {
        self.plan
            .advance(&mut self.execution, target.is_some(), |index| {
                let before = [
                    self.work.auxiliary_candidates,
                    self.work.auxiliary_culled,
                    self.work.auxiliary_submissions,
                ];
                let token = profile.and_then(|p| {
                    p.begin_node(encoder, index, || {
                        self.passes[index].diagnostic_descriptor()
                    })
                });
                let result = match &self.passes[index] {
                    frame::Node::Producer { commands, .. } => {
                        commands.encode(&mut frame::Commands {
                            device,
                            queue,
                            encoder,
                            sample,
                            profile,
                            trace: trace.as_deref_mut(),
                            visibility,
                            controllers,
                        })
                    }
                    frame::Node::Color(node) => node.encode(
                        encoder,
                        target,
                        &self.targets,
                        self.clear,
                        self.draw,
                        self.mesh,
                        self.ordered,
                        profile,
                        sample,
                        self.color_bounds.is_some_and(|b| b.0 == index),
                        self.color_bounds.is_some_and(|b| b.1 == index),
                        &mut self.work,
                    ),
                };
                if let Some(profile) = profile {
                    if result.is_err() {
                        profile.discard_nodes();
                    } else if let Some(token) = token {
                        profile.end_node(
                            encoder,
                            token,
                            [
                                self.work.auxiliary_candidates - before[0],
                                self.work.auxiliary_culled - before[1],
                                self.work.auxiliary_submissions - before[2],
                            ],
                        );
                    }
                }
                result
            })
    }
    pub fn finish(self) -> Result<EncodeWork, String> {
        if !self.plan.complete(&self.execution) {
            return Err("RENDER_PIPELINE_FRAME_INCOMPLETE".into());
        }
        Ok(self.work)
    }
}

#[cfg(test)]
mod feature_tests;

#[cfg(test)]
mod post_processing_tests;
