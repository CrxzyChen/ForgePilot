//! Shared depth geometry rasterization; effects own targets and projections.
#[cfg(test)]
#[path = "depth_geometry_tests.rs"]
mod tests;
use crate::gpu_wgpu::drawing::{GpuMesh3D, Vertex3D};
use std::mem::size_of;
use wgpu::util::DeviceExt;
#[derive(Clone)]
pub struct Caster<'a> {
    pub skin: Option<&'a super::mobile_skin::Binding>,
    pub prepared_instance: Option<&'a wgpu::Buffer>,
    pub vertices: wgpu::BufferSlice<'a>,
    pub indices: Option<wgpu::BufferSlice<'a>>,
    pub first: u32,
    pub count: u32,
    pub material: &'a wgpu::BindGroup,
    pub instance: GpuMesh3D,
    pub double_sided: bool,
}

#[derive(Debug)]
pub struct Projection {
    pub matrix: wgpu::Buffer,
    group: wgpu::BindGroup,
}
#[cfg(test)]
impl Projection {
    pub(super) fn group_identity(&self) -> wgpu::BindGroup {
        self.group.clone()
    }
}
#[derive(Debug)]
pub struct DepthRaster {
    pub instance_work: std::cell::Cell<crate::native_mesh_instance_work::Work>,
    layout: wgpu::BindGroupLayout,
    rigid: [wgpu::RenderPipeline; 3],
    skinned: Option<[wgpu::RenderPipeline; 3]>,
    opaque: Option<[wgpu::RenderPipeline; 3]>,
}
impl DepthRaster {
    #[cfg(test)]
    pub(super) fn pipeline_identities(&self) -> [wgpu::RenderPipeline; 3] {
        self.rigid.clone()
    }
    pub fn new(device: &wgpu::Device, material_layout: &wgpu::BindGroupLayout) -> Self {
        let layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("shadow-light"),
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
        let rigid = Self::pipelines(device, &layout, material_layout, None, false);
        let opaque = (device.adapter_info().backend == wgpu::Backend::Vulkan)
            .then(|| Self::pipelines(device, &layout, material_layout, None, true));
        Self {
            instance_work: std::cell::Cell::default(),
            layout,
            rigid,
            opaque,
            skinned: None,
        }
    }
    pub fn enable_mobile_skin(
        &mut self,
        device: &wgpu::Device,
        material: &wgpu::BindGroupLayout,
        skin: &wgpu::BindGroupLayout,
    ) {
        self.skinned = Some(Self::pipelines(device, &self.layout, material, Some(skin), false));
    }
    pub fn supports_mobile_skin(&self) -> bool {
        self.skinned.is_some()
    }
    fn pipelines(
        device: &wgpu::Device,
        layout: &wgpu::BindGroupLayout,
        material_layout: &wgpu::BindGroupLayout,
        skin: Option<&wgpu::BindGroupLayout>,
        opaque: bool,
    ) -> [wgpu::RenderPipeline; 3] {
        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("shadow-depth"),
            source: wgpu::ShaderSource::Wgsl(if skin.is_some() {
                concat!(
                    include_str!("../../shadow-depth.wgsl"),
                    include_str!("mobile-skin-pose.wgsl"),
                    include_str!("shadow-skin-vertex.wgsl")
                )
                .into()
            } else {
                include_str!("../../shadow-depth.wgsl").into()
            }),
        });
        let mut groups = vec![Some(layout), Some(material_layout)];
        if let Some(group) = skin {
            groups.push(Some(group));
        }
        let pipeline_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("shadow-depth"),
            bind_group_layouts: &groups,
            immediate_size: 0,
        });
        let instance_attributes = wgpu::vertex_attr_array![2=>Float32x4,3=>Float32x4,4=>Float32x4,5=>Float32x4,6=>Float32x4,8=>Float32];
        let mut buffers = vec![
            Some(wgpu::VertexBufferLayout {
                array_stride: size_of::<Vertex3D>() as u64,
                step_mode: wgpu::VertexStepMode::Vertex,
                attributes: &[
                    wgpu::VertexAttribute {
                        format: wgpu::VertexFormat::Float32x3,
                        offset: 0,
                        shader_location: 0,
                    },
                    wgpu::VertexAttribute {
                        format: wgpu::VertexFormat::Float32x2,
                        offset: 24,
                        shader_location: 7,
                    },
                ],
            }),
            Some(wgpu::VertexBufferLayout {
                array_stride: size_of::<GpuMesh3D>() as u64,
                step_mode: wgpu::VertexStepMode::Instance,
                attributes: &instance_attributes,
            }),
        ];
        if skin.is_some() {
            buffers.push(Some(super::mobile_skin::vertex_layout()));
        }
        let make = |cull_mode, front_face| {
            device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                label: Some("shadow-depth"),
                layout: Some(&pipeline_layout),
                vertex: wgpu::VertexState {
                    module: &shader,
                    entry_point: Some(if opaque {
                        "opaque_depth"
                    } else if skin.is_some() {
                        "skin_depth"
                    } else {
                        "vs_main"
                    }),
                    buffers: &buffers,
                    compilation_options: Default::default(),
                },
                fragment: (!opaque).then_some(wgpu::FragmentState {
                    module: &shader,
                    entry_point: Some("fs_main"),
                    targets: &[],
                    compilation_options: Default::default(),
                }),
                primitive: wgpu::PrimitiveState {
                    cull_mode,
                    front_face,
                    ..Default::default()
                },
                depth_stencil: Some(wgpu::DepthStencilState {
                    format: wgpu::TextureFormat::Depth32Float,
                    depth_write_enabled: Some(true),
                    depth_compare: Some(wgpu::CompareFunction::Less),
                    stencil: Default::default(),
                    bias: wgpu::DepthBiasState {
                        constant: 0,
                        slope_scale: 0.5,
                        clamp: 0.0,
                    },
                }),
                multisample: Default::default(),
                multiview_mask: None,
                cache: None,
            })
        };
        [
            make(Some(wgpu::Face::Back), wgpu::FrontFace::Ccw),
            make(Some(wgpu::Face::Back), wgpu::FrontFace::Cw),
            make(None, wgpu::FrontFace::Ccw),
        ]
    }
    pub fn projection(&self, device: &wgpu::Device) -> Projection {
        let matrix = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("depth-projection"),
            size: 80,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let group = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("depth-projection"),
            layout: &self.layout,
            entries: &[wgpu::BindGroupEntry {
                binding: 0,
                resource: matrix.as_entire_binding(),
            }],
        });
        Projection { matrix, group }
    }
    pub fn encode(
        &self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        encoder: &mut wgpu::CommandEncoder,
        projection: &Projection,
        view: &wgpu::TextureView,
        matrix: [f32; 16],
        casters: &[Caster<'_>],
        timestamp_writes: Option<wgpu::RenderPassTimestampWrites<'_>>,
        mut trace: Option<&mut crate::frame_upload_events::Capture>,
    ) -> Result<(), String> {
        if matrix.iter().any(|v| !v.is_finite()) {
            return Err("invalid shadow projection".into());
        }
        queue.write_buffer(&projection.matrix, 0, bytemuck::cast_slice(&matrix));
        if let Some(trace) = trace.as_deref_mut() {
            trace.buffer("shadow-matrix", std::mem::size_of_val(&matrix), false);
        }
        let bundle = self.record(device, projection, casters, trace)?;
        Self::execute(encoder, view, &bundle, timestamp_writes);
        Ok(())
    }
    /// Record only this frame's bindings and draws. The caller may replay them
    /// for several projections; no bundle or resource reference survives here.
    pub fn record(
        &self,
        device: &wgpu::Device,
        projection: &Projection,
        casters: &[Caster<'_>],
        mut trace: Option<&mut crate::frame_upload_events::Capture>,
    ) -> Result<wgpu::RenderBundle, String> {
        let instances: Vec<_> = casters
            .iter()
            .map(|caster| {
                if caster.prepared_instance.is_some() {
                    None
                } else {
                    {
                        let buffer = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                            label: Some("shadow-instance"),
                            contents: bytemuck::bytes_of(&caster.instance),
                            usage: wgpu::BufferUsages::VERTEX,
                        });
                        if let Some(trace) = trace.as_deref_mut() {
                            trace.buffer(
                                "shadow-fallback-instance",
                                std::mem::size_of_val(&caster.instance),
                                true,
                            );
                        }
                        Some(buffer)
                    }
                }
            })
            .collect();
        let mut work = self.instance_work.get();
        for _ in instances.iter().flatten() {
            work.allocated(std::mem::size_of::<GpuMesh3D>());
        }
        self.instance_work.set(work);
        let mut pass = device.create_render_bundle_encoder(&wgpu::RenderBundleEncoderDescriptor {
            label: Some("depth-geometry-frame"),
            color_formats: &[],
            depth_stencil: Some(wgpu::RenderBundleDepthStencil {
                format: wgpu::TextureFormat::Depth32Float,
                depth_read_only: false,
                stencil_read_only: true,
            }),
            sample_count: 1,
            multiview: None,
        });
        pass.set_bind_group(0, &projection.group, &[]);
        for (caster, fallback) in casters.iter().zip(&instances) {
            let instance = caster
                .prepared_instance
                .or(fallback.as_ref())
                .ok_or("shadow instance missing")?;
            let mirrored =
                glam::Mat4::from_cols_array_2d(&caster.instance.model).determinant() < 0.;
            let pipelines = if caster.skin.is_some() {
                self.skinned
                    .as_ref()
                    .ok_or("SHADOW_SKIN_PIPELINE_MISSING")?
            } else if caster.instance.alpha_cutoff < 0. {
                self.opaque.as_ref().unwrap_or(&self.rigid)
            } else {
                &self.rigid
            };
            pass.set_pipeline(
                &pipelines[if caster.double_sided {
                    2
                } else {
                    usize::from(mirrored)
                }],
            );
            if let Some(skin) = caster.skin {
                pass.set_bind_group(2, &skin.group, &[]);
                pass.set_vertex_buffer(2, skin.weights.slice(..));
            }
            pass.set_bind_group(1, caster.material, &[]);
            pass.set_vertex_buffer(0, caster.vertices);
            pass.set_vertex_buffer(1, instance.slice(..));
            if let Some(indices) = caster.indices {
                pass.set_index_buffer(indices, wgpu::IndexFormat::Uint32);
                pass.draw_indexed(caster.first..caster.first+caster.count, 0, 0..1);
            } else {
                pass.draw(caster.first..caster.first+caster.count, 0..1);
            }
        }
        Ok(pass.finish(&wgpu::RenderBundleDescriptor {
            label: Some("depth-geometry-frame"),
        }))
    }
    pub fn execute(
        encoder: &mut wgpu::CommandEncoder,
        view: &wgpu::TextureView,
        bundle: &wgpu::RenderBundle,
        timestamp_writes: Option<wgpu::RenderPassTimestampWrites<'_>>,
    ) {
        let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("shadow-depth"),
            color_attachments: &[],
            depth_stencil_attachment: Some(wgpu::RenderPassDepthStencilAttachment {
                view,
                depth_ops: Some(wgpu::Operations {
                    load: wgpu::LoadOp::Clear(1.0),
                    store: wgpu::StoreOp::Store,
                }),
                stencil_ops: None,
            }),
            timestamp_writes,
            occlusion_query_set: None,
            multiview_mask: None,
        });
        pass.execute_bundles([bundle]);
    }
}
