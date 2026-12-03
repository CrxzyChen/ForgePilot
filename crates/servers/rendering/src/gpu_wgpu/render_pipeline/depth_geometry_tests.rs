//! GPU oracle for ordered projection updates and bounded, interleaved diagnostics.
use super::{Caster, DepthRaster, Projection};
use glam::{Mat4, Vec3};
use serde_json::json;
use std::time::{Duration, Instant};
use wgpu::util::DeviceExt;

fn read(device: &wgpu::Device, buffer: &wgpu::Buffer) -> Vec<u8> {
    let (tx, rx) = std::sync::mpsc::channel();
    buffer.slice(..).map_async(wgpu::MapMode::Read, move |r| {
        let _ = tx.send(r);
    });
    device
        .poll(wgpu::PollType::Wait {
            submission_index: None,
            timeout: Some(Duration::from_secs(10)),
        })
        .unwrap();
    rx.recv_timeout(Duration::from_secs(1)).unwrap().unwrap();
    let bytes = buffer.slice(..).get_mapped_range().unwrap().to_vec();
    buffer.unmap();
    bytes
}

#[test]
#[ignore = "actual GPU; six-view pixels, dynamic bindings and encoding measurement"]
fn depth_geometry_six_views_match_immediate_with_live_updates() {
    let r = pollster::block_on(crate::Renderer::create(
        ai_game_platform_drivers::graphics::Graphics::offscreen_instance().unwrap(),
        None,
        true,
        64,
        64,
        Some(64),
        false,
    ))
    .unwrap();
    let device = &r.graphics.device;
    let queue = &r.graphics.queue;
    assert!(
        device.features().contains(wgpu::Features::TIMESTAMP_QUERY),
        "diagnostic requires timestamps"
    );
    let validation = device.push_error_scope(wgpu::ErrorFilter::Validation);
    let raster = DepthRaster::new(device, &r.sprite_bind_group_layout);
    let reference: [Projection; 6] = std::array::from_fn(|_| raster.projection(device));
    let shared = raster.projection(device);
    let matrices = [Vec3::X, -Vec3::X, Vec3::Y, -Vec3::Y, Vec3::Z, -Vec3::Z].map(|axis| {
        (Mat4::orthographic_rh(-8., 8., -8., 8., 8., 24.)
            * Mat4::look_at_rh(
                axis * 16.,
                Vec3::ZERO,
                if axis.y.abs() > 0.5 { Vec3::Z } else { Vec3::Y },
            ))
        .to_cols_array()
    });
    let source = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
        label: Some("six-projections"),
        contents: bytemuck::cast_slice(&matrices),
        usage: wgpu::BufferUsages::COPY_SRC,
    });
    let size = wgpu::Extent3d {
        width: 256,
        height: 256,
        depth_or_array_layers: 6,
    };
    let targets: [_; 2] = std::array::from_fn(|_| {
        device.create_texture(&wgpu::TextureDescriptor {
            label: Some("six-view-oracle"),
            size,
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Depth32Float,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
            view_formats: &[],
        })
    });
    let views: [[_; 6]; 2] = std::array::from_fn(|mode| {
        std::array::from_fn(|i| {
            targets[mode].create_view(&wgpu::TextureViewDescriptor {
                dimension: Some(wgpu::TextureViewDimension::D2),
                base_array_layer: i as u32,
                array_layer_count: Some(1),
                ..Default::default()
            })
        })
    });
    let query = device.create_query_set(&wgpu::QuerySetDescriptor {
        label: Some("six-depth-span"),
        ty: wgpu::QueryType::Timestamp,
        count: 2,
    });
    let resolved = device.create_buffer(&wgpu::BufferDescriptor {
        label: None,
        size: 16,
        usage: wgpu::BufferUsages::QUERY_RESOLVE | wgpu::BufferUsages::COPY_SRC,
        mapped_at_creation: false,
    });
    let timestamps = device.create_buffer(&wgpu::BufferDescriptor {
        label: None,
        size: 16,
        usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
        mapped_at_creation: false,
    });
    let pixels = device.create_buffer(&wgpu::BufferDescriptor {
        label: None,
        size: 256 * 256 * 4 * 6,
        usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
        mapped_at_creation: false,
    });
    let mut instances: Vec<_> = (0..256)
        .map(|i| {
            let mut gpu = crate::visual::snapshot::snapshot_mesh_draw(
                &json!({"primitive":"mesh3d","tint":[1,1,1,1]}),
                0,
            )
            .unwrap()
            .gpu;
            gpu.model = Mat4::from_scale_rotation_translation(
                Vec3::new(if i % 17 == 0 { -0.6 } else { 0.6 }, 0.8, 0.5),
                glam::Quat::from_rotation_y(i as f32 * 0.13),
                Vec3::new(
                    (i % 16) as f32 * 0.8 - 6.,
                    (i % 5) as f32 * 0.5 - 1.,
                    (i / 16) as f32 * 0.8 - 6.,
                ),
            )
            .to_cols_array_2d();
            let buffer = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                label: None,
                contents: bytemuck::bytes_of(&gpu),
                usage: wgpu::BufferUsages::VERTEX | wgpu::BufferUsages::COPY_DST,
            });
            (gpu, buffer)
        })
        .collect();
    let mut samples = Vec::new();
    let mut last_pixels: Option<Vec<u8>> = None;
    for iteration in 0..24 {
        // Same resources, changed contents. Moving most of the scene makes stale
        // depth or incorrect matrix ordering detectable independently of timing.
        for (gpu, buffer) in &mut instances {
            gpu.model[3][1] += 0.02;
            queue.write_buffer(buffer, 0, bytemuck::bytes_of(gpu));
        }
        let casters: Vec<_> = instances
            .iter()
            .enumerate()
            .map(|(i, (gpu, buffer))| Caster {
                first: 0,
                indices: None,
                skin: None,
                prepared_instance: Some(buffer),
                vertices: r.mesh_vertex_buffer.slice(..),
                count: r.mesh_vertex_count,
                material: &r.white_texture.bind_group,
                instance: *gpu,
                double_sided: i % 7 == 0,
            })
            .collect();
        // Alternate order; shader/pipeline startup samples remain in raw evidence.
        for mode in if iteration % 2 == 0 { [0, 1] } else { [1, 0] } {
            let mut encoder =
                device.create_command_encoder(&wgpu::CommandEncoderDescriptor::default());
            let start = Instant::now();
            let bundle =
                (mode == 1).then(|| raster.record(device, &shared, &casters, None).unwrap());
            let record_ms = start.elapsed().as_secs_f64() * 1000.;
            for i in 0..6 {
                let writes = (i == 0 || i == 5).then_some(wgpu::RenderPassTimestampWrites {
                    query_set: &query,
                    beginning_of_pass_write_index: (i == 0).then_some(0),
                    end_of_pass_write_index: (i == 5).then_some(1),
                });
                if let Some(bundle) = &bundle {
                    encoder.copy_buffer_to_buffer(&source, i as u64 * 64, &shared.matrix, 0, 64);
                    DepthRaster::execute(&mut encoder, &views[mode][i], bundle, writes);
                } else {
                    // Frozen former immediate draw loop: a test oracle only.
                    // Omits the former empty fallback Vec, conservatively favoring reference CPU time.
                    queue.write_buffer(&reference[i].matrix, 0, bytemuck::cast_slice(&matrices[i]));
                    let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                        label: Some("immediate-oracle"),
                        color_attachments: &[],
                        depth_stencil_attachment: Some(wgpu::RenderPassDepthStencilAttachment {
                            view: &views[mode][i],
                            depth_ops: Some(wgpu::Operations {
                                load: wgpu::LoadOp::Clear(1.),
                                store: wgpu::StoreOp::Store,
                            }),
                            stencil_ops: None,
                        }),
                        timestamp_writes: writes,
                        occlusion_query_set: None,
                        multiview_mask: None,
                    });
                    pass.set_bind_group(0, &reference[i].group, &[]);
                    for caster in &casters {
                        pass.set_pipeline(if caster.double_sided {
                            &raster.rigid[2]
                        } else if Mat4::from_cols_array_2d(&caster.instance.model).determinant()
                            < 0.
                        {
                            &raster.rigid[1]
                        } else {
                            &raster.rigid[0]
                        });
                        pass.set_bind_group(1, caster.material, &[]);
                        pass.set_vertex_buffer(0, caster.vertices);
                        pass.set_vertex_buffer(1, caster.prepared_instance.unwrap().slice(..));
                        pass.draw(0..caster.count, 0..1);
                    }
                }
            }
            let encode_ms = start.elapsed().as_secs_f64() * 1000.;
            encoder.resolve_query_set(&query, 0..2, &resolved, 0);
            encoder.copy_buffer_to_buffer(&resolved, 0, &timestamps, 0, 16);
            queue.submit([encoder.finish()]);
            let time = read(device, &timestamps);
            let values: &[u64] = bytemuck::cast_slice(&time);
            assert!(values[1] > values[0]);
            samples.push(json!({"iteration":iteration,"mode":mode,"casters":casters.len(),"recordedDraws":casters.len()*if mode==0 {6} else {1},"recordMs":record_ms,"encodeMs":encode_ms,"sixDepthSpanMs":(values[1]-values[0]) as f64*f64::from(queue.get_timestamp_period())/1e6}));
        }
        if iteration == 0 || iteration == 23 {
            let mut images = Vec::new();
            for texture in &targets {
                let mut encoder =
                    device.create_command_encoder(&wgpu::CommandEncoderDescriptor::default());
                encoder.copy_texture_to_buffer(
                    wgpu::TexelCopyTextureInfo {
                        texture,
                        mip_level: 0,
                        origin: wgpu::Origin3d::ZERO,
                        aspect: wgpu::TextureAspect::DepthOnly,
                    },
                    wgpu::TexelCopyBufferInfo {
                        buffer: &pixels,
                        layout: wgpu::TexelCopyBufferLayout {
                            offset: 0,
                            bytes_per_row: Some(1024),
                            rows_per_image: Some(256),
                        },
                    },
                    size,
                );
                queue.submit([encoder.finish()]);
                images.push(read(device, &pixels));
            }
            assert!(
                images[0] == images[1],
                "six-view depth differs at iteration {iteration}"
            );
            assert!(
                images[0]
                    .chunks_exact(256 * 256 * 4)
                    .all(|layer| bytemuck::cast_slice::<u8, f32>(layer)
                        .iter()
                        .any(|v| *v < 0.99)),
                "empty view concealed a projection failure"
            );
            if let Some(previous) = &last_pixels {
                assert!(
                    *previous != images[0],
                    "live GPU instance changes were not rendered"
                );
            }
            last_pixels = Some(images.remove(0));
        }
    }
    assert!(pollster::block_on(validation.pop()).is_none());
    let root =
        std::path::PathBuf::from(std::env::var_os("AIGAME_DEPTH_ENCODING_EVIDENCE").unwrap());
    std::fs::create_dir_all(&root).unwrap();
    std::fs::write(root.join("six-view.json"),serde_json::to_vec_pretty(&json!({"status":"PASS","adapter":format!("{:?}",r.graphics.adapter_info),"scope":"interleaved isolated six-depth span; excludes first upload/copy, queue/present waits; not ordinary FPS","depthBytesCompared":256*256*4*6*2,"liveUpdate":true,"samples":samples})).unwrap()).unwrap();
}
