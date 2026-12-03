//! Explicit offline GGX prefilter of real linear HDR scene captures.
//! The ordinary frame never calls this bounded readback path.
use crate::visual::reflection_probe_data as data;
use std::time::Duration;
use wgpu::util::DeviceExt;

pub fn filter(renderer: &crate::Renderer, faces: &[u16]) -> Result<Vec<u16>, String> {
    const SIZE: u32 = data::RESOLUTION;
    if faces.len() != (SIZE * SIZE * 6 * 4) as usize {
        return Err("REFLECTION_CAPTURE_FACE_SIZE".into());
    }
    let mut offsets = Vec::with_capacity(data::MIP_COUNT as usize);
    let mut total = 0u64;
    for mip in 0..data::MIP_COUNT {
        let side = (SIZE >> mip).max(1);
        let pitch = (side * 8).div_ceil(256) * 256;
        offsets.push((total, side, pitch));
        total += u64::from(pitch * side * 6);
    }
    // Explicit offline scratch coexists with the admitted scene. Reserve both
    // cubes, every mip readback row and uniforms before any GPU allocation.
    let scratch = u64::from(SIZE * SIZE * 6 * 8)
        + data::BYTES_PER_PROBE as u64
        + total
        + u64::from((data::MIP_COUNT - 1) * 16);
    if scratch > renderer.scene.replacement_budget(0)? {
        return Err("REFLECTION_PREFILTER_GPU_BUDGET".into());
    }
    if renderer.graphics.health.lost() {
        return Err("RENDER_DEVICE_LOST".into());
    }
    let device = &renderer.graphics.device;
    let queue = &renderer.graphics.queue;
    let texture = |label, mips, usage| {
        device.create_texture(&wgpu::TextureDescriptor {
            label: Some(label),
            size: wgpu::Extent3d {
                width: SIZE,
                height: SIZE,
                depth_or_array_layers: 6,
            },
            mip_level_count: mips,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba16Float,
            usage,
            view_formats: &[],
        })
    };
    let source = texture(
        "reflection-capture-linear-source",
        1,
        wgpu::TextureUsages::TEXTURE_BINDING
            | wgpu::TextureUsages::COPY_DST
            | wgpu::TextureUsages::COPY_SRC,
    );
    queue.write_texture(
        source.as_image_copy(),
        bytemuck::cast_slice(faces),
        wgpu::TexelCopyBufferLayout {
            offset: 0,
            bytes_per_row: Some(SIZE * 8),
            rows_per_image: Some(SIZE),
        },
        source.size(),
    );
    let target = texture(
        "reflection-capture-ggx-mips",
        data::MIP_COUNT,
        wgpu::TextureUsages::STORAGE_BINDING
            | wgpu::TextureUsages::COPY_DST
            | wgpu::TextureUsages::COPY_SRC,
    );
    let source_view = source.create_view(&wgpu::TextureViewDescriptor {
        dimension: Some(wgpu::TextureViewDimension::Cube),
        ..Default::default()
    });
    let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
        label: Some("reflection-capture-filter"),
        mag_filter: wgpu::FilterMode::Linear,
        min_filter: wgpu::FilterMode::Linear,
        ..Default::default()
    });
    let layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
        label: Some("reflection-capture-prefilter"),
        entries: &[
            wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: wgpu::ShaderStages::COMPUTE,
                count: None,
                ty: wgpu::BindingType::Texture {
                    sample_type: wgpu::TextureSampleType::Float { filterable: true },
                    view_dimension: wgpu::TextureViewDimension::Cube,
                    multisampled: false,
                },
            },
            wgpu::BindGroupLayoutEntry {
                binding: 1,
                visibility: wgpu::ShaderStages::COMPUTE,
                count: None,
                ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
            },
            wgpu::BindGroupLayoutEntry {
                binding: 2,
                visibility: wgpu::ShaderStages::COMPUTE,
                count: None,
                ty: wgpu::BindingType::StorageTexture {
                    access: wgpu::StorageTextureAccess::WriteOnly,
                    format: wgpu::TextureFormat::Rgba16Float,
                    view_dimension: wgpu::TextureViewDimension::D2Array,
                },
            },
            wgpu::BindGroupLayoutEntry {
                binding: 3,
                visibility: wgpu::ShaderStages::COMPUTE,
                count: None,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: None,
                },
            },
        ],
    });
    let pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
        label: Some("reflection-capture-prefilter"),
        bind_group_layouts: &[Some(&layout)],
        immediate_size: 0,
    });
    let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
        label: Some("reflection-capture-prefilter"),
        source: wgpu::ShaderSource::Wgsl(
            concat!(
                include_str!("../render_pipeline/environment-prefilter-common.wgsl"),
                "\n",
                include_str!("../../../../../player/src/diagnostics/reflection-prefilter.wgsl")
            )
            .into(),
        ),
    });
    let pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
        label: Some("reflection-capture-prefilter"),
        layout: Some(&pl),
        module: &shader,
        entry_point: Some("main"),
        compilation_options: Default::default(),
        cache: None,
    });
    let mut encoder = device.create_command_encoder(&Default::default());
    // Keep the sharp face exact; all rough levels use the shared 128-sample GGX.
    encoder.copy_texture_to_texture(
        source.as_image_copy(),
        target.as_image_copy(),
        source.size(),
    );
    for mip in 1..data::MIP_COUNT {
        let side = (SIZE >> mip).max(1);
        let rough = mip as f32 / (data::MIP_COUNT - 1) as f32;
        let parameters = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("reflection-capture-prefilter-settings"),
            contents: bytemuck::cast_slice(&[0u32, side, rough.to_bits(), 128]),
            usage: wgpu::BufferUsages::UNIFORM,
        });
        let view = target.create_view(&wgpu::TextureViewDescriptor {
            dimension: Some(wgpu::TextureViewDimension::D2Array),
            base_mip_level: mip,
            mip_level_count: Some(1),
            array_layer_count: Some(6),
            ..Default::default()
        });
        let binding = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("reflection-capture-prefilter-input"),
            layout: &layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(&source_view),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::Sampler(&sampler),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: wgpu::BindingResource::TextureView(&view),
                },
                wgpu::BindGroupEntry {
                    binding: 3,
                    resource: parameters.as_entire_binding(),
                },
            ],
        });
        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
            label: Some("reflection-capture-ggx"),
            timestamp_writes: None,
        });
        pass.set_pipeline(&pipeline);
        pass.set_bind_group(0, &binding, &[]);
        pass.dispatch_workgroups(side.div_ceil(8), side.div_ceil(8), 6);
    }
    let readback = device.create_buffer(&wgpu::BufferDescriptor {
        label: Some("reflection-capture-mips-readback"),
        size: total,
        usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST,
        mapped_at_creation: false,
    });
    for (mip, &(offset, side, pitch)) in offsets.iter().enumerate() {
        encoder.copy_texture_to_buffer(
            wgpu::TexelCopyTextureInfo {
                texture: &target,
                mip_level: mip as u32,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            wgpu::TexelCopyBufferInfo {
                buffer: &readback,
                layout: wgpu::TexelCopyBufferLayout {
                    offset,
                    bytes_per_row: Some(pitch),
                    rows_per_image: Some(side),
                },
            },
            wgpu::Extent3d {
                width: side,
                height: side,
                depth_or_array_layers: 6,
            },
        );
    }
    let submission = queue.submit([encoder.finish()]);
    let (tx, rx) = std::sync::mpsc::channel();
    readback.slice(..).map_async(wgpu::MapMode::Read, move |v| {
        let _ = tx.send(v);
    });
    device
        .poll(wgpu::PollType::Wait {
            submission_index: Some(submission),
            timeout: Some(Duration::from_secs(20)),
        })
        .map_err(|e| format!("REFLECTION_PREFILTER_WAIT:{e}"))?;
    rx.recv_timeout(Duration::from_secs(1))
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())?;
    let result = {
        let bytes = readback
            .slice(..)
            .get_mapped_range()
            .map_err(|e| e.to_string())?;
        let mut out = Vec::with_capacity(data::HALF_VALUES_PER_PROBE);
        for (offset, side, pitch) in offsets {
            for face in 0..6 {
                for y in 0..side {
                    let begin = offset as usize + ((face * side + y) * pitch) as usize;
                    out.extend(
                        bytes[begin..begin + (side * 8) as usize]
                            .chunks_exact(2)
                            .map(|v| u16::from_le_bytes([v[0], v[1]])),
                    );
                }
            }
        }
        out
    };
    readback.unmap();
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    use sha2::{Digest, Sha256};

    #[test]
    #[ignore = "real GPU; AIGAME_REFLECTION_EVIDENCE"]
    fn real_hdr_prefilter_keeps_sharp_faces_and_overbright_energy() {
        let root = std::path::PathBuf::from(
            std::env::var_os("AIGAME_REFLECTION_EVIDENCE").expect("explicit evidence directory"),
        )
        .join("offline-prefilter");
        std::fs::create_dir_all(&root).unwrap();
        let renderer = pollster::block_on(crate::Renderer::offscreen(64, 64)).unwrap();
        let colours = [
            [0x4000u16, 0, 0, 0x3c00],
            [0, 0x4000, 0, 0x3c00],
            [0, 0, 0x4000, 0x3c00],
            [0x4000, 0x4000, 0, 0x3c00],
            [0x4000, 0, 0x4000, 0x3c00],
            [0, 0x4000, 0x4000, 0x3c00],
        ];
        let faces: Vec<u16> = colours
            .into_iter()
            .flat_map(|c| c.repeat(64 * 64))
            .collect();
        let varied = filter(&renderer, &faces).unwrap();
        assert_eq!(varied.len(), data::HALF_VALUES_PER_PROBE);
        assert_eq!(&varied[..faces.len()], &faces);
        for rgba in varied.chunks_exact(4) {
            assert_eq!(rgba[3], 0x3c00);
            assert!(
                rgba[..3]
                    .iter()
                    .all(|v| v & 0xfc00 != 0x7c00 && v & 0x8000 == 0)
            );
        }
        // At roughness 1 each 1x1 face mixes neighbouring directions, rather
        // than merely replicating the unfiltered face-centre colour.
        let rough = &varied[varied.len() - 24..];
        assert!(rough.chunks_exact(4).zip(colours).any(|(a, b)| a != b));
        let uniform = [0x4000u16, 0x4200, 0x4400, 0x3c00].repeat(64 * 64 * 6);
        let constant = filter(&renderer, &uniform).unwrap();
        assert_eq!(constant.len(), data::HALF_VALUES_PER_PROBE);
        for rgba in constant.chunks_exact(4) {
            for (got, expected) in rgba.iter().zip([0x4000u16, 0x4200, 0x4400, 0x3c00]) {
                assert!(got.abs_diff(expected) <= 1, "{rgba:?}");
            }
        }
        let report = serde_json::json!({"linearHdr":true,"mipCount":data::MIP_COUNT,
            "halfValues":constant.len(),"sharpFacesExact":true,
            "variedSha256":format!("{:x}",Sha256::digest(bytemuck::cast_slice(&varied))),
            "constantSha256":format!("{:x}",Sha256::digest(bytemuck::cast_slice(&constant))),
            "roughFacePixels":rough,"constantRgb":[2,3,4]});
        std::fs::write(
            root.join("readback.json"),
            serde_json::to_vec_pretty(&report).unwrap(),
        )
        .unwrap();
    }
}
