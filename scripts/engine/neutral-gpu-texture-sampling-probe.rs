//! Private texture sampling diagnostic; no product renderer or oracle change.
use std::{borrow::Cow, path::Path, time::Duration};

const SHADER: &str = r#"
@group(0) @binding(0) var t:texture_2d<f32>;
@group(0) @binding(1) var s:sampler;
@vertex fn vs(@builtin(vertex_index) i:u32)->@builtin(position) vec4<f32>{
  var xy=vec2<f32>(-1.0,-1.0);
  if(i==1u){xy=vec2<f32>(3.0,-1.0);}
  if(i==2u){xy=vec2<f32>(-1.0,3.0);}
  return vec4<f32>(xy,0.0,1.0);
}
fn sample_at(x:f32)->vec4<f32>{
  return textureSampleLevel(t,s,vec2<f32>(x/f32(textureDimensions(t).x),0.5),0.0);
}
@fragment fn fs_load(@builtin(position) p:vec4<f32>)->@location(0) vec4<f32>{
  return textureLoad(t,vec2<i32>(i32(p.x),0),0);
}
@fragment fn fs_center(@builtin(position) p:vec4<f32>)->@location(0) vec4<f32>{return sample_at(p.x);}
@fragment fn fs_quarter(@builtin(position) p:vec4<f32>)->@location(0) vec4<f32>{return sample_at(p.x+0.25);}
@fragment fn fs_half(@builtin(position) p:vec4<f32>)->@location(0) vec4<f32>{return sample_at(p.x+0.5);}
"#;

fn main() {
    let args: Vec<_> = std::env::args_os().collect(); assert_eq!(args.len(), 3);
    match pollster::block_on(run(Path::new(&args[1]), Path::new(&args[2]))) {
        Ok(value) => println!("{value}"),
        Err(error) => { println!("{}", serde_json::json!({"status":"FAIL","error":error})); std::process::exit(1); }
    }
}

