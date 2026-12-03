//! Bounded HDR metering. All history updates are commands in the submitted frame.
use super::super::{frame, owners, plan::Access};
use crate::native_camera_exposure::Imaging;
use std::time::Instant;
use wgpu::util::DeviceExt;
#[cfg(test)]
#[path = "exposure_tests.rs"]
mod tests;
#[derive(Debug)]
pub(super) struct Clock {
    sample: Option<(Instant, bool, u64)>,
    committed: Option<(Instant, u64)>,
    pending: Option<(Instant, u64)>,
    anchor_generation: u64,
    reanchor_reason: &'static str,
}
impl Default for Clock {
    fn default() -> Self {
        Self {
            sample: None,
            committed: None,
            pending: None,
            anchor_generation: 0,
            reanchor_reason: "INITIAL",
        }
    }
}
impl Clock {
    pub(super) fn set(&mut self, now: Instant, paused: bool, epoch: u64) {
        if self
            .sample
            .is_some_and(|(_, was, old)| was != paused || old != epoch)
        {
            let (_, was, old) = self.sample.unwrap();
            self.anchor_generation = self.anchor_generation.wrapping_add(1);
            self.reanchor_reason = match (was != paused, old != epoch) {
                (true, true) => "PAUSE_POLICY_AND_EPOCH_CHANGED",
                (true, false) => "PAUSE_POLICY_CHANGED",
                (false, true) => "EPOCH_CHANGED",
                (false, false) => unreachable!(),
            };
            self.committed = None;
            self.pending = None;
        }
        self.sample = Some((now, paused, epoch));
    }
    fn step(&mut self) -> (f32, bool, bool) {
        let Some((now, paused, epoch)) = self.sample else {
            return (0., false, true);
        };
        let delta = if paused {
            0.
        } else {
            self.committed
                .filter(|(_, old)| *old == epoch)
                .map_or(0., |(t, _)| {
                    now.saturating_duration_since(t).as_secs_f32().min(0.25)
                })
        };
        self.pending = Some((now, epoch));
        (delta, paused, false)
    }
    fn submitted(&mut self) {
        if let Some(step) = self.pending.take() {
            self.committed = Some(step);
        }
    }
    pub(super) fn active(&self) -> bool {
        self.sample.is_some_and(|(_, paused, _)| !paused)
    }
    pub(super) fn reset(&mut self) {
        self.anchor_generation = self.anchor_generation.wrapping_add(1);
        self.reanchor_reason = "PIPELINE_RESET";
        self.committed = None;
        self.pending = None;
    }
}
#[derive(Debug)]
pub(super) struct Exposure {
    histogram: wgpu::Buffer,
    state: wgpu::Buffer,
    uniform: wgpu::Buffer,
    compute_layout: wgpu::BindGroupLayout,
    display_layout: wgpu::BindGroupLayout,
    histogram_pipeline: wgpu::ComputePipeline,
    adapt_pipeline: wgpu::ComputePipeline,
    pub(super) pipeline: wgpu::RenderPipeline,
    compute_binding: Option<wgpu::BindGroup>,
    pub(super) binding: Option<wgpu::BindGroup>,
    target: Option<wgpu::Texture>,
    pub(super) reset: bool,
    submitted: u64,
    inputs: crate::window_gpu_profile::ExposureInputs,
}
fn buffer(
    binding: u32,
    storage: Option<bool>,
    visibility: wgpu::ShaderStages,
) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding,
        visibility,
        ty: wgpu::BindingType::Buffer {
            ty: storage.map_or(wgpu::BufferBindingType::Uniform, |read_only| {
                wgpu::BufferBindingType::Storage { read_only }
            }),
            has_dynamic_offset: false,
            min_binding_size: None,
        },
        count: None,
    }
}
fn texture() -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding: 0,
        visibility: wgpu::ShaderStages::COMPUTE | wgpu::ShaderStages::FRAGMENT,
        ty: wgpu::BindingType::Texture {
            sample_type: wgpu::TextureSampleType::Float { filterable: false },
            view_dimension: wgpu::TextureViewDimension::D2,
            multisampled: false,
        },
        count: None,
    }
}
impl Exposure {
    pub(super) fn new(device: &wgpu::Device, format: wgpu::TextureFormat) -> Self {
        let make = |label, bytes, usage| {
            device.create_buffer(&wgpu::BufferDescriptor {
                label: Some(label),
                size: bytes,
                usage,
                mapped_at_creation: false,
            })
        };
        let histogram = make(
            "exposure-histogram",
            1024,
            wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
        );
        let state = make(
            "exposure-history",
            16,
            wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_SRC,
        );
        let uniform = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("exposure-parameters"),
            contents: &[0; 48],
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        });
        let compute_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("exposure-compute-layout"),
            entries: &[
                texture(),
                buffer(1, None, wgpu::ShaderStages::COMPUTE),
                buffer(2, Some(false), wgpu::ShaderStages::COMPUTE),
                buffer(3, Some(false), wgpu::ShaderStages::COMPUTE),
            ],
        });
        let display_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("exposure-display-layout"),
            entries: &[
                texture(),
                buffer(1, None, wgpu::ShaderStages::FRAGMENT),
                buffer(2, Some(true), wgpu::ShaderStages::FRAGMENT),
            ],
        });
        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("exposure-metering"),
            source: wgpu::ShaderSource::Wgsl(include_str!("exposure.wgsl").into()),
        });
        let layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("exposure-compute"),
            bind_group_layouts: &[Some(&compute_layout)],
            immediate_size: 0,
        });
        let compute = |entry| {
            device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
                label: Some(entry),
                layout: Some(&layout),
                module: &shader,
                entry_point: Some(entry),
                compilation_options: Default::default(),
                cache: None,
            })
        };
        let histogram_pipeline = compute("histogram_main");
        let adapt_pipeline = compute("adapt_main");
        let display = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("exposure-display"),
            source: wgpu::ShaderSource::Wgsl(include_str!("exposure_display.wgsl").into()),
        });
        let display_pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("exposure-display"),
            bind_group_layouts: &[Some(&display_layout)],
            immediate_size: 0,
        });
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("exposure-display"),
            layout: Some(&display_pl),
            vertex: wgpu::VertexState {
                module: &display,
                entry_point: Some("vs_main"),
                buffers: &[],
                compilation_options: Default::default(),
            },
            fragment: Some(wgpu::FragmentState {
                module: &display,
                entry_point: Some("fs_main"),
                targets: &[Some(wgpu::ColorTargetState {
                    format,
                    blend: None,
                    write_mask: wgpu::ColorWrites::ALL,
                })],
                compilation_options: Default::default(),
            }),
            primitive: Default::default(),
            depth_stencil: Some(crate::gpu_wgpu::drawing::painter_depth_state()),
            multisample: wgpu::MultisampleState {
                count: crate::SAMPLE_COUNT,
                ..Default::default()
            },
            multiview_mask: None,
            cache: None,
        });
        Self {
            histogram,
            state,
            uniform,
            compute_layout,
            display_layout,
            histogram_pipeline,
            adapt_pipeline,
            pipeline,
            compute_binding: None,
            binding: None,
            target: None,
            reset: true,
            submitted: 0,
            inputs: Default::default(),
        }
    }
    pub(super) fn prepare(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        target: &wgpu::Texture,
        view: &wgpu::TextureView,
        imaging_uniform: &wgpu::Buffer,
        settings: &Imaging,
        eye: [f32; 3],
        clock: &mut Clock,
    ) {
        if self.target.as_ref() != Some(target) {
            self.compute_binding = Some(device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("exposure-input"),
                layout: &self.compute_layout,
                entries: &[
                    wgpu::BindGroupEntry {
                        binding: 0,
                        resource: wgpu::BindingResource::TextureView(view),
                    },
                    wgpu::BindGroupEntry {
                        binding: 1,
                        resource: self.uniform.as_entire_binding(),
                    },
                    wgpu::BindGroupEntry {
                        binding: 2,
                        resource: self.histogram.as_entire_binding(),
                    },
                    wgpu::BindGroupEntry {
                        binding: 3,
                        resource: self.state.as_entire_binding(),
                    },
                ],
            }));
            self.binding = Some(device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("exposure-output"),
                layout: &self.display_layout,
                entries: &[
                    wgpu::BindGroupEntry {
                        binding: 0,
                        resource: wgpu::BindingResource::TextureView(view),
                    },
                    wgpu::BindGroupEntry {
                        binding: 1,
                        resource: imaging_uniform.as_entire_binding(),
                    },
                    wgpu::BindGroupEntry {
                        binding: 2,
                        resource: self.state.as_entire_binding(),
                    },
                ],
            }));
            self.target = Some(target.clone());
        }
        let a = settings.at(eye);
        // Record the actual dependency before step, including policy changes
        // on scheduler turns which never produce a submitted frame.
        let anchor = clock.committed;
        let anchor_generation = clock.anchor_generation;
        let reanchor_reason = clock.reanchor_reason;
        let (dt, paused, deterministic) = clock.step();
        let p: [f32; 12] = [
            a.min_ev,
            a.max_ev,
            a.compensation_ev,
            a.key_value,
            dt,
            a.brighten_half_life_seconds,
            a.darken_half_life_seconds,
            0.,
            a.low_percentile,
            a.high_percentile,
            if self.reset || deterministic { 1. } else { 0. },
            if paused { 1. } else { 0. },
        ];
        queue.write_buffer(&self.uniform, 0, bytemuck::cast_slice(&p));
        self.inputs = crate::window_gpu_profile::ExposureInputs {
            parameters: p,
            eye,
            clock: clock.sample,
            anchor,
            anchor_generation,
            reanchor_reason,
        };
    }
    pub(super) fn observation(&self) -> (&wgpu::Buffer, crate::window_gpu_profile::ExposureInputs) {
        (&self.state, self.inputs)
    }
    pub(super) fn contribute<'a>(&'a self, draft: &mut frame::Draft<'a>,color_resource:&'static str) {
        draft.nodes.push(frame::Node::Producer {
            access: Access {
                reads: vec![color_resource],
                writes: vec!["exposure.current"],
            },
            commands: Box::new(Compute(self)),
        });
    }
    pub(super) fn submitted(&mut self, clock: &mut Clock) {
        self.reset = false;
        self.submitted += 1;
        clock.submitted();
    }
    pub(super) fn inventory<'a>(&'a self, out: &mut owners::Inventory<'a>) -> Result<(), String> {
        out.buffer("exposure-histogram", &self.histogram, false)?;
        out.buffer("exposure-history", &self.state, false)?;
        out.buffer("exposure-parameters", &self.uniform, false)?;
        out.counter("cameraExposure",&serde_json::json!({"submittedFrames":self.submitted,"samplesPerFrame":9216,"histogramBins":256,"bytes":1088}))
    }
}
struct Compute<'a>(&'a Exposure);
impl frame::Producer for Compute<'_> {
    fn encode(&self, c: &mut frame::Commands<'_>) -> Result<(), String> {
        self.0.encode(c.encoder, c.profile)
    }
}
impl Exposure {
    fn encode(
        &self,
        encoder: &mut wgpu::CommandEncoder,
        profile: Option<&crate::window_gpu_profile::WindowGpuProfile>,
    ) -> Result<(), String> {
        let binding = self
            .compute_binding
            .as_ref()
            .ok_or("NATIVE_EXPOSURE_TARGET_MISSING")?;
        encoder.clear_buffer(&self.histogram, 0, None);
        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
            label: Some("exposure-meter-and-adapt"),
            timestamp_writes: profile.and_then(|p| p.exposure_compute_writes(true)),
        });
        pass.set_bind_group(0, binding, &[]);
        pass.set_pipeline(&self.histogram_pipeline);
        pass.dispatch_workgroups(16, 9, 1);
        drop(pass);
        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
            label: Some("exposure-adapt"),
            timestamp_writes: profile.and_then(|p| p.exposure_compute_writes(false)),
        });
        pass.set_bind_group(0, binding, &[]);
        pass.set_pipeline(&self.adapt_pipeline);
        pass.dispatch_workgroups(1, 1, 1);
        Ok(())
    }
}
