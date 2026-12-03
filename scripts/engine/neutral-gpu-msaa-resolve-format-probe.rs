//! Private diagnostic: constant fragment values, no engine changes or qualification.
use std::{borrow::Cow, path::Path, time::Duration};
use wgpu::util::DeviceExt;

const SAMPLE_COUNT: u32 = 4;
const SHADER: &str = r#"
@group(0) @binding(0) var<storage,read> colors: array<vec4<f32>>;
@vertex fn vs(@builtin(vertex_index) i:u32)->@builtin(position) vec4<f32>{
  var xy=vec2<f32>(-1.0,-1.0);
  if(i==1u){xy=vec2<f32>(3.0,-1.0);}
  if(i==2u){xy=vec2<f32>(-1.0,3.0);}
  return vec4<f32>(xy,0.0,1.0);
}
@fragment fn fs(@builtin(position) p:vec4<f32>,@builtin(sample_index) sample:u32)->@location(0) vec4<f32>{
  return colors[u32(p.x)*4u+sample];
}
"#;

fn main() {
    let args: Vec<_> = std::env::args_os().collect();
    assert_eq!(args.len(), 3);
    match pollster::block_on(run(Path::new(&args[1]), Path::new(&args[2]))) {
        Ok(value) => println!("{value}"),
        Err(error) => {
            println!("{}", serde_json::json!({"status":"FAIL","error":error}));
            std::process::exit(1);
        }
    }
}

