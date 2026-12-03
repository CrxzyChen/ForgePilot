//! Local GPU precipitation; owns its pipeline/bindings and declares HDR/depth dependencies.
use super::{
    frame::{Attachment, Color, Draws, Node, Scene},
    owners::{Input, Inventory, Owner},
    plan::Access,
};
use wgpu::util::DeviceExt;
#[cfg(test)]
#[path = "weather_tests.rs"]
mod tests;
#[derive(Debug)]
struct Active {
    uniform: wgpu::Buffer,
    binding: wgpu::BindGroup,
    depth: wgpu::Texture,
    rain: wgpu::RenderPipeline,
    contact: wgpu::RenderPipeline,
    layout: wgpu::BindGroupLayout,
    last: [[f32; 4]; 12],
}
fn binding(
    device: &wgpu::Device,
    layout: &wgpu::BindGroupLayout,
    uniform: &wgpu::Buffer,
    depth: &wgpu::Texture,
) -> wgpu::BindGroup {
    let view = depth.create_view(&Default::default());
    device.create_bind_group(&wgpu::BindGroupDescriptor {
        label: Some("weather-depth-binding"),
        layout,
        entries: &[
            wgpu::BindGroupEntry {
                binding: 0,
                resource: uniform.as_entire_binding(),
            },
            wgpu::BindGroupEntry {
                binding: 1,
                resource: wgpu::BindingResource::TextureView(&view),
            },
        ],
    })
}
impl Active {
    fn new(device: &wgpu::Device, depth: &wgpu::Texture) -> Self {
        let layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("weather-layout"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::VERTEX_FRAGMENT,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Uniform,
                        has_dynamic_offset: false,
                        min_binding_size: wgpu::BufferSize::new(192),
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 1,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Depth,
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: true,
                    },
                    count: None,
                },
            ],
        });
        let uniform = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("weather-parameters"),
            contents: bytemuck::cast_slice(&[[0f32; 4]; 12]),
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        });
        let binding = binding(device, &layout, &uniform, depth);
        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("weather"),
            source: wgpu::ShaderSource::Wgsl(concat!(include_str!("rain-drops.wgsl"), "\n", include_str!("weather.wgsl")).into()),
        });
        let pipeline_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("weather-pipeline-layout"),
            bind_group_layouts: &[Some(&layout)],
            immediate_size: 0,
        });
        let pipeline = |vertex: &str, fragment: &str| {
            device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                label: Some(fragment),
                layout: Some(&pipeline_layout),
                vertex: wgpu::VertexState {
                    module: &shader,
                    entry_point: Some(vertex),
                    buffers: &[],
                    compilation_options: Default::default(),
                },
                fragment: Some(wgpu::FragmentState {
                    module: &shader,
                    entry_point: Some(fragment),
                    targets: &[Some(wgpu::ColorTargetState {
                        format: super::SCENE_FORMAT,
                        blend: Some(wgpu::BlendState::ALPHA_BLENDING),
                        write_mask: wgpu::ColorWrites::ALL,
                    })],
                    compilation_options: Default::default(),
                }),
                primitive: Default::default(),
                depth_stencil: Some(wgpu::DepthStencilState {
                    format: wgpu::TextureFormat::Depth32Float,
                    depth_write_enabled: Some(false),
                    depth_compare: Some(wgpu::CompareFunction::LessEqual),
                    stencil: Default::default(),
                    bias: Default::default(),
                }),
                multisample: wgpu::MultisampleState {
                    count: crate::SAMPLE_COUNT,
                    ..Default::default()
                },
                multiview_mask: None,
                cache: None,
            })
        };
        let rain = pipeline("rain_vertex", "rain_fragment");
        let contact = pipeline("contact_vertex", "contact_fragment");
        Self {
            uniform,
            binding,
            depth: depth.clone(),
            rain,
            contact,
            layout,
            last: [[0.; 4]; 12],
        }
    }
}
#[derive(Debug, Default)]
pub(super) struct Weather {
    sky: Option<crate::native_day_night::Sky>,
    active: Option<Active>,
    allocations: u64,
    updates: u64,
    bindings: u64,
    retirements: u64,
}
impl Owner for Weather {
    fn configure(
        &mut self,
        _: &wgpu::Queue,
        snapshot: Option<&dyn crate::draw_source::DrawSource>,
    ) -> Result<(), String> {
        self.sky = crate::native_day_night::snapshot(snapshot.map(|s| s.header()))?;
        Ok(())
    }
    fn prepare<'a>(
        &'a mut self,
        input: &Input<'_, 'a>,
        draft: &mut super::frame::Draft<'a>,
    ) -> Result<(), String> {
        let state = self.sky.as_ref().and_then(|s| s.weather.as_ref());
        let access = Access {
            reads: vec!["transparent.color", "scene.depth"],
            writes: vec!["scene.color"],
        };
        let Some(state) = state else {
            if self.active.take().is_some() {
                self.retirements += 1;
            }
            draft.nodes.push(Node::Producer {
                access,
                commands: Box::new(super::day_sky::Unchanged),
            });
            return Ok(());
        };
        if self.active.is_none() {
            self.active = Some(Active::new(input.device, input.depth));
            self.allocations += 1;
            self.bindings += 1;
        }
        let active = self.active.as_mut().unwrap();
        if active.depth != *input.depth {
            active.binding = binding(input.device, &active.layout, &active.uniform, input.depth);
            active.depth = input.depth.clone();
            self.bindings += 1;
        }
        // Resource lifetime follows the selected component, not rain intensity.
        // Prepare once with the scene; a later rain onset must not compile pipelines.
        if state.rain <= 0.001 {
            draft.nodes.push(Node::Producer {
                access,
                commands: Box::new(super::day_sky::Unchanged),
            });
            return Ok(());
        }
        let inverse = glam::Mat4::from_cols_array_2d(&input.scene.view_projection).inverse();
        if !inverse.is_finite() {
            return Err("NATIVE_WEATHER_CAMERA_INVALID".into());
        }
        let mut rows = [[0.; 4]; 12];
        rows[..4].copy_from_slice(&input.scene.view_projection);
        rows[4..8].copy_from_slice(&inverse.to_cols_array_2d());
        rows[8] = input.scene.camera_position;
        rows[9..11].copy_from_slice(&state.uniform());
        let sky = self.sky.as_ref().unwrap();
        let illumination = (sky.zenith.iter().sum::<f32>() / 3. * 1.8).clamp(0.18, 1.);
        rows[11] = [
            0.65 * illumination,
            0.73 * illumination,
            0.80 * illumination,
            1.,
        ];
        if rows != active.last {
            input
                .queue
                .write_buffer(&active.uniform, 0, bytemuck::cast_slice(&rows));
            active.last = rows;
            self.updates += 1;
        }
        draft.nodes.push(Node::Color(Color {
            label: "weather-precipitation-pass",
            access,
            color: Attachment::Named("hdr.msaa"),
            depth: Attachment::Named("scene.depth"),
            resolve: Some(Attachment::Named("hdr.resolved")),
            load: true,
            read_only_depth: true,
            clear: None,
            samples: crate::SAMPLE_COUNT,
            scene: Scene::Request("main", None),
            depth_binding: None,
            matrix: input.scene.view_projection,
            draws: Draws::Procedural {
                pipeline: &active.rain,
                binding: &active.binding,
                vertices: 6,
                instances: state.drop_count,
            },
            fullscreen: Some((&active.contact, &active.binding)),
            sample_boundary: None,
        }));
        Ok(())
    }
    fn retire(&mut self, _: &wgpu::Queue, _: bool) {
        self.sky = None;
        if self.active.take().is_some() {
            self.retirements += 1;
        }
    }
    fn inventory<'a>(&'a self, out: &mut Inventory<'a>) -> Result<(), String> {
        let rain = self
            .sky
            .as_ref()
            .and_then(|s| s.weather.as_ref())
            .filter(|w| w.rain > 0.001);
        out.counter("weatherWork",&serde_json::json!({"active":self.active.is_some(),"raining":rain.is_some(),"allocations":self.allocations,"parameterUpdates":self.updates,"bindingCreations":self.bindings,"retirements":self.retirements,"uniformBytes":if self.active.is_some(){192}else{0},"dropInstances":if self.active.is_some(){rain.map_or(0,|w|w.drop_count)}else{0},"imageAllocations":0,"worldObjects":0}))
    }
}
