use crate::gpu_wgpu::drawing::TextureBinding;
use crate::native_environment::Binding;
use wgpu::util::DeviceExt;

#[cfg(test)]
#[test]
fn mobile_panorama_levels_charge_all_filtered_texels() {
    assert_eq!(dimensions([1024, 512]).unwrap(), (1024, 512, 11, 2_796_204));
    assert_eq!(dimensions([4096, 2048]).unwrap(), dimensions([1024, 512]).unwrap());
    assert_eq!(dimensions([17, 9]).unwrap(), (17, 9, 5, (153+32+8+2+1)*4));
    assert!(dimensions([8, 4]).is_err());
}

const FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rgba8UnormSrgb;

#[derive(Debug)]
struct Filtered {
    hash: String,
    view: wgpu::TextureView,
    width: u32,
    levels: u32,
    bytes: u64,
}

#[derive(Debug)]
pub(in crate::gpu_wgpu) struct Environment {
    filtered: Option<Filtered>,
    empty: wgpu::TextureView,
    sampler: wgpu::Sampler,
    uniform: wgpu::Buffer,
    parameters: [[f32; 4]; 2],
    filter: wgpu::RenderPipeline,
}

fn dimensions([w, h]: [u32; 2]) -> Result<(u32, u32, u32, u64), String> {
    if !(16..=4096).contains(&w) || !(8..=2048).contains(&h) {
        return Err("NATIVE_ENVIRONMENT_IMAGE_DIMENSIONS".into());
    }
    let divisor = w.div_ceil(1024).max(h.div_ceil(512));
    let w = w.div_ceil(divisor);
    let h = h.div_ceil(divisor);
    let levels = w.max(h).ilog2() + 1;
    let bytes = (0..levels)
        .map(|i| u64::from((w >> i).max(1)) * u64::from((h >> i).max(1)) * 4)
        .sum();
    Ok((w, h, levels, bytes))
}

