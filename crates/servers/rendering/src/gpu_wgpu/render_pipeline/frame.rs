//! Effect-independent command execution. No effect identity or allocation policy.
#[cfg(test)]
#[path = "dependency_gpu_tests.rs"]
mod gpu_tests;
use super::{
    DrawResources, EncodeWork, MainTarget, MeshDraw, OrderedDraw, bindings, mesh::MeshPipelines,
    plan::Access,
};
pub(super) struct Commands<'a> {
    pub device: &'a wgpu::Device,
    pub queue: &'a wgpu::Queue,
    pub encoder: &'a mut wgpu::CommandEncoder,
    pub sample: Option<&'a crate::renderer_gpu_diagnostics::Sample>,
    pub profile: Option<&'a crate::window_gpu_profile::WindowGpuProfile>,
    pub trace: Option<&'a mut crate::frame_upload_events::Capture>,
    pub visibility: &'a mut crate::visibility::Work,
    pub controllers: &'a mut crate::native_controller_presentation::PassWork,
}
pub(super) trait Producer {
    fn encode(&self, c: &mut Commands<'_>) -> Result<(), String>;
}
pub(super) struct Draft<'a> {
    pub nodes: Vec<Node<'a>>,
    pub targets: Targets<'a>,
    pub sources: Vec<&'a dyn bindings::Source>,
    pub transparent_instances: Vec<SceneInstances<'a>>,
}
impl<'a> Draft<'a> {
    pub fn new() -> Self {
        Self {
            nodes: Vec::with_capacity(7),
            targets: Targets::default(),
            sources: Vec::with_capacity(3),
            transparent_instances: Vec::new(),
        }
    }
    pub fn source(&mut self, source: &'a dyn bindings::Source) -> Result<(), String> {
        if self.sources.len() >= 8 {
            return Err("RENDER_MODULE_SOURCE_CAPACITY".into());
        }
        if self
            .sources
            .iter()
            .any(|s| s.identity().0 == source.identity().0)
        {
            return Err("SCENE_BINDING_SOURCE_DUPLICATE".into());
        }
        self.sources.push(source);
        Ok(())
    }
}
#[derive(Clone, Copy)]
pub(super) enum Scene<'a> {
    Request(&'static str, Option<bindings::Usage>),
    Ready(&'a wgpu::BindGroup),
}
pub(super) enum Node<'a> {
    Producer {
        access: Access,
        commands: Box<dyn Producer + 'a>,
    },
    Color(Color<'a>),
}
impl<'a> Node<'a> {
    pub fn diagnostic_descriptor(&self) -> serde_json::Value {
        let access = self.access();
        let (kind, label) = match self {
            Self::Producer { .. } => ("producer", None),
            Self::Color(c) => ("color", Some(c.label)),
        };
        serde_json::json!({"kind":kind,"label":label,"reads":access.reads,"writes":access.writes})
    }
    pub fn access(&self) -> &Access {
        match self {
            Self::Producer { access, .. } => access,
            Self::Color(c) => &c.access,
        }
    }
    pub fn validate(
        &mut self,
        targets: &Targets<'_>,
        bindings: &'a bindings::Bindings,
        sources: &[&dyn bindings::Source],
    ) -> Result<(), String> {
        if let Self::Color(c) = self {
            if let Scene::Request(view, usage) = c.scene {
                let group = bindings.get(view)?;
                if let Some(usage) = usage {
                    c.access.reads.extend(bindings::reads(sources, usage));
                }
                c.scene = Scene::Ready(group);
            }
            if matches!(c.depth, Attachment::External) {
                return Err("RENDER_PIPELINE_OUTPUT_DEPTH_INVALID".into());
            }
            for attachment in [&c.color, &c.depth].into_iter().chain(c.resolve.iter()) {
                if let Attachment::Named(id) = attachment {
                    targets.get(id)?;
                }
            }
            // Availability follows actual output attachment use; module authors
            // cannot forget a separate phase annotation.
            if matches!(c.color, Attachment::External)
                || matches!(c.resolve, Some(Attachment::External))
            {
                if !c.access.reads.contains(&OUTPUT) {
                    c.access.reads.push(OUTPUT);
                }
            }
        }
        Ok(())
    }
}
pub(super) enum Attachment<'a> {
    External,
    Named(&'static str),
    View(&'a wgpu::TextureView),
}
pub(super) enum Draws<'a> {
    None,
    Procedural {
        pipeline: &'a wgpu::RenderPipeline,
        binding: &'a wgpu::BindGroup,
        vertices: u32,
        instances: u32,
    },
    Ordered(i32),
    Transparent(Vec<SceneInstances<'a>>),
    Meshes(std::rc::Rc<[MeshDraw<'a>]>),
}
pub(super) struct SceneInstances<'a> {
    pub pipeline: &'a wgpu::RenderPipeline,
    pub instances: u32,
}
pub(super) struct Color<'a> {
    pub label: &'static str,
    pub access: Access,
    pub color: Attachment<'a>,
    pub depth: Attachment<'a>,
    pub resolve: Option<Attachment<'a>>,
    pub load: bool,
    pub read_only_depth: bool,
    pub clear: Option<wgpu::Color>,
    pub samples: u32,
    pub scene: Scene<'a>,
    pub depth_binding: Option<&'a wgpu::BindGroup>,
    pub matrix: [[f32; 4]; 4],
    pub draws: Draws<'a>,
    pub fullscreen: Option<(&'a wgpu::RenderPipeline, &'a wgpu::BindGroup)>,
    pub sample_boundary: Option<bool>,
}
impl Color<'_> {
    pub fn encode(
        &self,
        encoder: &mut wgpu::CommandEncoder,
        target: Option<&MainTarget<'_>>,
        targets: &Targets<'_>,
        clear: wgpu::Color,
        draw: &DrawResources<'_>,
        mesh: &MeshPipelines,
        ordered: &[OrderedDraw<'_>],
        profile: Option<&crate::window_gpu_profile::WindowGpuProfile>,
        sample: Option<&crate::renderer_gpu_diagnostics::Sample>,
        first: bool,
        last: bool,
        work: &mut EncodeWork,
    ) -> Result<(), String> {
        let _scope = crate::render_timeline::scope(self.label);
        let Scene::Ready(scene) = self.scene else {
            return Err("RENDER_MODULE_SCENE_UNRESOLVED".into());
        };
        let writes = profile
            .and_then(|p| p.writes())
            .map(|mut w| {
                if !first {
                    w.beginning_of_pass_write_index = None;
                }
                if !last {
                    w.end_of_pass_write_index = None;
                }
                w
            })
            .filter(|w| {
                w.beginning_of_pass_write_index.is_some() || w.end_of_pass_write_index.is_some()
            })
            .or_else(|| {
                self.sample_boundary.and_then(|begin| {
                    sample.and_then(|s| s.writes()).map(|mut w| {
                        if begin {
                            w.end_of_pass_write_index = None
                        } else {
                            w.beginning_of_pass_write_index = None
                        };
                        w
                    })
                })
            });
        let color = self.color.resolve(targets, target, false)?;
        let depth = self.depth.resolve(targets, target, false)?;
        let resolve = self
            .resolve
            .as_ref()
            .map(|r| r.resolve(targets, target, true))
            .transpose()?;
        let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some(self.label),
            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                view: color,
                depth_slice: None,
                resolve_target: resolve,
                ops: wgpu::Operations {
                    load: if self.load {
                        wgpu::LoadOp::Load
                    } else {
                        wgpu::LoadOp::Clear(self.clear.unwrap_or(clear))
                    },
                    store: wgpu::StoreOp::Store,
                },
            })],
            depth_stencil_attachment: Some(wgpu::RenderPassDepthStencilAttachment {
                view: depth,
                depth_ops: if self.read_only_depth {
                    None
                } else {
                    Some(wgpu::Operations {
                        load: wgpu::LoadOp::Clear(1.),
                        store: wgpu::StoreOp::Store,
                    })
                },
                stencil_ops: None,
            }),
            timestamp_writes: writes,
            occlusion_query_set: None,
            multiview_mask: None,
        });
        if let Some((pipeline, binding)) = self.fullscreen {
            pass.set_pipeline(pipeline);
            pass.set_bind_group(0, binding, &[]);
            pass.draw(0..3, 0..1);
        }
        let layer = match &self.draws {
            Draws::Procedural {
                pipeline,
                binding,
                vertices,
                instances,
            } => {
                pass.set_pipeline(pipeline);
                pass.set_bind_group(0, *binding, &[]);
                pass.draw(0..*vertices, 0..*instances);
                work.auxiliary_passes += 1;
                None
            }
            Draws::None => {
                work.auxiliary_passes += 1;
                None
            }
            Draws::Ordered(layer) => Some(*layer),
            Draws::Transparent(batches) => {
                for batch in batches {
                    pass.set_pipeline(batch.pipeline);
                    pass.set_bind_group(0, scene, &[]);
                    pass.draw(0..6, 0..batch.instances);
                    work.main_submissions += 1;
                }
                Some(1)
            }
            Draws::Meshes(rows) => {
                let mut bindings = super::pass_bindings::Bindings::default();
                let view = glam::Mat4::from_cols_array_2d(&self.matrix);
                let mirrored = view.determinant() > 0.;
                for &(m, index, imported, instance) in rows.iter() {
                    work.auxiliary_candidates += 1;
                    let submitted = mesh.encode(
                        draw,
                        &mut pass,
                        m,
                        index,
                        imported,
                        instance,
                        mirrored,
                        scene,
                        self.samples,
                        None,
                        &mut bindings,
                        Some(view),
                    )?;
                    work.auxiliary_submissions += u64::from(submitted);
                    work.auxiliary_culled += u64::from(!submitted);
                }
                work.auxiliary_passes += 1;
                None
            }
        };
        if let Some(layer) = layer {
            super::main_draw::encode(
                &mut pass,
                draw,
                mesh,
                ordered,
                self.matrix,
                scene,
                self.samples,
                work,
                layer,
                self.depth_binding,
            )?;
        }
        Ok(())
    }
}