async fn run(input: &Path, output: &Path) -> Result<serde_json::Value, String> {
    let data: serde_json::Value = serde_json::from_slice(&std::fs::read(input).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    let colors = data["colors"].as_array().ok_or("COLORS_MISSING")?;
    let width = u32::try_from(colors.len()).map_err(|e| e.to_string())?;
    if width == 0 || width > 4096 { return Err("COLOR_COUNT_OUT_OF_RANGE".into()); }
    let mut bytes = Vec::with_capacity(colors.len() * 16);
    for row in colors {
        let samples=row["sampleF32Bits"].as_array().ok_or("SAMPLES_MISSING")?;if samples.len()!=4{return Err("FOUR_SAMPLES_REQUIRED".into());}
        for sample in samples{
        let bits = sample.as_array().ok_or("COLOR_BITS_MISSING")?;
        if bits.len() != 4 { return Err("COLOR_BITS_LENGTH".into()); }
        for bit in bits {
            let n = u32::try_from(bit.as_u64().ok_or("COLOR_BIT_TYPE")?).map_err(|e| e.to_string())?;
            let value = f32::from_bits(n);
            if !value.is_finite() || !(0.0..=1.0).contains(&value) { return Err("COLOR_VALUE_INVALID".into()); }
            bytes.extend_from_slice(&n.to_le_bytes());
        }
        }
    }
    let mut descriptor = wgpu::InstanceDescriptor::new_without_display_handle();
    descriptor.backends = wgpu::Backends::VULKAN;
    let instance = wgpu::Instance::new(descriptor);
    let adapter = instance.request_adapter(&wgpu::RequestAdapterOptions::default()).await.map_err(|e| e.to_string())?;
    let info = adapter.get_info();
    if !matches!(info.device_type, wgpu::DeviceType::DiscreteGpu | wgpu::DeviceType::IntegratedGpu) || info.backend != wgpu::Backend::Vulkan {
        return Err("ACTUAL_HARDWARE_VULKAN_REQUIRED".into());
    }
    let capability_rows: Vec<_> = [wgpu::TextureFormat::Rgba32Float,wgpu::TextureFormat::Rgba16Float,wgpu::TextureFormat::Rgba8Unorm,wgpu::TextureFormat::Rgba8UnormSrgb,wgpu::TextureFormat::Bgra8UnormSrgb]
        .into_iter().map(|format| {
            let f=adapter.get_texture_format_features(format);
            serde_json::json!({"format":format!("{format:?}"),"allowedUsages":format!("{:?}",f.allowed_usages),"flags":format!("{:?}",f.flags),
                "fourSamples":f.flags.sample_count_supported(4),"resolve":f.flags.contains(wgpu::TextureFormatFeatureFlags::MULTISAMPLE_RESOLVE),
                "blendable":f.flags.contains(wgpu::TextureFormatFeatureFlags::BLENDABLE)})
        }).collect();
    eprintln!("color-output-format-support {}",serde_json::json!({"adapter":format!("{info:?}"),"formats":capability_rows,"adapterFeatures":format!("{:?}",adapter.features())}));
    let required_features=wgpu::Features::TEXTURE_ADAPTER_SPECIFIC_FORMAT_FEATURES;
    if !adapter.features().contains(required_features){return Err("ADAPTER_SPECIFIC_FORMAT_FEATURE_REQUIRED".into());}
    let (device, queue) = adapter.request_device(&wgpu::DeviceDescriptor { required_features, ..Default::default() }).await.map_err(|e| e.to_string())?;
    let buffer = device.create_buffer_init(&wgpu::util::BufferInitDescriptor { label: Some("exact-color-input-bits"), contents: &bytes, usage: wgpu::BufferUsages::STORAGE });
    let layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
        label: None,
        entries: &[wgpu::BindGroupLayoutEntry { binding: 0, visibility: wgpu::ShaderStages::FRAGMENT,
            ty: wgpu::BindingType::Buffer { ty: wgpu::BufferBindingType::Storage { read_only: true }, has_dynamic_offset: false, min_binding_size: None }, count: None }],
    });
    let group = device.create_bind_group(&wgpu::BindGroupDescriptor { label: None, layout: &layout,
        entries: &[wgpu::BindGroupEntry { binding: 0, resource: buffer.as_entire_binding() }] });
    let pipeline_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor { label: None, bind_group_layouts: &[Some(&layout)], immediate_size: 0 });
    let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor { label: Some("constant-storage-color-output"), source: wgpu::ShaderSource::Wgsl(Cow::Borrowed(SHADER)) });
    let mut reports = Vec::new();
    for (name, format, stride) in [
        ("rgba32float", wgpu::TextureFormat::Rgba32Float, 16),
        ("rgba8unorm", wgpu::TextureFormat::Rgba8Unorm, 4),
        ("rgba8unorm-srgb", wgpu::TextureFormat::Rgba8UnormSrgb, 4),
        ("bgra8unorm-srgb", wgpu::TextureFormat::Bgra8UnormSrgb, 4),
    ] {
        let capabilities = adapter.get_texture_format_features(format);
        if !capabilities.allowed_usages.contains(wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC) {
            return Err(format!("REQUIRED_FORMAT_UNAVAILABLE: {name}"));
        }
        if !capabilities.flags.sample_count_supported(SAMPLE_COUNT) || !capabilities.flags.contains(wgpu::TextureFormatFeatureFlags::MULTISAMPLE_RESOLVE) {
            return Err(format!("FOUR_SAMPLE_FLOAT_FORMAT_UNAVAILABLE: {name}"));
        }
        let extent = wgpu::Extent3d { width, height: 1, depth_or_array_layers: 1 };
        let texture = device.create_texture(&wgpu::TextureDescriptor { label: Some(name), size: extent, mip_level_count: 1, sample_count: 1,
            dimension: wgpu::TextureDimension::D2, format, usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC, view_formats: &[] });
        let view = texture.create_view(&Default::default());
        let linear_format=match format{wgpu::TextureFormat::Rgba8UnormSrgb=>wgpu::TextureFormat::Rgba8Unorm,wgpu::TextureFormat::Bgra8UnormSrgb=>wgpu::TextureFormat::Bgra8Unorm,_=>format};
        let view_formats=if linear_format!=format{vec![linear_format]}else{vec![]};
        let multisampled = device.create_texture(&wgpu::TextureDescriptor {label:Some("four-sample-color"),size:extent,mip_level_count:1,sample_count:SAMPLE_COUNT,
            dimension:wgpu::TextureDimension::D2,format,usage:wgpu::TextureUsages::RENDER_ATTACHMENT|wgpu::TextureUsages::TEXTURE_BINDING,view_formats:&view_formats});
        let msaa_view=multisampled.create_view(&Default::default());
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some(name), layout: Some(&pipeline_layout),
            vertex: wgpu::VertexState { module: &shader, entry_point: Some("vs"), buffers: &[], compilation_options: Default::default() },
            fragment: Some(wgpu::FragmentState { module: &shader, entry_point: Some("fs"), targets: &[Some(wgpu::ColorTargetState { format, blend: None, write_mask: wgpu::ColorWrites::ALL })], compilation_options: Default::default() }),
            primitive: wgpu::PrimitiveState::default(), depth_stencil: None, multisample: wgpu::MultisampleState {count:SAMPLE_COUNT,..Default::default()}, multiview_mask: None, cache: None,
        });
        let row_bytes = (width * stride).div_ceil(256) * 256;
        let readback = device.create_buffer(&wgpu::BufferDescriptor { label: Some(name), size: row_bytes.into(), usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false });
        let mut encoder = device.create_command_encoder(&Default::default());
        {
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some(name), color_attachments: &[Some(wgpu::RenderPassColorAttachment { view: &msaa_view, depth_slice: None, resolve_target: Some(&view),
                    ops: wgpu::Operations { load: wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT), store: wgpu::StoreOp::Store } })],
                depth_stencil_attachment: None, timestamp_writes: None, occlusion_query_set: None, multiview_mask: None,
            });
            pass.set_pipeline(&pipeline); pass.set_bind_group(0, &group, &[]); pass.draw(0..3, 0..1);
        }
        encoder.copy_texture_to_buffer(texture.as_image_copy(), wgpu::TexelCopyBufferInfo { buffer: &readback,
            layout: wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(row_bytes), rows_per_image: None } }, extent);
        queue.submit(Some(encoder.finish()));
        let (tx, rx) = std::sync::mpsc::channel();
        readback.slice(..).map_async(wgpu::MapMode::Read, move |r| { let _ = tx.send(r); });
        device.poll(wgpu::PollType::wait_indefinitely()).map_err(|e| e.to_string())?;
        rx.recv_timeout(Duration::from_secs(10)).map_err(|e| e.to_string())?.map_err(|e| e.to_string())?;
        let mapped = readback.slice(..).get_mapped_range().map_err(|e| e.to_string())?;
        let raw = &mapped[..(width * stride) as usize];
        // Varied samples resolve numerically;the separately extracted float samples retain original bits.

        std::fs::write(output.join(format!("{name}.raw")), raw).map_err(|e| e.to_string())?;
        reports.push(serde_json::json!({"name":name,"format":format!("{format:?}"),"width":width,"height":1,"rawBytes":raw.len(),"rowPitch":row_bytes,
                                      "inputSamplesExtractedSeparately":true,"sampleCount":SAMPLE_COUNT,"blend":false}));
        drop(mapped); readback.unmap();
        capture_samples(&device,&queue,&multisampled,linear_format,width,name,output)?;
    }
    Ok(serde_json::json!({"identity":"r16-neutral-gpu-msaa-resolve-format/1","status":"PASS_NEUTRAL_MSAA_COLOR_OUTPUT_CAPTURE_ONLY",
        "adapter":format!("{info:?}"),"colors":width,"shader":SHADER,"formats":reports,"formatCapabilities":capability_rows,"requiredFeatures":format!("{required_features:?}"),
        "scope":"Exact varied per-sample f32 colors to four formats;capture both resolved bytes and stored samples through compatible non-sRGB view. No source textures,lighting,deformation or blending. Private neutral stage diagnostic only."}))
}

