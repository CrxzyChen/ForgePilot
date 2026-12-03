use crate::gpu_wgpu::drawing::Scene3DUniform;
use wgpu::util::DeviceExt;

const SKY: &str = concat!(include_str!("mobile-sky-corners.wgsl"), include_str!("sky-radiance.wgsl"), "\n", include_str!("mobile-climate.wgsl"));
macro_rules! sea_source { ($reflection:expr) => { concat!(include_str!("../../scene-uniform.wgsl"), "\n",
    include_str!("mobile-sky-corners.wgsl"), include_str!("sky-radiance.wgsl"), "\n", include_str!("mobile-climate.wgsl"), "\n",
    include_str!("../../swell-packet.wgsl"), "\n", include_str!("mobile-ocean.wgsl"),"\n",$reflection) }; }
pub(super) const SEA_COMMON:&str=sea_source!("");
pub(super) const SEA:&str=sea_source!("fn water_reflection(world:vec3<f32>,n:vec3<f32>,dir:vec3<f32>,range:f32,roughness:f32)->vec3<f32>{return water_sky(dir,roughness);}");
pub(super) const MESH_SKY: &str = SKY;
type Rows = [[f32; 4]; 12];

// Each texel holds the original WGSL hash of all four corners. Rgba32Float and
// textureLoad preserve every one of the 24 random bits, including at the border.
pub(super) fn sky_cells(device: &wgpu::Device, queue: &wgpu::Queue) -> wgpu::TextureView {
    const SIDE: u32 = 128;
    let hash = |x: i32, y: i32| {
        let h = (x as u32).wrapping_mul(0x9e3779b9)
            .wrapping_add((y as u32).wrapping_mul(0x85ebca6b)).wrapping_add(0x165667b1);
        let h = (h ^ (h >> 16)).wrapping_mul(0x7feb352d);
        let h = (h ^ (h >> 15)).wrapping_mul(0x846ca68b);
        (((h ^ (h >> 16)) >> 8) as f32) * (1. / 16777216.)
    };
    let half = SIDE as i32 / 2;
    let mut cells = Vec::with_capacity((SIDE * SIDE) as usize);
    for y in -half..half {
        for x in -half..half {
            cells.push([hash(x,y), hash(x+1,y), hash(x,y+1), hash(x+1,y+1)]);
        }
    }
    device.create_texture_with_data(queue, &wgpu::TextureDescriptor {
        label:Some("exact cloud noise corners"), size:wgpu::Extent3d {width:SIDE,height:SIDE,depth_or_array_layers:1},
        mip_level_count:1, sample_count:1, dimension:wgpu::TextureDimension::D2,
        format:wgpu::TextureFormat::Rgba32Float, usage:wgpu::TextureUsages::TEXTURE_BINDING, view_formats:&[],
    },wgpu::util::TextureDataOrder::LayerMajor, bytemuck::cast_slice(&cells)).create_view(&Default::default())
}

