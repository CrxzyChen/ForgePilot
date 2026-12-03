//! Derived GPU slots only; semantic animation IDs remain in the source protocol.
//! Position and tangent-frame stage; bounds and render integration are separate.
#![allow(dead_code)]

use wgpu::util::DeviceExt;
#[cfg(test)]
#[path = "animation_gpu_benchmark.rs"]
mod benchmarks;

#[repr(C)]
#[derive(Clone, Copy, bytemuck::Pod, bytemuck::Zeroable)]
pub struct SkinVertex {
    pub position: [f32; 4],
    pub normal: [f32; 4],
    pub tangent: [f32; 4],
    pub outline_normal: [f32; 4],
    pub joints0: [u32; 4],
    pub weights0: [f32; 4],
    pub joints1: [u32; 4],
    pub weights1: [f32; 4],
}

#[repr(C)]
#[derive(Clone, Copy, bytemuck::Pod, bytemuck::Zeroable)]
pub struct SkinnedVertex {
    pub position: [f32; 4],
    pub normal: [f32; 4],
    pub tangent: [f32; 4],
    pub outline_normal: [f32; 4],
}

#[derive(Debug)]
pub struct GpuSkinner {
    input_owner: std::sync::Arc<()>,
    pipeline: wgpu::ComputePipeline,
    packed_pipeline: wgpu::ComputePipeline,
    packed_layout: wgpu::BindGroupLayout,
    packed_only_pipeline: wgpu::ComputePipeline,
    packed_only_layout: wgpu::BindGroupLayout,
    render_vertices: wgpu::ComputePipeline,
    bounds_first: wgpu::ComputePipeline,
    bounds_reduce: wgpu::ComputePipeline,
}
/// Fixed resource count, not a wall-time guarantee for a driver operation.
pub const PIPELINE_PREPARATION_STEPS: usize = 9;

/// An unpublished candidate. Each step creates one shader or compute pipeline;
/// no error scope or borrowed device survives a step on the shared executor.
#[derive(Default)]
pub struct PipelinePreparation {
    step: usize,
    skin_shader: Option<wgpu::ShaderModule>,
    bounds_shader: Option<wgpu::ShaderModule>,
    render_shader: Option<wgpu::ShaderModule>,
    pipeline: Option<wgpu::ComputePipeline>,
    packed_pipeline: Option<wgpu::ComputePipeline>,
    packed_only_pipeline: Option<wgpu::ComputePipeline>,
    render_vertices: Option<wgpu::ComputePipeline>,
    bounds_first: Option<wgpu::ComputePipeline>,
    bounds_reduce: Option<wgpu::ComputePipeline>,
}
impl PipelinePreparation {
    pub fn step(&mut self, device: &wgpu::Device) -> Result<Option<GpuSkinner>, String> {
        let shader = |label, source: &'static str| {
            device.create_shader_module(wgpu::ShaderModuleDescriptor {
                label: Some(label),
                source: wgpu::ShaderSource::Wgsl(source.into()),
            })
        };
        let pipeline = |label, module: &wgpu::ShaderModule, entry| {
            device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
                label: Some(label),
                layout: None,
                module,
                entry_point: Some(entry),
                compilation_options: Default::default(),
                cache: None,
            })
        };
        let stage = match self.step {
            0 => "animation.pipeline.skin-module",
            1 => "animation.pipeline.skin-position",
            2 => "animation.pipeline.skin-pack",
            3 => "animation.pipeline.skin-packed-only",
            4 => "animation.pipeline.bounds-module",
            5 => "animation.pipeline.render-module",
            6 => "animation.pipeline.render-vertices",
            7 => "animation.pipeline.bounds-first",
            8 => "animation.pipeline.bounds-reduce",
            _ => return Err("ANIMATION_PIPELINE_STEP_LIMIT".into()),
        };
        let _cost = crate::render_timeline::resource_scope(stage);
        match self.step {
            0 => {
                self.skin_shader = Some(shader(
                    "animation-position-skinning",
                    include_str!("../animation-skinning.wgsl"),
                ))
            }
            1 => {
                self.pipeline = Some(pipeline(
                    "animation-position-skinning",
                    self.skin_shader.as_ref().unwrap(),
                    "main",
                ))
            }
            2 => {
                self.packed_pipeline = Some(pipeline(
                    "animation-skin-and-pack",
                    self.skin_shader.as_ref().unwrap(),
                    "packed_main",
                ))
            }
            3 => {
                self.packed_only_pipeline = Some(pipeline(
                    "animation-skin-packed-output",
                    self.skin_shader.as_ref().unwrap(),
                    "packed_only_main",
                ))
            }
            4 => {
                self.bounds_shader = Some(shader(
                    "animation-bounds",
                    include_str!("../animation-bounds.wgsl"),
                ))
            }
            5 => {
                self.render_shader = Some(shader(
                    "animation-render-vertices",
                    include_str!("../animation-render-vertices.wgsl"),
                ))
            }
            6 => {
                self.render_vertices = Some(pipeline(
                    "animation-render-vertices",
                    self.render_shader.as_ref().unwrap(),
                    "main",
                ))
            }
            7 => {
                self.bounds_first = Some(pipeline(
                    "from_vertices",
                    self.bounds_shader.as_ref().unwrap(),
                    "from_vertices",
                ))
            }
            8 => {
                self.bounds_reduce = Some(pipeline(
                    "from_bounds",
                    self.bounds_shader.as_ref().unwrap(),
                    "from_bounds",
                ))
            }
            _ => unreachable!(),
        }
        self.step += 1;
        if self.step < PIPELINE_PREPARATION_STEPS {
            return Ok(None);
        }
        let packed_pipeline = self.packed_pipeline.take().unwrap();
        let packed_only_pipeline = self.packed_only_pipeline.take().unwrap();
        Ok(Some(GpuSkinner {
            input_owner: std::sync::Arc::new(()),
            pipeline: self.pipeline.take().unwrap(),
            packed_layout: packed_pipeline.get_bind_group_layout(0),
            packed_only_layout: packed_only_pipeline.get_bind_group_layout(0),
            packed_pipeline,
            packed_only_pipeline,
            render_vertices: self.render_vertices.take().unwrap(),
            bounds_first: self.bounds_first.take().unwrap(),
            bounds_reduce: self.bounds_reduce.take().unwrap(),
        }))
    }
}

