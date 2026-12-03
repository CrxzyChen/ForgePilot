//! One versioned IBL producer. GPU baking is submitted with the scene; no waits.
use crate::{gpu_wgpu::drawing::TextureBinding, native_environment::Binding};
use wgpu::util::DeviceExt;
#[cfg(test)]
#[path = "day_sky_tests.rs"]
mod day_tests;
#[cfg(test)]
#[path = "environment_tests.rs"]
mod tests;
const FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rgba16Float;
#[derive(Debug)]
struct Cube {
    texture: wgpu::Texture,
    view: wgpu::TextureView,
}
impl Cube {
    fn new(device: &wgpu::Device, size: u32, mips: u32) -> Self {
        let texture = texture(device, size, mips, 6);
        let view = texture.create_view(&wgpu::TextureViewDescriptor {
            dimension: Some(wgpu::TextureViewDimension::Cube),
            ..Default::default()
        });
        Self { texture, view }
    }
}
fn texture(device: &wgpu::Device, size: u32, mips: u32, layers: u32) -> wgpu::Texture {
    device.create_texture(&wgpu::TextureDescriptor {
        label: Some("environment-derived"),
        size: wgpu::Extent3d {
            width: size,
            height: size,
            depth_or_array_layers: layers,
        },
        mip_level_count: mips,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: FORMAT,
        usage: wgpu::TextureUsages::TEXTURE_BINDING
            | wgpu::TextureUsages::STORAGE_BINDING
            | wgpu::TextureUsages::COPY_SRC,
        view_formats: &[],
    })
}
#[derive(Debug)]
struct Job {
    binding: wgpu::BindGroup,
    size: u32,
    layers: u32,
}
#[derive(Debug)]
struct Active {
    key: String,
    diffuse: Cube,
    diffuse_submitted: bool,
    atlas_generation: u64,
    jobs: Vec<Job>,
    includes_lut: bool,
}
#[derive(Debug, Default, serde::Serialize)]
pub struct Work {
    pub bakes: u64,
    pub brdf_bakes: u64,
    pub dispatches: u64,
    pub cache_hits: u64,
    pub parameter_updates: u64,
    pub retirements: u64,
}
#[derive(Debug)]
pub(super) struct Environment {
    active: Option<Active>,
    generation: u64,
    black: Cube,
    pub(super) specular: super::specular::Specular,
    brdf: wgpu::Texture,
    brdf_view: wgpu::TextureView,
    sampler: wgpu::Sampler,
    source_sampler: wgpu::Sampler,
    uniform: wgpu::Buffer,
    parameters: [[f32; 4]; 10],
    day: Option<crate::native_day_night::Sky>,
    sky: Option<super::day_sky::SkyPass>,
    sky_retirements: u64,
    layout: wgpu::BindGroupLayout,
    pipeline: wgpu::ComputePipeline,
    lut_ready: bool,
    work: Work,
}
pub(super) fn layout_entries() -> [wgpu::BindGroupLayoutEntry; 5] {
    std::array::from_fn(|i| wgpu::BindGroupLayoutEntry {
        binding: 9 + i as u32,
        visibility: if i == 0 {
            wgpu::ShaderStages::VERTEX_FRAGMENT
        } else {
            wgpu::ShaderStages::FRAGMENT
        },
        count: None,
        ty: match i {
            0 => wgpu::BindingType::Buffer {
                ty: wgpu::BufferBindingType::Uniform,
                has_dynamic_offset: false,
                min_binding_size: None,
            },
            4 => wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
            _ => wgpu::BindingType::Texture {
                sample_type: wgpu::TextureSampleType::Float { filterable: true },
                view_dimension: if i == 3 {
                    wgpu::TextureViewDimension::D2
                } else if i == 2 {
                    wgpu::TextureViewDimension::CubeArray
                } else {
                    wgpu::TextureViewDimension::Cube
                },
                multisampled: false,
            },
        },
    })
}
impl Environment {
    pub fn new(device: &wgpu::Device) -> Self {
        let black = Cube::new(device, 1, 1);
        let brdf = texture(device, 64, 1, 1);
        let brdf_view = brdf.create_view(&Default::default());
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("environment-filter"),
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            mipmap_filter: wgpu::MipmapFilterMode::Linear,
            ..Default::default()
        });
        let source_sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("environment-longitude-wrap"),
            address_mode_u: wgpu::AddressMode::Repeat,
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            ..Default::default()
        });
        let parameters = [[0.; 4]; 10];
        let uniform = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("environment-settings"),
            contents: bytemuck::cast_slice(&parameters),
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        });
        let layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("environment-bake"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: true },
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 1,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 2,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::StorageTexture {
                        access: wgpu::StorageTextureAccess::WriteOnly,
                        format: FORMAT,
                        view_dimension: wgpu::TextureViewDimension::D2Array,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 3,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Uniform,
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                    count: None,
                },
            ],
        });
        let pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("environment-bake"),
            bind_group_layouts: &[Some(&layout)],
            immediate_size: 0,
        });
        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("environment-bake"),
            source: wgpu::ShaderSource::Wgsl(
                concat!(
                    include_str!("environment-prefilter-common.wgsl"),
                    "\n",
                    include_str!("environment-bake.wgsl")
                )
                .into(),
            ),
        });
        let pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("environment-bake"),
            layout: Some(&pl),
            module: &shader,
            entry_point: Some("main"),
            compilation_options: Default::default(),
            cache: None,
        });
        Self {
            active: None,
            generation: 0,
            black,
            specular: super::specular::Specular::new(device),
            brdf,
            brdf_view,
            sampler,
            source_sampler,
            uniform,
            parameters,
            day: None,
            sky: None,
            sky_retirements: 0,
            layout,
            pipeline,
            lut_ready: false,
            work: Work::default(),
        }
    }
    fn job(
        &self,
        device: &wgpu::Device,
        source: &TextureBinding,
        target: &wgpu::Texture,
        mode: u32,
        mip: u32,
        rough: f32,
    ) -> Job {
        let size = (target.width() >> mip).max(1);
        let layers = if mode == 2 { 1 } else { 6 };
        let params = [mode, size, rough.to_bits(), 128];
        let buffer = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("environment-bake-parameters"),
            contents: bytemuck::cast_slice(&params),
            usage: wgpu::BufferUsages::UNIFORM,
        });
        let view = target.create_view(&wgpu::TextureViewDescriptor {
            dimension: Some(wgpu::TextureViewDimension::D2Array),
            base_mip_level: mip,
            mip_level_count: Some(1),
            array_layer_count: Some(layers),
            ..Default::default()
        });
        let binding = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("environment-bake-input"),
            layout: &self.layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(&source.view),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::Sampler(&self.source_sampler),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: wgpu::BindingResource::TextureView(&view),
                },
                wgpu::BindGroupEntry {
                    binding: 3,
                    resource: buffer.as_entire_binding(),
                },
            ],
        });
        Job {
            binding,
            size,
            layers,
        }
    }
    pub fn prepare(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        binding: Option<&Binding>,
        resources: &crate::render_resources::RenderResources,
    ) -> Result<bool, String> {
        if self.day.is_some() && binding.is_some() {
            return Err("NATIVE_DAY_NIGHT_ENVIRONMENT_CONFLICT".into());
        }
        let mut parameters = [[0.; 4]; 10];
        if let Some(b) = binding {
            let angle = b.rotation_degrees.to_radians();
            parameters[0] = [b.tint[0], b.tint[1], b.tint[2], b.intensity];
            parameters[1] = [angle.cos(), angle.sin(), 1., 6.];
        }
        if let Some(day) = &self.day {
            parameters[0] = [1., 1., 1., day.environment_intensity];
            parameters[1] = [1., 0., 1., 6.];
            parameters[2..].copy_from_slice(&day.uniform());
        }
        if self.parameters != parameters {
            queue.write_buffer(&self.uniform, 0, bytemuck::cast_slice(&parameters));
            self.parameters = parameters;
            self.work.parameter_updates += 1;
        }
        let Some(b) = binding else {
            let changed = self.active.take().is_some();
            if changed {
                self.work.retirements += 1;
                self.generation += 1;
            }
            return Ok(changed);
        };
        let key = b.key();
        if self
            .active
            .as_ref()
            .is_some_and(|a| a.key == key && a.atlas_generation == self.specular.generation())
        {
            self.work.cache_hits += 1;
            return Ok(false);
        }
        let source = resources
            .gpu
            .texture_cache
            .get(&key)
            .ok_or("NATIVE_ENVIRONMENT_SOURCE_NOT_READY")?;
        let [w, h] = source.dimensions;
        if !(16..=4096).contains(&w) || !(8..=2048).contains(&h) {
            return Err("NATIVE_ENVIRONMENT_IMAGE_DIMENSIONS".into());
        }
        let specular = self.specular.texture().ok_or("SPECULAR_ATLAS_NOT_READY")?;
        let mut jobs = Vec::new();
        let (diffuse, diffuse_submitted) = if self.active.as_ref().is_some_and(|a| a.key == key) {
            let previous = self.active.take().unwrap();
            // Replacing an atlas does not imply that an abandoned frame's
            // diffuse bake ran. Reschedule it until an actual queue submission.
            if !previous.diffuse_submitted {
                jobs.push(self.job(device, source, &previous.diffuse.texture, 1, 0, 1.));
            }
            (previous.diffuse, previous.diffuse_submitted)
        } else {
            let diffuse = Cube::new(device, 16, 1);
            jobs.push(self.job(device, source, &diffuse.texture, 1, 0, 1.));
            (diffuse, false)
        };
        for mip in 0..7 {
            jobs.push(self.job(device, source, specular, 0, mip, mip as f32 / 6.));
        }
        if !self.lut_ready {
            jobs.push(self.job(device, source, &self.brdf, 2, 0, 0.));
        }
        if self.active.is_some() {
            self.work.retirements += 1;
        }
        self.generation += 1;
        self.active = Some(Active {
            key,
            diffuse,
            diffuse_submitted,
            atlas_generation: self.specular.generation(),
            jobs,
            includes_lut: !self.lut_ready,
        });
        Ok(true)
    }
    pub fn entries(&self) -> [wgpu::BindGroupEntry<'_>; 6] {
        let diffuse = self
            .active
            .as_ref()
            .map_or(&self.black.view, |a| &a.diffuse.view);
        let specular = self.specular.view();
        [
            wgpu::BindGroupEntry {
                binding: 9,
                resource: self.uniform.as_entire_binding(),
            },
            wgpu::BindGroupEntry {
                binding: 10,
                resource: wgpu::BindingResource::TextureView(diffuse),
            },
            wgpu::BindGroupEntry {
                binding: 11,
                resource: wgpu::BindingResource::TextureView(specular),
            },
            wgpu::BindGroupEntry {
                binding: 12,
                resource: wgpu::BindingResource::TextureView(&self.brdf_view),
            },
            wgpu::BindGroupEntry {
                binding: 13,
                resource: wgpu::BindingResource::Sampler(&self.sampler),
            },
            wgpu::BindGroupEntry {
                binding: 22,
                resource: self.specular.uniform().as_entire_binding(),
            },
        ]
    }
    pub fn encode(&self, encoder: &mut wgpu::CommandEncoder) {
        if let Some(a) = &self.active {
            for job in &a.jobs {
                let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                    label: Some("environment-prefilter"),
                    timestamp_writes: None,
                });
                pass.set_pipeline(&self.pipeline);
                pass.set_bind_group(0, &job.binding, &[]);
                pass.dispatch_workgroups(job.size.div_ceil(8), job.size.div_ceil(8), job.layers);
            }
        }
    }
}