#[cfg(test)]
#[test]
#[ignore = "requires a GPU device for exact weather lookup readback"]
fn cloud_cells_match_shader_hash_inside_and_across_cache_edges() {
    let instance=wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle());
    let adapter=pollster::block_on(instance.request_adapter(&Default::default())).unwrap();
    let (device,queue)=pollster::block_on(adapter.request_device(&Default::default())).unwrap();
    let cells=sky_cells(&device,&queue);
    let shader=device.create_shader_module(wgpu::ShaderModuleDescriptor {label:Some("cloud lookup parity"),source:wgpu::ShaderSource::Wgsl(concat!(
        include_str!("mobile-sky-corners.wgsl"),include_str!("sky-radiance.wgsl"), r#"
        @group(0) @binding(0) var<storage,read_write> mismatch:atomic<u32>;
        @compute @workgroup_size(8,8) fn verify(@builtin(global_invocation_id) id:vec3<u32>) {
            let i=vec2<i32>(id.xy)-68;
            let expected=vec4(sky_hash(i),sky_hash(i+vec2<i32>(1,0)),sky_hash(i+vec2<i32>(0,1)),sky_hash(i+1));
            if any(sky_corners(i)!=expected) {atomicAdd(&mismatch,1u);}
        }"#).into())});
    let pipeline=device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
        label:None,layout:None,module:&shader,entry_point:Some("verify"),compilation_options:Default::default(),cache:None
    });
    let result=device.create_buffer(&wgpu::BufferDescriptor {label:None,size:4,
        usage:wgpu::BufferUsages::STORAGE|wgpu::BufferUsages::COPY_SRC,mapped_at_creation:false});
    let read=device.create_buffer(&wgpu::BufferDescriptor {label:None,size:4,
        usage:wgpu::BufferUsages::COPY_DST|wgpu::BufferUsages::MAP_READ,mapped_at_creation:false});
    let group=device.create_bind_group(&wgpu::BindGroupDescriptor {label:None,layout:&pipeline.get_bind_group_layout(0),entries:&[
        wgpu::BindGroupEntry{binding:0,resource:result.as_entire_binding()},
        wgpu::BindGroupEntry{binding:8,resource:wgpu::BindingResource::TextureView(&cells)}]});
    let mut encoder=device.create_command_encoder(&Default::default());
    {let mut pass=encoder.begin_compute_pass(&Default::default());pass.set_pipeline(&pipeline);pass.set_bind_group(0,&group,&[]);pass.dispatch_workgroups(17,17,1);}
    encoder.copy_buffer_to_buffer(&result,0,&read,0,4);queue.submit([encoder.finish()]);
    let (tx,rx)=std::sync::mpsc::channel();read.slice(..).map_async(wgpu::MapMode::Read,move |r|tx.send(r).unwrap());
    device.poll(wgpu::PollType::wait_indefinitely()).unwrap();rx.recv().unwrap().unwrap();
    assert_eq!(&*read.slice(..).get_mapped_range().unwrap(), &[0;4]);
}

#[cfg(test)]
#[test]
fn mobile_weather_modules_need_no_optional_shader_capabilities() {
    use wgpu::naga::{front::wgsl, valid::{Capabilities, ValidationFlags, Validator}};
    for source in [SKY, SEA, include_str!("rain-drops.wgsl")] {
        let module = wgsl::parse_str(source).unwrap();
        Validator::new(ValidationFlags::all(), Capabilities::empty()).validate(&module).unwrap();
    }
}

pub(super) fn uniform(device: &wgpu::Device, label: &str) -> wgpu::Buffer {
    device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
        label: Some(label), contents: bytemuck::cast_slice(&[[0.0f32; 4]; 12]),
        usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
    })
}

#[derive(Debug)]
pub(super) struct Climate {
    horizon: wgpu::RenderPipeline,
    rain: wgpu::RenderPipeline,
    rain_group: wgpu::BindGroup,
    rain_buffer: wgpu::Buffer,
    last_sky: Rows,
    last_rain: Rows,
    pub sky: Option<crate::native_day_night::Sky>,
    drops: u32,
}