impl GpuSkinner {
    /// Private identity of one completed device-owned pipeline set.
    pub fn input_owner(&self) -> &std::sync::Arc<()> {
        &self.input_owner
    }
    /// Pack GPU-deformed fields into the existing Vertex3D layout without CPU readback.
    pub fn encode_render_vertices(
        &self,
        device: &wgpu::Device,
        encoder: &mut wgpu::CommandEncoder,
        deformed: &wgpu::Buffer,
        original: &[crate::gpu_wgpu::drawing::Vertex3D],
    ) -> Result<wgpu::Buffer, String> {
        self.encode_render_vertices_observed(device, encoder, deformed, original, None)
    }
    pub fn encode_render_vertices_observed(
        &self,
        device: &wgpu::Device,
        encoder: &mut wgpu::CommandEncoder,
        deformed: &wgpu::Buffer,
        original: &[crate::gpu_wgpu::drawing::Vertex3D],
        mut observation: Option<&mut crate::frame_upload_events::AnimationUpload<'_>>,
    ) -> Result<wgpu::Buffer, String> {
        if original.is_empty()
            || original.len() > 1_000_000
            || deformed.size() != original.len() as u64 * 64
            || std::mem::size_of::<crate::gpu_wgpu::drawing::Vertex3D>() != 60
        {
            return Err("Invalid native skinned vertex mapping".into());
        }
        let bytes = bytemuck::cast_slice(original);
        if bytes.len() as u64 > u64::from(device.limits().max_storage_buffer_binding_size)
            || deformed.size() > u64::from(device.limits().max_storage_buffer_binding_size)
        {
            return Err("Native vertex storage budget exceeded".into());
        }
        if original
            .iter()
            .any(|vertex| vertex.uv.iter().any(|x| !x.is_finite()))
        {
            return Err("Invalid source UV".into());
        }
        let attributes = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("animation-original-attributes"),
            contents: bytes,
            usage: wgpu::BufferUsages::STORAGE,
        });
        if let Some(trace) = &mut observation {
            trace.initialized("animation-original-attributes", bytes.len());
        }
        Ok(self.pack_buffer(
            device,
            encoder,
            deformed,
            &attributes,
            original.len(),
            bytes.len() as u64,
        ))
    }
    fn pack_buffer(
        &self,
        device: &wgpu::Device,
        encoder: &mut wgpu::CommandEncoder,
        deformed: &wgpu::Buffer,
        attributes: &wgpu::Buffer,
        count: usize,
        bytes: u64,
    ) -> wgpu::Buffer {
        let output = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("animation-native-vertices"),
            size: bytes,
            usage: wgpu::BufferUsages::STORAGE
                | wgpu::BufferUsages::VERTEX
                | wgpu::BufferUsages::COPY_SRC,
            mapped_at_creation: false,
        });
        let group = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("animation-pack-vertices"),
            layout: &self.render_vertices.get_bind_group_layout(0),
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: deformed.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: attributes.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: output.as_entire_binding(),
                },
            ],
        });
        {
            let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some("animation-pack-vertices"),
                timestamp_writes: None,
            });
            pass.set_pipeline(&self.render_vertices);
            pass.set_bind_group(0, &group, &[]);
            pass.dispatch_workgroups((count as u32).div_ceil(64), 1, 1);
        }
        output
    }

    /// Explicit complete callers and GPU fixtures use the same builder as the
    /// background owner. Ordinary frames consume its already prepared result.
    pub fn new(device: &wgpu::Device) -> Self {
        let mut preparation = PipelinePreparation::default();
        loop {
            if let Some(skinner) = preparation
                .step(device)
                .expect("skinning pipeline preparation")
            {
                return skinner;
            }
        }
    }

    /// Returns [min xyz, degenerate frame count, max xyz, invalid position count].
    /// Bounds are mesh-local and must not be used for culling when invalid count is nonzero.
    pub fn encode_bounds(
        &self,
        device: &wgpu::Device,
        encoder: &mut wgpu::CommandEncoder,
        vertices: &wgpu::Buffer,
    ) -> Result<(wgpu::Buffer, u64), String> {
        let size = vertices.size();
        if size == 0
            || size % 64 != 0
            || size / 64 > 1_000_000
            || size > u64::from(device.limits().max_storage_buffer_binding_size)
        {
            return Err("Invalid skinned buffer size".into());
        }
        let mut count = (size / 64) as u32;
        let mut intermediate: Option<wgpu::Buffer> = None;
        let mut allocated_bytes = 0;
        loop {
            let groups = count.div_ceil(64);
            let next = device.create_buffer(&wgpu::BufferDescriptor {
                label: Some("animation-bounds-reduction"),
                size: u64::from(groups) * 32,
                usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_SRC,
                mapped_at_creation: false,
            });
            allocated_bytes += next.size();
            let (pipeline, binding, source) = match &intermediate {
                Some(buffer) => (&self.bounds_reduce, 1, buffer),
                None => (&self.bounds_first, 0, vertices),
            };
            let group = device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("animation-bounds-input"),
                layout: &pipeline.get_bind_group_layout(0),
                entries: &[
                    wgpu::BindGroupEntry {
                        binding,
                        resource: source.as_entire_binding(),
                    },
                    wgpu::BindGroupEntry {
                        binding: 2,
                        resource: next.as_entire_binding(),
                    },
                ],
            });
            {
                let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                    label: Some("animation-bounds"),
                    timestamp_writes: None,
                });
                pass.set_pipeline(pipeline);
                pass.set_bind_group(0, &group, &[]);
                pass.dispatch_workgroups(groups, 1, 1);
            }
            if groups == 1 {
                return Ok((next, allocated_bytes));
            }
            intermediate = Some(next);
            count = groups;
        }
    }

    pub fn encode(
        &self,
        device: &wgpu::Device,
        encoder: &mut wgpu::CommandEncoder,
        vertices: &[SkinVertex],
        palette: &[[f32; 16]],
    ) -> Result<wgpu::Buffer, String> {
        self.encode_observed(device, encoder, vertices, palette, None)
    }
    pub fn encode_observed(
        &self,
        device: &wgpu::Device,
        encoder: &mut wgpu::CommandEncoder,
        vertices: &[SkinVertex],
        palette: &[[f32; 16]],
        mut observation: Option<&mut crate::frame_upload_events::AnimationUpload<'_>>,
    ) -> Result<wgpu::Buffer, String> {
        if vertices.is_empty()
            || vertices.len() > 1_000_000
            || palette.is_empty()
            || palette.len() > 16384
        {
            return Err("Skinning input count exceeds budget".into());
        }
        validate_palette(palette)?;
        validate_vertices(vertices, palette.len())?;
        let vertex_bytes = bytemuck::cast_slice(vertices);
        if vertex_bytes.len() as u64 > u64::from(device.limits().max_storage_buffer_binding_size) {
            return Err("Device storage budget exceeded".into());
        }
        let input = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("skin-vertices"),
            contents: vertex_bytes,
            usage: wgpu::BufferUsages::STORAGE,
        });
        if let Some(trace) = &mut observation {
            trace.initialized("animation-skin-vertices", vertex_bytes.len());
        }
        Ok(self.skin_buffer(
            device,
            encoder,
            &input,
            vertices.len(),
            palette,
            observation,
        ))
    }
    fn skin_buffer(
        &self,
        device: &wgpu::Device,
        encoder: &mut wgpu::CommandEncoder,
        input: &wgpu::Buffer,
        count: usize,
        palette: &[[f32; 16]],
        mut observation: Option<&mut crate::frame_upload_events::AnimationUpload<'_>>,
    ) -> wgpu::Buffer {
        let matrices = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("skin-palette"),
            contents: bytemuck::cast_slice(palette),
            usage: wgpu::BufferUsages::STORAGE,
        });
        if let Some(trace) = &mut observation {
            trace.initialized("animation-skin-palette", std::mem::size_of_val(palette));
        }
        let output = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("skinned-positions"),
            size: (count * std::mem::size_of::<SkinnedVertex>()) as u64,
            usage: wgpu::BufferUsages::STORAGE
                | wgpu::BufferUsages::VERTEX
                | wgpu::BufferUsages::COPY_SRC,
            mapped_at_creation: false,
        });
        let group = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("skin-inputs"),
            layout: &self.pipeline.get_bind_group_layout(0),
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: input.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: matrices.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: output.as_entire_binding(),
                },
            ],
        });
        {
            let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some("skin-positions"),
                timestamp_writes: None,
            });
            pass.set_pipeline(&self.pipeline);
            pass.set_bind_group(0, &group, &[]);
            pass.dispatch_workgroups((count as u32).div_ceil(64), 1, 1);
        }
        output
    }
}