impl super::bindings::Source for Environment {
    fn identity(&self) -> (&'static str, super::bindings::Revision) {
        (
            "environment",
            super::bindings::Revision::Pair(self.generation, self.specular.generation()),
        )
    }
    fn entries<'a>(&'a self, _: &str, out: &mut Vec<wgpu::BindGroupEntry<'a>>) {
        out.extend(self.entries());
    }
    fn reads(&self, _: super::bindings::Usage) -> &'static [&'static str] {
        &["environment"]
    }
}
impl super::frame::Producer for &Environment {
    fn encode(&self, c: &mut super::frame::Commands<'_>) -> Result<(), String> {
        Environment::encode(self, c.encoder);
        Ok(())
    }
}
impl super::owners::Owner for Environment {
    fn layouts<'a>(&'a self, out: &mut super::owners::Layouts<'a>) -> Result<(), String> {
        out.scene.extend(layout_entries());
        out.scene.push(super::specular::layout_entry());
        Ok(())
    }
    fn prepare<'a>(
        &'a mut self,
        input: &super::owners::Input<'_, 'a>,
        draft: &mut super::frame::Draft<'a>,
    ) -> Result<(), String> {
        self.prepare(
            input.device,
            input.queue,
            input.draw.environment,
            input.draw.resources,
        )?;
        if let Some(day) = &self.day {
            let sky = self
                .sky
                .get_or_insert_with(|| super::day_sky::SkyPass::new(input.device));
            sky.prepare(input.queue, day, input.scene)?;
        } else if self.sky.take().is_some() {
            self.sky_retirements += 1;
        }
        if let Some(sky) = &self.sky {
            draft.nodes.push(sky.node());
        } else {
            draft.nodes.push(super::frame::Node::Producer {
                access: super::plan::Access {
                    reads: vec!["geometry.color"],
                    writes: vec!["opaque.color"],
                },
                commands: Box::new(super::day_sky::Unchanged),
            });
        }
        draft.source(self)?;
        draft.nodes.push(super::frame::Node::Producer {
            access: super::plan::Access {
                reads: vec![],
                writes: vec!["environment"],
            },
            commands: Box::new(&*self),
        });
        Ok(())
    }
    fn configure(
        &mut self,
        _: &wgpu::Queue,
        snapshot: Option<&dyn crate::draw_source::DrawSource>,
    ) -> Result<(), String> {
        self.day = crate::native_day_night::snapshot(snapshot.map(|s| s.header()))?;
        Ok(())
    }
    fn submitted(&mut self) {
        if let Some(a) = &mut self.active {
            if !a.jobs.is_empty() {
                self.work.bakes += 1;
                self.work.dispatches += a.jobs.len() as u64;
                if a.includes_lut {
                    self.lut_ready = true;
                    self.work.brdf_bakes += 1;
                }
                a.diffuse_submitted = true;
                a.jobs.clear();
            }
        }
    }
    fn retire(&mut self, queue: &wgpu::Queue, alive: bool) {
        self.specular.retire(queue, alive);
        self.day = None;
        if self.sky.take().is_some() {
            self.sky_retirements += 1;
        }
        if self.active.take().is_some() {
            self.work.retirements += 1;
        }
        self.generation += 1;
        self.parameters = [[0.; 4]; 10];
        if alive {
            queue.write_buffer(&self.uniform, 0, bytemuck::cast_slice(&self.parameters));
        }
    }
    fn inventory<'a>(&'a self, out: &mut super::owners::Inventory<'a>) -> Result<(), String> {
        out.texture("environment-black", &self.black.texture, false)?;
        out.texture("environment-brdf", &self.brdf, false)?;
        if let Some(a) = &self.active {
            out.texture("environment-diffuse", &a.diffuse.texture, false)?;
        }
        out.counter("dayNightWork", &serde_json::json!({"active":self.sky.is_some(),"parameterUpdates":self.sky.as_ref().map_or(0,|s|s.updates),"retirements":self.sky_retirements,"skyUniformBytes":if self.sky.is_some(){192}else{0},"cubeBakesPerTick":0}))?;
        self.specular.inventory(out)?;
        out.counter("environmentWork", &self.work)
    }
}