fn capture_samples(device:&wgpu::Device,queue:&wgpu::Queue,texture:&wgpu::Texture,format:wgpu::TextureFormat,width:u32,name:&str,output:&Path)->Result<(),String>{
    let source=texture.create_view(&wgpu::TextureViewDescriptor{format:Some(format),..Default::default()});
    let layout=device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor{label:None,entries:&[wgpu::BindGroupLayoutEntry{binding:0,visibility:wgpu::ShaderStages::FRAGMENT,
        ty:wgpu::BindingType::Texture{sample_type:wgpu::TextureSampleType::Float{filterable:false},view_dimension:wgpu::TextureViewDimension::D2,multisampled:true},count:None}]});
    let group=device.create_bind_group(&wgpu::BindGroupDescriptor{label:None,layout:&layout,entries:&[wgpu::BindGroupEntry{binding:0,resource:wgpu::BindingResource::TextureView(&source)}]});
    let shader=device.create_shader_module(wgpu::ShaderModuleDescriptor{label:None,source:wgpu::ShaderSource::Wgsl(Cow::Borrowed(r#"
@group(0) @binding(0) var t:texture_multisampled_2d<f32>;
@vertex fn vs(@builtin(vertex_index) i:u32)->@builtin(position) vec4<f32>{
 var p=vec2<f32>(-1.,-1.);if i==1u{p=vec2<f32>(3.,-1.);}if i==2u{p=vec2<f32>(-1.,3.);}return vec4<f32>(p,0.,1.);
}
@fragment fn fs(@builtin(position) p:vec4<f32>)->@location(0) vec4<f32>{return textureLoad(t,vec2<i32>(i32(p.x),0),i32(p.y));}
"#))});
    let pl=device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor{label:None,bind_group_layouts:&[Some(&layout)],immediate_size:0});
    let pipeline=device.create_render_pipeline(&wgpu::RenderPipelineDescriptor{label:None,layout:Some(&pl),
        vertex:wgpu::VertexState{module:&shader,entry_point:Some("vs"),buffers:&[],compilation_options:Default::default()},
        fragment:Some(wgpu::FragmentState{module:&shader,entry_point:Some("fs"),targets:&[Some(wgpu::ColorTargetState{format:wgpu::TextureFormat::Rgba32Float,blend:None,write_mask:wgpu::ColorWrites::ALL})],compilation_options:Default::default()}),
        primitive:Default::default(),depth_stencil:None,multisample:Default::default(),multiview_mask:None,cache:None});
    let size=wgpu::Extent3d{width,height:4,depth_or_array_layers:1};
    let target=device.create_texture(&wgpu::TextureDescriptor{label:None,size,mip_level_count:1,sample_count:1,dimension:wgpu::TextureDimension::D2,format:wgpu::TextureFormat::Rgba32Float,
        usage:wgpu::TextureUsages::RENDER_ATTACHMENT|wgpu::TextureUsages::COPY_SRC,view_formats:&[]});
    let view=target.create_view(&Default::default());let pitch=(width*16).div_ceil(256)*256;
    let readback=device.create_buffer(&wgpu::BufferDescriptor{label:None,size:u64::from(pitch)*4,usage:wgpu::BufferUsages::COPY_DST|wgpu::BufferUsages::MAP_READ,mapped_at_creation:false});
    let mut encoder=device.create_command_encoder(&Default::default());
    {let mut pass=encoder.begin_render_pass(&wgpu::RenderPassDescriptor{label:None,color_attachments:&[Some(wgpu::RenderPassColorAttachment{view:&view,depth_slice:None,resolve_target:None,
        ops:wgpu::Operations{load:wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT),store:wgpu::StoreOp::Store}})],depth_stencil_attachment:None,timestamp_writes:None,occlusion_query_set:None,multiview_mask:None});
    pass.set_pipeline(&pipeline);pass.set_bind_group(0,&group,&[]);pass.draw(0..3,0..1);}
    encoder.copy_texture_to_buffer(target.as_image_copy(),wgpu::TexelCopyBufferInfo{buffer:&readback,layout:wgpu::TexelCopyBufferLayout{offset:0,bytes_per_row:Some(pitch),rows_per_image:None}},size);
    queue.submit(Some(encoder.finish()));let(tx,rx)=std::sync::mpsc::channel();
    readback.slice(..).map_async(wgpu::MapMode::Read,move|r|{let _=tx.send(r);});device.poll(wgpu::PollType::wait_indefinitely()).map_err(|e|e.to_string())?;
    rx.recv_timeout(Duration::from_secs(10)).map_err(|e|e.to_string())?.map_err(|e|e.to_string())?;
    let mapped=readback.slice(..).get_mapped_range().map_err(|e|e.to_string())?;let mut bytes=Vec::new();
    for row in mapped.chunks_exact(pitch as usize){bytes.extend_from_slice(&row[..(width*16)as usize]);}
    assert_eq!(bytes.len(),(width*4*16)as usize);std::fs::write(output.join(format!("{name}-stored-samples-f32.raw")),bytes).map_err(|e|e.to_string())?;
    drop(mapped);readback.unmap();Ok(())
}
