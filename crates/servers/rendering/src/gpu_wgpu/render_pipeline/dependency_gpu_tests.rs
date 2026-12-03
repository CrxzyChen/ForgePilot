use super::{
    super::plan::{Access, Execution, Step, compile},
    Targets,
};

#[test]
#[ignore = "actual GPU; explicit artifact root"]
fn raster_compute_output_copy_and_target_validation() {
    let root = std::path::PathBuf::from(std::env::var_os("AIGAME_DEPENDENCY_EVIDENCE").unwrap());
    std::fs::create_dir_all(&root).unwrap();
    let r = pollster::block_on(crate::Renderer::offscreen(4, 4)).unwrap();
    let device = &r.graphics.device;
    let texture = |label| {
        device.create_texture(&wgpu::TextureDescriptor {
            label: Some(label),
            size: wgpu::Extent3d {
                width: 4,
                height: 4,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba8Unorm,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT
                | wgpu::TextureUsages::TEXTURE_BINDING
                | wgpu::TextureUsages::STORAGE_BINDING
                | wgpu::TextureUsages::COPY_SRC,
            view_formats: &[],
        })
    };
    let input = texture("dependency-input");
    let processed = texture("dependency-compute");
    let output = texture("dependency-output");
    let views = [
        input.create_view(&Default::default()),
        processed.create_view(&Default::default()),
        output.create_view(&Default::default()),
    ];
    let mut targets = Targets::default();
    targets.export("source", &views[0]).unwrap();
    assert!(
        targets
            .export("source", &views[1])
            .unwrap_err()
            .contains("TARGET_DUPLICATE")
    );
    assert!(
        targets
            .get("missing")
            .unwrap_err()
            .contains("TARGET_MISSING")
    );
    assert_eq!(targets.get("source").unwrap(), &views[0]);
    for i in 1..32 {
        targets
            .export(
                Box::leak(format!("neutral-{i}").into_boxed_str()),
                &views[0],
            )
            .unwrap();
    }
    assert!(
        targets
            .export("overflow", &views[0])
            .unwrap_err()
            .contains("TARGET_CAPACITY")
    );
    let shader=device.create_shader_module(wgpu::ShaderModuleDescriptor{label:Some("dependency-neutral"),source:wgpu::ShaderSource::Wgsl(r#"
@group(0) @binding(0) var source: texture_2d<f32>;
@group(0) @binding(1) var destination: texture_storage_2d<rgba8unorm, write>;
@compute @workgroup_size(1) fn cs(@builtin(global_invocation_id) p:vec3u) {
    let c=textureLoad(source,vec2i(p.xy),0);textureStore(destination,vec2i(p.xy),vec4f(vec3f(1)-c.rgb,1));
}
@vertex fn vs(@builtin(vertex_index) i:u32)->@builtin(position) vec4f {
    let p=array<vec2f,3>(vec2f(-1,-1),vec2f(3,-1),vec2f(-1,3));return vec4f(p[i],0,1);
}
@fragment fn fs(@builtin(position) p:vec4f)->@location(0) vec4f {return textureLoad(source,vec2i(p.xy),0);}
"#.into())});
    let compute = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
        label: Some("dependency-compute"),
        layout: None,
        module: &shader,
        entry_point: Some("cs"),
        compilation_options: Default::default(),
        cache: None,
    });
    let compute_binding = device.create_bind_group(&wgpu::BindGroupDescriptor {
        label: None,
        layout: &compute.get_bind_group_layout(0),
        entries: &[
            wgpu::BindGroupEntry {
                binding: 0,
                resource: wgpu::BindingResource::TextureView(&views[0]),
            },
            wgpu::BindGroupEntry {
                binding: 1,
                resource: wgpu::BindingResource::TextureView(&views[1]),
            },
        ],
    });
    let display = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
        label: Some("dependency-display"),
        layout: None,
        vertex: wgpu::VertexState {
            module: &shader,
            entry_point: Some("vs"),
            compilation_options: Default::default(),
            buffers: &[],
        },
        fragment: Some(wgpu::FragmentState {
            module: &shader,
            entry_point: Some("fs"),
            compilation_options: Default::default(),
            targets: &[Some(wgpu::ColorTargetState {
                format: wgpu::TextureFormat::Rgba8Unorm,
                blend: None,
                write_mask: wgpu::ColorWrites::ALL,
            })],
        }),
        primitive: Default::default(),
        depth_stencil: None,
        multisample: Default::default(),
        multiview_mask: None,
        cache: None,
    });
    let display_binding = device.create_bind_group(&wgpu::BindGroupDescriptor {
        label: None,
        layout: &display.get_bind_group_layout(0),
        entries: &[wgpu::BindGroupEntry {
            binding: 0,
            resource: wgpu::BindingResource::TextureView(&views[1]),
        }],
    });
    let readback = device.create_buffer(&wgpu::BufferDescriptor {
        label: None,
        size: 1024,
        usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
        mapped_at_creation: false,
    });
    // Deliberately register consumers before producers; execution must derive order.
    let nodes = [
        Access {
            reads: vec!["processed", "output"],
            writes: vec!["display"],
        },
        Access {
            reads: vec!["input"],
            writes: vec!["processed"],
        },
        Access {
            reads: vec![],
            writes: vec!["input"],
        },
        Access {
            reads: vec!["display"],
            writes: vec!["readback"],
        },
    ];
    let plan = compile(&nodes.iter().collect::<Vec<_>>(), &[], &["output"]).unwrap();
    assert_eq!(
        plan.steps,
        [
            Step::Pass(2),
            Step::Pass(1),
            Step::Acquire,
            Step::Pass(0),
            Step::Pass(3)
        ]
    );
    let mut encoder = device.create_command_encoder(&Default::default());
    let mut execution = Execution::default();
    let mut encoded = vec![];
    let mut encode = |i| -> Result<(), String> {
        encoded.push(i);
        match i {
            2 | 0 => {
                let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                    label: None,
                    color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                        view: &views[if i == 2 { 0 } else { 2 }],
                        depth_slice: None,
                        resolve_target: None,
                        ops: wgpu::Operations {
                            load: wgpu::LoadOp::Clear(wgpu::Color {
                                r: 1.,
                                g: 0.,
                                b: 1.,
                                a: 1.,
                            }),
                            store: wgpu::StoreOp::Store,
                        },
                    })],
                    depth_stencil_attachment: None,
                    timestamp_writes: None,
                    occlusion_query_set: None,
                    multiview_mask: None,
                });
                if i == 0 {
                    pass.set_pipeline(&display);
                    pass.set_bind_group(0, &display_binding, &[]);
                    pass.draw(0..3, 0..1);
                }
            }
            1 => {
                let mut pass = encoder.begin_compute_pass(&Default::default());
                pass.set_pipeline(&compute);
                pass.set_bind_group(0, &compute_binding, &[]);
                pass.dispatch_workgroups(4, 4, 1);
            }
            3 => encoder.copy_texture_to_buffer(
                output.as_image_copy(),
                wgpu::TexelCopyBufferInfo {
                    buffer: &readback,
                    layout: wgpu::TexelCopyBufferLayout {
                        offset: 0,
                        bytes_per_row: Some(256),
                        rows_per_image: None,
                    },
                },
                wgpu::Extent3d {
                    width: 4,
                    height: 4,
                    depth_or_array_layers: 1,
                },
            ),
            _ => unreachable!(),
        }
        Ok(())
    };
    plan.advance(&mut execution, false, &mut encode).unwrap();
    assert!(!plan.complete(&execution));
    plan.advance(&mut execution, true, &mut encode).unwrap();
    assert!(plan.complete(&execution));
    assert_eq!(encoded, [2, 1, 0, 3]);
    r.graphics.queue.submit([encoder.finish()]);
    let (tx, rx) = std::sync::mpsc::channel();
    readback
        .slice(..)
        .map_async(wgpu::MapMode::Read, move |v| tx.send(v).unwrap());
    device.poll(wgpu::PollType::wait_indefinitely()).unwrap();
    rx.recv().unwrap().unwrap();
    let bytes = readback.slice(..).get_mapped_range().unwrap();
    for y in 0..4 {
        for x in 0..4 {
            let p = &bytes[y * 256 + x * 4..y * 256 + x * 4 + 4];
            assert_eq!(p, &[0, 255, 0, 255]);
        }
    }
    drop(bytes);
    readback.unmap();
    std::fs::write(root.join("neutral-result.json"),serde_json::to_vec_pretty(&serde_json::json!({"status":"PASS","order":encoded,"pixel":[0,255,0,255],"cases":["raster to compute","deferred output","copy after raster","duplicate/missing/capacity target rejection"]})).unwrap()).unwrap();
}