impl Environment {
    pub fn new(device: &wgpu::Device, empty: &wgpu::TextureView) -> Self {
        let parameters = [[0.; 4]; 2];
        let uniform = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("mobile environment lighting"),
            contents: bytemuck::cast_slice(&parameters),
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        });
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("mobile environment longitude wrap"),
            address_mode_u: wgpu::AddressMode::Repeat,
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            mipmap_filter: wgpu::MipmapFilterMode::Linear,
            ..Default::default()
        });
        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("mobile environment filter"),
            source: wgpu::ShaderSource::Wgsl(include_str!("mobile-environment-filter.wgsl").into()),
        });
        let filter = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("mobile environment downsample"),
            layout: None,
            vertex: wgpu::VertexState {
                module: &shader,
                entry_point: Some("vs"),
                buffers: &[],
                compilation_options: Default::default(),
            },
            fragment: Some(wgpu::FragmentState {
                module: &shader,
                entry_point: Some("fs"),
                compilation_options: Default::default(),
                targets: &[Some(FORMAT.into())],
            }),
            primitive: Default::default(),
            depth_stencil: None,
            multisample: Default::default(),
            multiview_mask: None,
            cache: None,
        });
        Self {
            filtered: None,
            empty: empty.clone(),
            sampler,
            uniform,
            parameters,
            filter,
        }
    }
    pub fn layout() -> [wgpu::BindGroupLayoutEntry; 3] {
        let entry = |binding, ty| wgpu::BindGroupLayoutEntry {
            binding,
            visibility: wgpu::ShaderStages::FRAGMENT,
            ty,
            count: None,
        };
        [
            entry(
                9,
                wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: None,
                },
            ),
            entry(
                10,
                wgpu::BindingType::Texture {
                    view_dimension: wgpu::TextureViewDimension::D2,
                    multisampled: false,
                    sample_type: wgpu::TextureSampleType::Float { filterable: true },
                },
            ),
            entry(
                11,
                wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
            ),
        ]
    }
    pub fn entries(&self) -> [wgpu::BindGroupEntry<'_>; 3] {
        let view = self.filtered.as_ref().map_or(&self.empty, |f| &f.view);
        [
            wgpu::BindGroupEntry {
                binding: 9,
                resource: self.uniform.as_entire_binding(),
            },
            wgpu::BindGroupEntry {
                binding: 10,
                resource: wgpu::BindingResource::TextureView(view),
            },
            wgpu::BindGroupEntry {
                binding: 11,
                resource: wgpu::BindingResource::Sampler(&self.sampler),
            },
        ]
    }
    pub fn bytes(&self) -> u64 {
        self.filtered.as_ref().map_or(0, |f| f.bytes)
    }
    pub fn additional(&self, b: &Binding, size: [u32; 2]) -> Result<u64, String> {
        if self.filtered.as_ref().is_some_and(|f| f.hash == b.hash()) {
            Ok(0)
        } else {
            Ok(dimensions(size)?.3)
        }
    }
    pub fn prepare(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        source: Option<(&Binding, &TextureBinding)>,
    ) -> Result<bool, String> {
        let mut changed = false;
        let mut parameters = [[0.; 4]; 2];
        if let Some((binding, image)) = source {
            if self.additional(binding, image.dimensions)? != 0 {
                let (width, height, levels, bytes) = dimensions(image.dimensions)?;
                let texture = device.create_texture(&wgpu::TextureDescriptor {
                    label: Some("mobile filtered environment"),
                    size: wgpu::Extent3d {
                        width,
                        height,
                        depth_or_array_layers: 1,
                    },
                    mip_level_count: levels,
                    sample_count: 1,
                    dimension: wgpu::TextureDimension::D2,
                    format: FORMAT,
                    usage: wgpu::TextureUsages::TEXTURE_BINDING
                        | wgpu::TextureUsages::RENDER_ATTACHMENT,
                    view_formats: &[],
                });
                let mut encoder = device.create_command_encoder(&Default::default());
                let mut previous = image.view.clone();
                let layout = self.filter.get_bind_group_layout(0);
                for level in 0..levels {
                    let view = texture.create_view(&wgpu::TextureViewDescriptor {
                        base_mip_level: level,
                        mip_level_count: Some(1),
                        ..Default::default()
                    });
                    let group = device.create_bind_group(&wgpu::BindGroupDescriptor {
                        label: Some("mobile filter input"),
                        layout: &layout,
                        entries: &[
                            wgpu::BindGroupEntry {
                                binding: 0,
                                resource: wgpu::BindingResource::TextureView(&previous),
                            },
                            wgpu::BindGroupEntry {
                                binding: 1,
                                resource: wgpu::BindingResource::Sampler(&self.sampler),
                            },
                        ],
                    });
                    {
                        let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                            label: Some("mobile environment mip"),
                            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                                view: &view,
                                depth_slice: None,
                                resolve_target: None,
                                ops: wgpu::Operations {
                                    load: wgpu::LoadOp::Clear(wgpu::Color::BLACK),
                                    store: wgpu::StoreOp::Store,
                                },
                            })],
                            ..Default::default()
                        });
                        pass.set_pipeline(&self.filter);
                        pass.set_bind_group(0, &group, &[]);
                        pass.draw(0..3, 0..1);
                    }
                    previous = view;
                }
                queue.submit([encoder.finish()]);
                self.filtered = Some(Filtered {
                    hash: binding.hash().into(),
                    view: texture.create_view(&Default::default()),
                    width,
                    levels,
                    bytes,
                });
                changed = true;
            }
            let f = self.filtered.as_ref().unwrap();
            let yaw = binding.rotation_degrees.to_radians();
            parameters = [
                [
                    binding.tint[0],
                    binding.tint[1],
                    binding.tint[2],
                    binding.intensity,
                ],
                [yaw.cos(), yaw.sin(), f.width as f32, (f.levels - 1) as f32],
            ];
        } else if self.filtered.take().is_some() {
            changed = true;
        }
        if parameters != self.parameters {
            queue.write_buffer(&self.uniform, 0, bytemuck::cast_slice(&parameters));
            self.parameters = parameters;
        }
        Ok(changed)
    }
}