impl Climate {
    pub fn new(device: &wgpu::Device, format: wgpu::TextureFormat, scene_layout: &wgpu::BindGroupLayout) -> Self {
        let rain_buffer = uniform(device, "mobile precipitation");
        let rain_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("mobile rain camera"), entries: &[wgpu::BindGroupLayoutEntry {
                binding: 0, visibility: wgpu::ShaderStages::VERTEX_FRAGMENT,
                ty: wgpu::BindingType::Buffer { ty: wgpu::BufferBindingType::Uniform, has_dynamic_offset: false, min_binding_size: None }, count: None,
            }],
        });
        let rain_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("mobile rain"), layout: &rain_layout,
            entries: &[wgpu::BindGroupEntry { binding: 0, resource: rain_buffer.as_entire_binding() }],
        });
        let make = |source: &str, layout, vertex, fragment, blend| {
            let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor { label: Some(vertex), source: wgpu::ShaderSource::Wgsl(source.into()) });
            let layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
                label: Some(vertex), bind_group_layouts: &[Some(layout)], immediate_size: 0,
            });
            device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                label: Some(vertex), layout: Some(&layout),
                vertex: wgpu::VertexState { module: &shader, entry_point: Some(vertex), buffers: &[], compilation_options: Default::default() },
                fragment: Some(wgpu::FragmentState { module: &shader, entry_point: Some(fragment), compilation_options: Default::default(),
                    targets: &[Some(wgpu::ColorTargetState { format, blend, write_mask: wgpu::ColorWrites::ALL })] }),
                primitive: Default::default(), depth_stencil: Some(wgpu::DepthStencilState {
                    format: wgpu::TextureFormat::Depth32Float, depth_write_enabled: Some(false), depth_compare: Some(wgpu::CompareFunction::LessEqual),
                    stencil: Default::default(), bias: Default::default(),
                }),
                multisample: wgpu::MultisampleState { count: crate::SAMPLE_COUNT, ..Default::default() }, multiview_mask: None, cache: None,
            })
        };
        Self { horizon: make(SKY, scene_layout, "horizon_vertex", "horizon_fragment", None),
            rain: make(include_str!("rain-drops.wgsl"), &rain_layout, "rain_vertex", "rain_fragment", Some(wgpu::BlendState::ALPHA_BLENDING)),
            rain_group, rain_buffer, last_sky: [[0.;4];12], last_rain: [[0.;4];12], sky: None, drops: 0 }
    }
    pub fn prepare(&mut self, queue: &wgpu::Queue, sky_buffer: &wgpu::Buffer, scene: Scene3DUniform, seconds:f32) -> Result<(),String> {
        let mut sky_rows = [[0.;4];12];
        self.drops = 0;
        if let Some(sky) = &self.sky {
            sky_rows[..4].copy_from_slice(&super::day_sky::ray_basis(scene.view_projection)?);
            sky_rows[4..].copy_from_slice(&sky.uniform());
            // Rain has its own uniform. On mobile this spare lane carries continuous sea time.
            sky_rows[10][3]=seconds;
            sky_rows[11][3]=seconds.rem_euclid(600.)*std::f32::consts::TAU/600.;
            if let Some(weather) = sky.weather.as_ref().filter(|s| s.rain > 0.001) {
                let mut rain = [[0.;4];12];
                rain[..4].copy_from_slice(&scene.view_projection);
                rain[4..8].copy_from_slice(&glam::Mat4::from_cols_array_2d(&scene.view_projection).inverse().to_cols_array_2d());
                rain[8] = scene.camera_position;
                rain[9..11].copy_from_slice(&weather.uniform());
                let light = (sky.zenith.iter().sum::<f32>() * 0.6).clamp(0.18,1.);
                rain[11] = [0.65*light,0.73*light,0.81*light,1.];
                if rain != self.last_rain { queue.write_buffer(&self.rain_buffer,0,bytemuck::cast_slice(&rain)); self.last_rain = rain; }
                self.drops = weather.drop_count;
            }
        }
        if sky_rows != self.last_sky { queue.write_buffer(sky_buffer,0,bytemuck::cast_slice(&sky_rows)); self.last_sky = sky_rows; }
        Ok(())
    }
    pub fn background(&self, pass: &mut wgpu::RenderPass<'_>, scene: &wgpu::BindGroup) {
        if self.sky.is_some() { pass.set_pipeline(&self.horizon); pass.set_bind_group(0,scene,&[]); pass.draw(0..3,0..1); }
    }
    pub fn precipitation(&self, pass: &mut wgpu::RenderPass<'_>) {
        if self.drops > 0 { pass.set_pipeline(&self.rain); pass.set_bind_group(0,&self.rain_group,&[]); pass.draw(0..6,0..self.drops); }
    }
}
