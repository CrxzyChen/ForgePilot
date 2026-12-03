use super::Bindings;
use wgpu::util::DeviceExt;

#[test]
#[ignore = "local GPU; pipeline/layout/group changes and external pass state invalidation"]
fn exact_pass_state_matches_explicit_binding_pixels() {
    let renderer = pollster::block_on(crate::Renderer::offscreen(32, 32)).unwrap();
    let device = &renderer.graphics.device;
    let queue = &renderer.graphics.queue;
    let layout = |count| {
        device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: None,
            entries: &(0..count)
                .map(|binding| wgpu::BindGroupLayoutEntry {
                    binding,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Uniform,
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                    count: None,
                })
                .collect::<Vec<_>>(),
        })
    };
    let a = layout(1);
    let b = layout(2);
    let buffer = |color: [f32; 4]| {
        device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: None,
            contents: bytemuck::bytes_of(&color),
            usage: wgpu::BufferUsages::UNIFORM,
        })
    };
    let red = buffer([1., 0., 0., 1.]);
    let green = buffer([0., 1., 0., 1.]);
    let blue = buffer([0., 0., 1., 1.]);
    let tint = buffer([1., 1., 1., 1.]);
    let group = |layout: &wgpu::BindGroupLayout, buffers: &[&wgpu::Buffer]| {
        device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: None,
            layout,
            entries: &buffers
                .iter()
                .enumerate()
                .map(|(i, b)| wgpu::BindGroupEntry {
                    binding: i as u32,
                    resource: b.as_entire_binding(),
                })
                .collect::<Vec<_>>(),
        })
    };
    let red_group = group(&a, &[&red]);
    let green_group = group(&a, &[&green]);
    let blue_group = group(&b, &[&blue, &tint]);
    let shader = "@group(0) @binding(0) var<uniform> color: vec4f;\n\
        @vertex fn vs(@builtin(vertex_index) i:u32)->@builtin(position) vec4f {\n\
        let p=array<vec2f,3>(vec2f(-1.,-1.),vec2f(3.,-1.),vec2f(-1.,3.));return vec4f(p[i],0.,1.);}\n\
        @fragment fn fs()->@location(0) vec4f { return color; }";
    let pipeline = |layout: &wgpu::BindGroupLayout, source: String| {
        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: None,
            source: wgpu::ShaderSource::Wgsl(source.into()),
        });
        let layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: None,
            bind_group_layouts: &[Some(layout)],
            immediate_size: 0,
        });
        device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: None,
            layout: Some(&layout),
            vertex: wgpu::VertexState {
                module: &shader,
                entry_point: Some("vs"),
                buffers: &[],
                compilation_options: Default::default(),
            },
            fragment: Some(wgpu::FragmentState {
                module: &shader,
                entry_point: Some("fs"),
                targets: &[Some(wgpu::ColorTargetState {
                    format: wgpu::TextureFormat::Rgba8Unorm,
                    blend: None,
                    write_mask: wgpu::ColorWrites::ALL,
                })],
                compilation_options: Default::default(),
            }),
            primitive: Default::default(),
            depth_stencil: None,
            multisample: Default::default(),
            multiview_mask: None,
            cache: None,
        })
    };
    let pa = pipeline(&a, shader.into());
    let pb = pipeline(
        &b,
        format!(
            "@group(0) @binding(1) var<uniform> tint: vec4f;\n{}",
            shader.replace("return color;", "return color * tint;")
        ),
    );
    let render = |cached: bool| {
        let texture = device.create_texture(&wgpu::TextureDescriptor {
            label: None,
            size: wgpu::Extent3d {
                width: 7,
                height: 1,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba8Unorm,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
            view_formats: &[],
        });
        let view = texture.create_view(&Default::default());
        let mut encoder = device.create_command_encoder(&Default::default());
        {
            let attachments = [Some(wgpu::RenderPassColorAttachment {
                view: &view,
                depth_slice: None,
                resolve_target: None,
                ops: wgpu::Operations {
                    load: wgpu::LoadOp::Clear(wgpu::Color::BLACK),
                    store: wgpu::StoreOp::Store,
                },
            })];
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: None,
                color_attachments: &attachments,
                depth_stencil_attachment: None,
                timestamp_writes: None,
                occlusion_query_set: None,
                multiview_mask: None,
            });
            let mut state = Bindings::default();
            for (i, (pipeline, group)) in [
                (&pa, &red_group),
                (&pa, &red_group),
                (&pa, &green_group),
                (&pb, &blue_group),
                (&pa, &red_group),
                (&pa, &red_group),
                (&pa, &green_group),
            ]
            .into_iter()
            .enumerate()
            {
                if i == 5 {
                    pass.set_pipeline(&pa);
                    pass.set_bind_group(0, &green_group, &[]);
                    state.clear();
                }
                if cached {
                    state.pipeline(&mut pass, pipeline);
                    state.group(&mut pass, 0, group);
                } else {
                    pass.set_pipeline(pipeline);
                    pass.set_bind_group(0, group, &[]);
                }
                pass.set_viewport(i as f32, 0., 1., 1., 0., 1.);
                pass.draw(0..3, 0..1);
            }
        }
        let output = device.create_buffer(&wgpu::BufferDescriptor {
            label: None,
            size: 256,
            usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
            mapped_at_creation: false,
        });
        encoder.copy_texture_to_buffer(
            wgpu::TexelCopyTextureInfo {
                texture: &texture,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            wgpu::TexelCopyBufferInfo {
                buffer: &output,
                layout: wgpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(256),
                    rows_per_image: Some(1),
                },
            },
            wgpu::Extent3d {
                width: 7,
                height: 1,
                depth_or_array_layers: 1,
            },
        );
        queue.submit([encoder.finish()]);
        let (tx, rx) = std::sync::mpsc::channel();
        output.slice(..).map_async(wgpu::MapMode::Read, move |v| {
            tx.send(v).unwrap();
        });
        device
            .poll(wgpu::PollType::Wait {
                submission_index: None,
                timeout: Some(std::time::Duration::from_secs(10)),
            })
            .unwrap();
        rx.recv().unwrap().unwrap();
        let bytes = output.slice(..).get_mapped_range().unwrap()[..28].to_vec();
        output.unmap();
        bytes
    };
    let expected = vec![
        255, 0, 0, 255, 255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 0, 0, 255, 255, 0, 0,
        255, 0, 255, 0, 255,
    ];
    assert_eq!(render(false), expected);
    assert_eq!(render(true), expected);
    assert_eq!(render(true), expected);
}