/// Borrowed physical images exported once by their owner. Logical read/write
/// versions remain in Access; names here identify storage, not scheduling order.
pub(super) const OUTPUT: &str = "platform.output";
#[derive(Default)]
pub(super) struct Targets<'a>(Vec<(&'static str, &'a wgpu::TextureView)>);
impl<'a> Targets<'a> {
    pub fn export(&mut self, id: &'static str, view: &'a wgpu::TextureView) -> Result<(), String> {
        if self.0.iter().any(|(k, _)| *k == id) {
            return Err(format!("RENDER_PIPELINE_TARGET_DUPLICATE:{id}"));
        }
        if self.0.len() >= 32 {
            return Err("RENDER_PIPELINE_TARGET_CAPACITY".into());
        }
        self.0.push((id, view));
        Ok(())
    }
    pub fn get(&self, id: &str) -> Result<&'a wgpu::TextureView, String> {
        self.0
            .iter()
            .find(|(k, _)| *k == id)
            .map(|(_, v)| *v)
            .ok_or_else(|| format!("RENDER_PIPELINE_TARGET_MISSING:{id}"))
    }
}

impl Attachment<'_> {
    fn resolve<'a>(
        &'a self,
        targets: &'a Targets<'_>,
        target: Option<&'a MainTarget<'_>>,
        resolve: bool,
    ) -> Result<&'a wgpu::TextureView, String> {
        match self {
            Self::View(v) => Ok(v),
            Self::Named(id) => targets.get(id),
            Self::External => {
                let t = target.ok_or("RENDER_PIPELINE_OUTPUT_UNAVAILABLE")?;
                Ok(if resolve { t.resolve } else { t.color })
            }
        }
    }
}