fn validate_palette(palette: &[[f32; 16]]) -> Result<(), String> {
    if palette.is_empty() || palette.len() > 16384 {
        return Err("Skinning input count exceeds budget".into());
    }
    for matrix in palette {
        if matrix.iter().any(|x| !x.is_finite())
            || matrix[3] != 0.
            || matrix[7] != 0.
            || matrix[11] != 0.
            || matrix[15] != 1.
        {
            return Err("Invalid affine skin palette".into());
        }
    }
    Ok(())
}
fn validate_vertices(vertices: &[SkinVertex], palette_len: usize) -> Result<(), String> {
    if vertices.is_empty() || vertices.len() > 1_000_000 {
        return Err("Skinning input count exceeds budget".into());
    }
    for vertex in vertices {
        let outline = glam::Vec3::from_slice(&vertex.outline_normal[..3]);
        let normal = glam::Vec3::from_slice(&vertex.normal[..3]);
        let tangent = glam::Vec3::from_slice(&vertex.tangent[..3]);
        if !outline.is_finite()
            || (outline.length_squared() - 1.).abs() > 1e-4
            || vertex.outline_normal[3] != 0.
            || !normal.is_finite()
            || !tangent.is_finite()
            || vertex.normal[3] != 0.
            || (normal.length_squared() - 1.).abs() > 1e-4
            || (tangent.length_squared() - 1.).abs() > 1e-4
            || normal.dot(tangent).abs() > 1e-4
            || !matches!(vertex.tangent[3], -1. | 1.)
            || vertex.position.iter().any(|x| !x.is_finite())
            || vertex.position[3] != 1.
            || vertex
                .joints0
                .iter()
                .chain(&vertex.joints1)
                .any(|x| *x as usize >= palette_len)
            || vertex
                .weights0
                .iter()
                .chain(&vertex.weights1)
                .any(|x| !x.is_finite() || *x < 0.)
            || (vertex.weights0.iter().chain(&vertex.weights1).sum::<f32>() - 1.).abs() > 1e-5
        {
            return Err("Invalid skin vertex or normalized weights".into());
        }
    }
    Ok(())
}
/// Private, frame/device-owned immutable inputs. Callers retain the admitted CPU
/// owners; no external numeric or semantic handle can select a cached buffer.
#[derive(Clone)]
pub struct PreparedSkinInputs {
    vertices: wgpu::Buffer,
    attributes: wgpu::Buffer,
    count: usize,
    minimum_palette: usize,
}
impl PreparedSkinInputs {
    pub fn bytes(&self) -> usize {
        (self.vertices.size() + self.attributes.size()) as usize
    }
}
impl GpuSkinner {
    pub fn prepare_inputs(
        &self,
        device: &wgpu::Device,
        vertices: &[SkinVertex],
        palette: &[[f32; 16]],
        original: &[crate::gpu_wgpu::drawing::Vertex3D],
        mut observation: Option<&mut crate::frame_upload_events::AnimationUpload<'_>>,
    ) -> Result<PreparedSkinInputs, String> {
        let validation = crate::render_timeline::sum_cpu_scope("animation.inputs-validation");
        validate_palette(palette)?;
        validate_vertices(vertices, palette.len())?;
        if original.len() != vertices.len()
            || std::mem::size_of::<crate::gpu_wgpu::drawing::Vertex3D>() != 60
        {
            return Err("Invalid native skinned vertex mapping".into());
        }
        let vertex_bytes = bytemuck::cast_slice(vertices);
        let attribute_bytes = bytemuck::cast_slice(original);
        let limit = u64::from(device.limits().max_storage_buffer_binding_size);
        if vertex_bytes.len() as u64 > limit
            || attribute_bytes.len() as u64 > limit
            || (vertices.len() * 64) as u64 > limit
        {
            return Err("Device storage budget exceeded".into());
        }
        if original.iter().any(|v| v.uv.iter().any(|x| !x.is_finite())) {
            return Err("Invalid source UV".into());
        }
        drop(validation);
        let upload = crate::render_timeline::sum_cpu_scope("animation.inputs-upload");
        let input = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("skin-vertices"),
            contents: vertex_bytes,
            usage: wgpu::BufferUsages::STORAGE,
        });
        if let Some(trace) = &mut observation {
            trace.initialized("animation-skin-vertices", vertex_bytes.len());
        }
        let attributes = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("animation-original-attributes"),
            contents: attribute_bytes,
            usage: wgpu::BufferUsages::STORAGE,
        });
        if let Some(trace) = &mut observation {
            trace.initialized("animation-original-attributes", attribute_bytes.len());
        }
        drop(upload);
        let palette_limit = crate::render_timeline::sum_scope("animation.inputs-joint-limit");
        let minimum_palette = vertices
            .iter()
            .flat_map(|v| v.joints0.iter().chain(&v.joints1))
            .copied()
            .max()
            .unwrap() as usize
            + 1;
        drop(palette_limit);
        Ok(PreparedSkinInputs {
            vertices: input,
            attributes,
            count: vertices.len(),
            minimum_palette,
        })
    }
    pub fn encode_prepared(
        &self,
        device: &wgpu::Device,
        commands: &mut crate::animation_gpu_batch::Batch,
        inputs: &PreparedSkinInputs,
        palette: &[[f32; 16]],
        needs_bounds: bool,
        observation: Option<&mut crate::frame_upload_events::AnimationUpload<'_>>,
    ) -> Result<(Option<wgpu::Buffer>, wgpu::Buffer, u64), String> {
        let validation = crate::render_timeline::sum_scope("animation.palette-validation");
        validate_palette(palette)?;
        if palette.len() < inputs.minimum_palette {
            return Err("Invalid skin vertex or normalized weights".into());
        }
        drop(validation);
        let _encode = crate::render_timeline::sum_cpu_scope("animation.dynamic-skin-pack-encode");
        let (matrices, palette_bytes) = commands.palette(device, bytemuck::cast_slice(palette))?;
        // This CPU call initializes one palette range in the pending batch.
        // Logical payload events are not physical page-allocation counts;
        // page create/upload scopes are recorded by the batch owner.
        if let Some(trace) = observation {
            trace.initialized("animation-skin-palette", std::mem::size_of_val(palette));
        }
        let output_cost = crate::render_timeline::sum_scope("animation.output-buffers");
        let buffer = |label, size| {
            device.create_buffer(&wgpu::BufferDescriptor {
                label: Some(label),
                size,
                usage: wgpu::BufferUsages::STORAGE
                    | wgpu::BufferUsages::VERTEX
                    | wgpu::BufferUsages::COPY_SRC,
                mapped_at_creation: false,
            })
        };
        let deformed = needs_bounds.then(|| buffer("skinned-positions", inputs.count as u64 * 64));
        let packed = buffer("animation-native-vertices", inputs.attributes.size());
        drop(output_cost);
        let group_cost = crate::render_timeline::sum_scope("animation.bind-group");
        let entries = [
            wgpu::BindGroupEntry {
                binding: 0,
                resource: inputs.vertices.as_entire_binding(),
            },
            wgpu::BindGroupEntry {
                binding: 1,
                resource: matrices.binding(),
            },
            wgpu::BindGroupEntry {
                binding: 3,
                resource: inputs.attributes.as_entire_binding(),
            },
            wgpu::BindGroupEntry {
                binding: 4,
                resource: packed.as_entire_binding(),
            },
            // The fifth entry is passed only when a bounds consumer exists.
            wgpu::BindGroupEntry {
                binding: 2,
                resource: deformed.as_ref().unwrap_or(&packed).as_entire_binding(),
            },
        ];
        let (pipeline, layout, count) = if needs_bounds {
            (&self.packed_pipeline, &self.packed_layout, 5)
        } else {
            (&self.packed_only_pipeline, &self.packed_only_layout, 4)
        };
        let group = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("skin-packed-inputs"),
            layout,
            entries: &entries[..count],
        });
        drop(group_cost);
        {
            let _pass_cost = crate::render_timeline::sum_scope("animation.compute-pass");
            let encoder = commands.encoder(device);
            let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some("skin-and-pack"),
                timestamp_writes: None,
            });
            pass.set_pipeline(pipeline);
            pass.set_bind_group(0, &group, &[]);
            pass.dispatch_workgroups((inputs.count as u32).div_ceil(64), 1, 1);
        }
        commands.encoded();
        Ok((deformed, packed, palette_bytes))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    #[ignore = "requires generated semantic packet fixture and GPU"]
    fn gpu_skin_consumes_source_packet() {
        #[derive(serde::Deserialize)]
        #[serde(rename_all = "camelCase")]
        struct Sample {
            tick: u32,
            vertex_bytes: Vec<u8>,
            native_bytes: Vec<u8>,
            palette_bytes: Vec<u8>,
            expected: Vec<[f32; 3]>,
        }
        #[derive(serde::Deserialize)]
        struct Fixture {
            samples: Vec<Sample>,
        }
        let path = std::env::var("AIGAME_SKIN_BRIDGE_FIXTURE")
            .expect("Run check-p48-animation-gpu-packet.ts and set AIGAME_SKIN_BRIDGE_FIXTURE");
        let fixture: Fixture = serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
        let instance = wgpu::Instance::default();
        let adapter = pollster::block_on(instance.request_adapter(&Default::default())).unwrap();
        assert_ne!(adapter.get_info().device_type, wgpu::DeviceType::Cpu);
        let (device, queue) =
            pollster::block_on(adapter.request_device(&Default::default())).unwrap();
        let skinner = GpuSkinner::new(&device);
        for sample in fixture.samples {
            let vertices: &[SkinVertex] = bytemuck::try_cast_slice(&sample.vertex_bytes).unwrap();
            let matrices: &[[f32; 16]] = bytemuck::try_cast_slice(&sample.palette_bytes).unwrap();
            let native: &[crate::gpu_wgpu::drawing::Vertex3D] =
                bytemuck::try_cast_slice(&sample.native_bytes).unwrap();
            assert_eq!(vertices.len(), sample.expected.len());
            let mut encoder = device.create_command_encoder(&Default::default());
            let deformed = skinner
                .encode(&device, &mut encoder, vertices, matrices)
                .unwrap();
            let packed = skinner
                .encode_render_vertices(&device, &mut encoder, &deformed, native)
                .unwrap();
            let readback = device.create_buffer(&wgpu::BufferDescriptor {
                label: Some("source-packet-readback"),
                size: packed.size(),
                usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
                mapped_at_creation: false,
            });
            encoder.copy_buffer_to_buffer(&packed, 0, &readback, 0, packed.size());
            queue.submit(Some(encoder.finish()));
            let (sender, receiver) = std::sync::mpsc::channel();
            readback
                .slice(..)
                .map_async(wgpu::MapMode::Read, move |value| {
                    let _ = sender.send(value);
                });
            device.poll(wgpu::PollType::wait_indefinitely()).unwrap();
            receiver
                .recv_timeout(std::time::Duration::from_secs(10))
                .unwrap()
                .unwrap();
            let mapped = readback.slice(..).get_mapped_range().unwrap();
            let actual: &[crate::gpu_wgpu::drawing::Vertex3D] = bytemuck::cast_slice(&mapped);
            for (index, vertex) in actual.iter().enumerate() {
                for axis in 0..3 {
                    assert!(
                        (vertex.position[axis] - sample.expected[index][axis]).abs() < 1e-5,
                        "source tick {} vertex {index} axis {axis}",
                        sample.tick
                    );
                }
                assert_eq!(vertex.uv, native[index].uv);
            }
            drop(mapped);
            readback.unmap();
        }
        println!("PASS source-to-native GPU packet: {path}");
    }
    #[test]
    #[ignore = "requires real GPU and offscreen rendering"]
    fn gpu_skin_renders_through_native_mesh_pipeline() {
        use crate::{
            Renderer, gpu_wgpu::drawing::CameraUniform, gpu_wgpu::drawing::GpuMesh3D,
            gpu_wgpu::drawing::Scene3DUniform, gpu_wgpu::drawing::Vertex3D, visual::draw::MeshDraw,
            visual::draw::RenderItem,
        };
        let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../../artifacts")
            .join(format!("p48-native-skin-{}", std::process::id()));
        std::fs::create_dir_all(&root).unwrap();
        let mut renderer = pollster::block_on(Renderer::offscreen(256, 256)).unwrap();
        let skinner = GpuSkinner::new(&renderer.graphics.device);
        let mut original = Vec::new();
        for bottom in [-0.8_f32, 0.] {
            for (x, y) in [
                (-0.3, bottom),
                (0.3, bottom),
                (0.3, bottom + 0.8),
                (-0.3, bottom),
                (0.3, bottom + 0.8),
                (-0.3, bottom + 0.8),
            ] {
                original.push(Vertex3D {
                    position: [x, y, 0.],
                    normal: [0., 0., 1.],
                    uv: [(x + 0.3) / 0.6, (y + 0.8) / 1.6],
                    outline_normal: [0., 0., 1.],
                    tangent: [1., 0., 0., 1.],
                });
            }
        }
        let vertices: Vec<_> = original
            .iter()
            .map(|v| {
                let weight = (v.position[1] + 0.8) / 1.6;
                SkinVertex {
                    position: [v.position[0], v.position[1], 0., 1.],
                    normal: [0., 0., 1., 0.],
                    tangent: [1., 0., 0., 1.],
                    outline_normal: [0., 0., 1., 0.],
                    joints0: [0, 1, 0, 0],
                    weights0: [1. - weight, weight, 0., 0.],
                    joints1: [0; 4],
                    weights1: [0.; 4],
                }
            })
            .collect();
        let item = RenderItem::Mesh3D(std::sync::Arc::new(MeshDraw {
            stream_cell: None,
            terrain: None,
            sprite_surface: None,
            lod_coverage: 0,
            lod_mesh_keys: Vec::new(),
            variant_meshes: vec![],
            semantic_id: None,
            material: None,
            texture_expected_hash: None,
            expected_hash: None,
            animation: None,
            gpu: GpuMesh3D {
                model: glam::Mat4::IDENTITY.to_cols_array_2d(),
                color: [0.15, 0.7, 0.9, 1.],
                alpha_cutoff: -1.,
                toon: [-1., 0., 0.],
                toon_shadow: [0.; 3],
                outline: [0.; 4],
                emissive: [0.; 3],
                material_factors: [0., -1., 1.],
            },
            project_path: None,
            cache_key: "analytic-skinned-strip".into(),
            texture_project_path: None,
            texture_cache_key: None,
        }));
        let view = glam::camera::rh::view::look_at_mat4(
            glam::Vec3::new(0., 0., 4.),
            glam::Vec3::ZERO,
            glam::Vec3::Y,
        );
        let projection =
            glam::camera::rh::proj::directx::orthographic(-1.5, 1.5, -1.5, 1.5, 0.1, 10.);
        let mut frames = Vec::new();
        for tick in [0, 30, 60] {
            let angle = tick as f32 / 60. * 0.9;
            let matrix = glam::Mat4::from_rotation_z(angle);
            let mut encoder = renderer
                .graphics
                .device
                .create_command_encoder(&Default::default());
            let deformed = skinner
                .encode(
                    &renderer.graphics.device,
                    &mut encoder,
                    &vertices,
                    &[glam::Mat4::IDENTITY.to_cols_array(), matrix.to_cols_array()],
                )
                .unwrap();
            renderer.mesh_vertex_buffer = skinner
                .encode_render_vertices(
                    &renderer.graphics.device,
                    &mut encoder,
                    &deformed,
                    &original,
                )
                .unwrap();
            renderer.mesh_vertex_count = original.len() as u32;
            renderer.graphics.queue.submit(Some(encoder.finish()));
            let scene = || Scene3DUniform {
                view_projection: (projection * view).to_cols_array_2d(),
                light_direction: [0., 0., -1., 0.],
                light_color: [1.; 4],
                ambient_and_intensity: [0.3, 1., 0., 0.],
                camera_position: [0., 0., 4., 1.],
            };
            let path = root.join(format!("gpu-{tick}.png"));
            renderer
                .render(
                    std::slice::from_ref(&item),
                    CameraUniform {
                        basis: [1., 0., 0., 1.],
                        origin: [0.; 2],
                        extent: [1.; 2],
                    },
                    scene(),
                    &root,
                    Some(&path),
                )
                .unwrap();
            let actual = image::open(&path).unwrap().into_rgba8();
            let reference: Vec<_> = original
                .iter()
                .map(|v| {
                    let w = (v.position[1] + 0.8) / 1.6;
                    let (sin, cos) = angle.sin_cos();
                    let mut result = *v;
                    result.position = [
                        v.position[0] * (1. - w) + (v.position[0] * cos - v.position[1] * sin) * w,
                        v.position[1] * (1. - w) + (v.position[0] * sin + v.position[1] * cos) * w,
                        0.,
                    ];
                    let t = glam::Vec2::new(1. - w + w * cos, w * sin).normalize();
                    result.tangent = [t.x, t.y, 0., 1.];
                    result
                })
                .collect();
            renderer.mesh_vertex_buffer =
                renderer
                    .graphics
                    .device
                    .create_buffer_init(&wgpu::util::BufferInitDescriptor {
                        label: Some("analytic-cpu-reference"),
                        contents: bytemuck::cast_slice(&reference),
                        usage: wgpu::BufferUsages::VERTEX,
                    });
            let reference_path = root.join(format!("cpu-{tick}.png"));
            renderer
                .render(
                    std::slice::from_ref(&item),
                    CameraUniform {
                        basis: [1., 0., 0., 1.],
                        origin: [0.; 2],
                        extent: [1.; 2],
                    },
                    scene(),
                    &root,
                    Some(&reference_path),
                )
                .unwrap();
            let expected = image::open(reference_path).unwrap().into_rgba8();
            let differing = actual
                .as_raw()
                .iter()
                .zip(expected.as_raw())
                .filter(|(a, b)| (**a as i16 - **b as i16).abs() > 2)
                .count();
            assert!(
                differing < 100,
                "GPU/reference frame diverged at {tick}: {differing}"
            );
            frames.push(actual);
        }
        assert!(
            frames[0]
                .pixels()
                .zip(frames[2].pixels())
                .filter(|(a, b)| a != b)
                .count()
                > 1000,
            "No visible deformation"
        );
        println!("native GPU animation frames: {}", root.display());
    }
    #[test]
    #[ignore = "requires real GPU"]
    fn gpu_skin_positions_match_analytic_reference() {
        let instance = wgpu::Instance::default();
        let adapter =
            pollster::block_on(instance.request_adapter(&wgpu::RequestAdapterOptions::default()))
                .unwrap();
        let info = adapter.get_info();
        assert_ne!(
            info.device_type,
            wgpu::DeviceType::Cpu,
            "Hardware GPU acceptance cannot use a CPU adapter"
        );
        println!(
            "skin adapter: {} {:?} {:?}",
            info.name, info.backend, info.device_type
        );
        let (device, queue) =
            pollster::block_on(adapter.request_device(&wgpu::DeviceDescriptor::default())).unwrap();
        let skinner = GpuSkinner::new(&device);
        for tick in [0., 30., 60.] {
            let first = glam::Mat4::from_translation(glam::Vec3::new(1. + tick / 20., 0., 0.))
                .to_cols_array();
            let second = glam::Mat4::from_scale(glam::Vec3::new(-1., 2., 1.)).to_cols_array();
            let vertex = SkinVertex {
                position: [3., 1., 0., 1.],
                normal: [
                    std::f32::consts::FRAC_1_SQRT_2,
                    std::f32::consts::FRAC_1_SQRT_2,
                    0.,
                    0.,
                ],
                tangent: [0., 0., 1., 1.],
                outline_normal: [1., 0., 0., 0.],
                joints0: [0; 4],
                weights0: [0.25; 4],
                joints1: [1; 4],
                weights1: [0.; 4],
            };
            let mut vertices = vec![vertex; 4161];
            vertices[63].weights0 = [0.; 4];
            vertices[63].weights1 = [0.25; 4];
            vertices[64].weights0 = [0.125; 4];
            vertices[64].weights1 = [0.125; 4];
            let mut encoder = device.create_command_encoder(&Default::default());
            let output = skinner
                .encode(&device, &mut encoder, &vertices, &[first, second])
                .unwrap();
            let readback = device.create_buffer(&wgpu::BufferDescriptor {
                label: Some("skin-readback"),
                size: 4161 * 64 + 32 + 4161 * 60,
                usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST,
                mapped_at_creation: false,
            });
            encoder.copy_buffer_to_buffer(&output, 0, &readback, 0, 4161 * 64);
            let (bounds, bounds_bytes) = skinner
                .encode_bounds(&device, &mut encoder, &output)
                .unwrap();
            assert_eq!(bounds_bytes, (66 + 2 + 1) * 32);
            encoder.copy_buffer_to_buffer(&bounds, 0, &readback, 4161 * 64, 32);
            let native: Vec<crate::gpu_wgpu::drawing::Vertex3D> = vertices
                .iter()
                .enumerate()
                .map(|(index, v)| crate::gpu_wgpu::drawing::Vertex3D {
                    position: [v.position[0], v.position[1], v.position[2]],
                    normal: [v.normal[0], v.normal[1], v.normal[2]],
                    uv: [index as f32 / 4161., 0.75],
                    outline_normal: [1., 0., 0.],
                    tangent: v.tangent,
                })
                .collect();
            let packed = skinner
                .encode_render_vertices(&device, &mut encoder, &output, &native)
                .unwrap();
            encoder.copy_buffer_to_buffer(&packed, 0, &readback, 4161 * 64 + 32, 4161 * 60);
            queue.submit(Some(encoder.finish()));
            let (sender, receiver) = std::sync::mpsc::channel();
            readback
                .slice(..)
                .map_async(wgpu::MapMode::Read, move |result| {
                    let _ = sender.send(result);
                });
            device.poll(wgpu::PollType::wait_indefinitely()).unwrap();
            receiver
                .recv_timeout(std::time::Duration::from_secs(10))
                .unwrap()
                .unwrap();
            let mapped = readback.slice(..).get_mapped_range().unwrap();
            let positions: &[SkinnedVertex] = bytemuck::cast_slice(&mapped[..4161 * 64]);
            let conservative =
                crate::animation_conservative_bounds::bounds(&vertices, &[first, second]).unwrap();
            for point in positions {
                for axis in 0..3 {
                    assert!(
                        point.position[axis] >= conservative[0][axis]
                            && point.position[axis] <= conservative[1][axis]
                    );
                }
            }
            let bounds: &[f32] = bytemuck::cast_slice(&mapped[4161 * 64..4161 * 64 + 32]);
            assert_eq!(bounds, &[-3., 1., 0., 1., 4. + tick / 20., 2., 0., 0.]);
            for point in positions {
                for axis in 0..3 {
                    assert!(
                        point.position[axis] >= bounds[axis]
                            && point.position[axis] <= bounds[axis + 4]
                    );
                }
            }
            for (index, point) in positions.iter().enumerate() {
                let expected = if index == 64 {
                    [(4. + tick / 20. - 3.) / 2., 1.5, 0., 1.]
                } else if index == 63 {
                    [-3., 2., 0., 1.]
                } else {
                    [4. + tick / 20., 1., 0., 1.]
                };
                for axis in 0..4 {
                    assert!(
                        (point.position[axis] - expected[axis]).abs() < 1e-5,
                        "tick={tick} vertex={index} axis={axis}"
                    );
                }
            }
            let diagonal = std::f32::consts::FRAC_1_SQRT_2;
            for (index, point) in positions.iter().enumerate() {
                let expected_normal = if index == 63 {
                    [-2. / 5_f32.sqrt(), 1. / 5_f32.sqrt(), 0.]
                } else {
                    [diagonal, diagonal, 0.]
                };
                for axis in 0..3 {
                    assert!((point.normal[axis] - expected_normal[axis]).abs() < 1e-5);
                }
                assert_eq!(point.normal[3], if index == 64 { 0. } else { 1. });
                assert_eq!(
                    point.tangent,
                    [0., 0., 1., if index == 63 { -1. } else { 1. }]
                );
            }
            let packed: &[crate::gpu_wgpu::drawing::Vertex3D] =
                bytemuck::cast_slice(&mapped[4161 * 64 + 32..]);
            for (index, vertex) in packed.iter().enumerate() {
                assert_eq!(vertex.position, positions[index].position[..3]);
                assert_eq!(vertex.normal, positions[index].normal[..3]);
                assert_eq!(vertex.tangent, positions[index].tangent);
                assert_eq!(vertex.uv, native[index].uv);
                assert_eq!(
                    vertex.outline_normal,
                    if index == 63 {
                        [-1., 0., 0.]
                    } else {
                        [1., 0., 0.]
                    }
                );
            }
            drop(mapped);
            readback.unmap();
            vertices[0].joints0[0] = 2;
            let mut encoder = device.create_command_encoder(&Default::default());
            assert!(
                skinner
                    .encode(&device, &mut encoder, &vertices, &[first, second])
                    .is_err()
            );
        }
        println!(
            "PASS real GPU skinning: 4161 vertices, multi-pass GPU bounds, 8 influences, ticks 0/30/60, reflection/nonuniform normal frames, singular blend diagnostics, invalid joint rejection"
        );
    }
}