async fn run(input: &Path, output: &Path) -> Result<serde_json::Value, String> {
    let data: serde_json::Value = serde_json::from_slice(&std::fs::read(input).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    let colors = data["colors"].as_array().ok_or("COLORS_MISSING")?;
    let width = u32::try_from(colors.len()).map_err(|e| e.to_string())?;
    if width != 260 { return Err("COLOR_COUNT_EXPECTED_260".into()); }
    let mut bytes = Vec::with_capacity(colors.len() * 4);
    for row in colors {
        let rgba = row["rgbaU8"].as_array().ok_or("RGBA_MISSING")?;
        if rgba.len() != 4 { return Err("RGBA_LENGTH".into()); }
        for v in rgba { bytes.push(u8::try_from(v.as_u64().ok_or("RGBA_TYPE")?).map_err(|e| e.to_string())?); }
    }
    let mut descriptor = wgpu::InstanceDescriptor::new_without_display_handle(); descriptor.backends = wgpu::Backends::VULKAN;
    let instance = wgpu::Instance::new(descriptor);
    let adapter = instance.request_adapter(&wgpu::RequestAdapterOptions::default()).await.map_err(|e| e.to_string())?;
    let info = adapter.get_info();
    if !matches!(info.device_type, wgpu::DeviceType::DiscreteGpu | wgpu::DeviceType::IntegratedGpu) || info.backend != wgpu::Backend::Vulkan {
        return Err("ACTUAL_HARDWARE_VULKAN_REQUIRED".into());
    }
    let required_features = wgpu::Features::TEXTURE_ADAPTER_SPECIFIC_FORMAT_FEATURES;
    if !adapter.features().contains(required_features) { return Err("REQUIRED_FORMAT_FEATURE_UNAVAILABLE".into()); }
    let format = wgpu::TextureFormat::Rgba32Float;
    let features = adapter.get_texture_format_features(format);
    if !features.flags.sample_count_supported(4) || !features.flags.contains(wgpu::TextureFormatFeatureFlags::MULTISAMPLE_RESOLVE) {
        return Err("FOUR_SAMPLE_FLOAT_RESOLVE_UNAVAILABLE".into());
    }
    let (device, queue) = adapter.request_device(&wgpu::DeviceDescriptor { required_features, ..Default::default() }).await.map_err(|e| e.to_string())?;
    let layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor { label: None, entries: &[
        wgpu::BindGroupLayoutEntry { binding: 0, visibility: wgpu::ShaderStages::FRAGMENT,
            ty: wgpu::BindingType::Texture { sample_type: wgpu::TextureSampleType::Float {filterable: true}, view_dimension: wgpu::TextureViewDimension::D2, multisampled: false }, count: None },
        wgpu::BindGroupLayoutEntry { binding: 1, visibility: wgpu::ShaderStages::FRAGMENT, ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering), count: None },
    ] });
    let pipeline_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor { label: None, bind_group_layouts: &[Some(&layout)], immediate_size: 0 });
    let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor { label: Some("texture-only-float-output"), source: wgpu::ShaderSource::Wgsl(Cow::Borrowed(SHADER)) });
    let extent = wgpu::Extent3d { width, height: 1, depth_or_array_layers: 1 };
    let mut reports = Vec::new();
    for (source_name, source_format) in [("unorm", wgpu::TextureFormat::Rgba8Unorm), ("srgb", wgpu::TextureFormat::Rgba8UnormSrgb)] {
        let source = device.create_texture(&wgpu::TextureDescriptor { label: Some(source_name), size: extent, mip_level_count: 1, sample_count: 1,
            dimension: wgpu::TextureDimension::D2, format: source_format, usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST, view_formats: &[] });
        queue.write_texture(source.as_image_copy(), &bytes, wgpu::TexelCopyBufferLayout {offset: 0, bytes_per_row: Some(width * 4), rows_per_image: Some(1)}, extent);
        let source_view = source.create_view(&Default::default());
        for (mode, entry, filter) in [
            ("load", "fs_load", wgpu::FilterMode::Nearest),
            ("nearest-center", "fs_center", wgpu::FilterMode::Nearest),
            ("linear-center", "fs_center", wgpu::FilterMode::Linear),
            ("linear-quarter", "fs_quarter", wgpu::FilterMode::Linear),
            ("linear-half", "fs_half", wgpu::FilterMode::Linear),
        ] {
            let name = format!("{source_name}-{mode}");
            let sampler = device.create_sampler(&wgpu::SamplerDescriptor {mag_filter: filter, min_filter: filter,
                address_mode_u: wgpu::AddressMode::ClampToEdge, address_mode_v: wgpu::AddressMode::ClampToEdge, ..Default::default()});
            let group = device.create_bind_group(&wgpu::BindGroupDescriptor { label: Some(&name), layout: &layout, entries: &[
                wgpu::BindGroupEntry {binding: 0, resource: wgpu::BindingResource::TextureView(&source_view)},
                wgpu::BindGroupEntry {binding: 1, resource: wgpu::BindingResource::Sampler(&sampler)},
            ] });
            let texture = device.create_texture(&wgpu::TextureDescriptor { label: Some(&name), size: extent, mip_level_count: 1, sample_count: 1,
                dimension: wgpu::TextureDimension::D2, format, usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC, view_formats: &[] });
            let view = texture.create_view(&Default::default());
            let multisampled = device.create_texture(&wgpu::TextureDescriptor { label: Some(&name), size: extent, mip_level_count: 1, sample_count: 4,
                dimension: wgpu::TextureDimension::D2, format, usage: wgpu::TextureUsages::RENDER_ATTACHMENT, view_formats: &[] });
            let msaa_view = multisampled.create_view(&Default::default());
            let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                label: Some(&name), layout: Some(&pipeline_layout),
                vertex: wgpu::VertexState {module: &shader, entry_point: Some("vs"), buffers: &[], compilation_options: Default::default()},
                fragment: Some(wgpu::FragmentState {module: &shader, entry_point: Some(entry), targets: &[Some(wgpu::ColorTargetState {format, blend: None, write_mask: wgpu::ColorWrites::ALL})], compilation_options: Default::default()}),
                primitive: wgpu::PrimitiveState::default(), depth_stencil: None, multisample: wgpu::MultisampleState {count: 4, ..Default::default()}, multiview_mask: None, cache: None,
            });
            let row_bytes = (width * 16).div_ceil(256) * 256;
            let readback = device.create_buffer(&wgpu::BufferDescriptor {label: Some(&name), size: row_bytes.into(), usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false});
            let mut encoder = device.create_command_encoder(&Default::default());
            {
                let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {label: Some(&name),
                    color_attachments: &[Some(wgpu::RenderPassColorAttachment {view: &msaa_view, depth_slice: None, resolve_target: Some(&view),
                        ops: wgpu::Operations {load: wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT), store: wgpu::StoreOp::Store}})],
                    depth_stencil_attachment: None, timestamp_writes: None, occlusion_query_set: None, multiview_mask: None});
                pass.set_pipeline(&pipeline); pass.set_bind_group(0, &group, &[]); pass.draw(0..3, 0..1);
            }
            encoder.copy_texture_to_buffer(texture.as_image_copy(), wgpu::TexelCopyBufferInfo {buffer: &readback,
                layout: wgpu::TexelCopyBufferLayout {offset: 0, bytes_per_row: Some(row_bytes), rows_per_image: None}}, extent);
            queue.submit(Some(encoder.finish()));
            let (tx, rx) = std::sync::mpsc::channel(); readback.slice(..).map_async(wgpu::MapMode::Read, move |r| {let _ = tx.send(r);});
            device.poll(wgpu::PollType::wait_indefinitely()).map_err(|e| e.to_string())?;
            rx.recv_timeout(Duration::from_secs(10)).map_err(|e| e.to_string())?.map_err(|e| e.to_string())?;
            let mapped = readback.slice(..).get_mapped_range().map_err(|e| e.to_string())?;
            let raw = &mapped[..(width * 16) as usize]; std::fs::write(output.join(format!("{name}.raw")), raw).map_err(|e| e.to_string())?;
            reports.push(serde_json::json!({"name":name,"sourceFormat":format!("{source_format:?}"),"format":"Rgba32Float","entry":entry,
                "filter":format!("{filter:?}"),"width":width,"height":1,"rawBytes":raw.len(),"rowPitch":row_bytes,"sampleCount":4,"blend":false}));
            drop(mapped); readback.unmap();
        }
    }
    Ok(serde_json::json!({"identity":"r16-neutral-gpu-texture-sampling/1","status":"PASS_NEUTRAL_TEXTURE_SAMPLING_CAPTURE_ONLY", "adapter":format!("{info:?}"),
        "colors":width,"shader":SHADER,"formats":reports,"requiredFeatures":format!("{required_features:?}"),
        "scope":"Byte-identical260texels including4original palette colors;integer textureLoad and nearest/linear center/quarter/half sampling;four-sampleFloat32 output,no lighting/deformation/blend. No original test execution,project admission,product correction,StudioGPU/RSS or performance qualification."}))
}
