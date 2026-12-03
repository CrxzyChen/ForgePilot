//! Private first-capture readback of native stored MSAA samples; no changes to original draw/resolve/assertions.
use std::{borrow::Cow,path::Path,time::Duration,sync::atomic::{AtomicBool,Ordering}};
static CLAIMED:AtomicBool=AtomicBool::new(false);
pub fn claim_output()->Option<std::path::PathBuf>{
 let path=std::env::var_os("R16_PRIVATE_STORED_SAMPLE_OUTPUT")?;
 CLAIMED.compare_exchange(false,true,Ordering::SeqCst,Ordering::SeqCst).ok()?;
 Some(std::path::PathBuf::from(path))
}
pub fn capture_samples(device:&wgpu::Device,queue:&wgpu::Queue,texture:&wgpu::Texture,format:wgpu::TextureFormat,width:u32,height:u32,name:&str,output:&Path)->Result<(),String>{
    let source=texture.create_view(&wgpu::TextureViewDescriptor{format:Some(format),..Default::default()});
    let layout=device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor{label:None,entries:&[wgpu::BindGroupLayoutEntry{binding:0,visibility:wgpu::ShaderStages::FRAGMENT,
        ty:wgpu::BindingType::Texture{sample_type:wgpu::TextureSampleType::Float{filterable:false},view_dimension:wgpu::TextureViewDimension::D2,multisampled:true},count:None}]});
    let group=device.create_bind_group(&wgpu::BindGroupDescriptor{label:None,layout:&layout,entries:&[wgpu::BindGroupEntry{binding:0,resource:wgpu::BindingResource::TextureView(&source)}]});
    let shader=device.create_shader_module(wgpu::ShaderModuleDescriptor{label:None,source:wgpu::ShaderSource::Wgsl(Cow::Borrowed(r#"
@group(0) @binding(0) var t:texture_multisampled_2d<f32>;
@vertex fn vs(@builtin(vertex_index) i:u32)->@builtin(position) vec4<f32>{
 var p=vec2<f32>(-1.,-1.);if i==1u{p=vec2<f32>(3.,-1.);}if i==2u{p=vec2<f32>(-1.,3.);}return vec4<f32>(p,0.,1.);
}
@fragment fn fs(@builtin(position) p:vec4<f32>)->@location(0) vec4<f32>{let h=i32(textureDimensions(t).y);return textureLoad(t,vec2<i32>(i32(p.x),i32(p.y)%h),i32(p.y)/h);}
"#))});
    let pl=device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor{label:None,bind_group_layouts:&[Some(&layout)],immediate_size:0});
    let pipeline=device.create_render_pipeline(&wgpu::RenderPipelineDescriptor{label:None,layout:Some(&pl),
        vertex:wgpu::VertexState{module:&shader,entry_point:Some("vs"),buffers:&[],compilation_options:Default::default()},
        fragment:Some(wgpu::FragmentState{module:&shader,entry_point:Some("fs"),targets:&[Some(wgpu::ColorTargetState{format:wgpu::TextureFormat::Rgba8Unorm,blend:None,write_mask:wgpu::ColorWrites::ALL})],compilation_options:Default::default()}),
        primitive:Default::default(),depth_stencil:None,multisample:Default::default(),multiview_mask:None,cache:None});
    let size=wgpu::Extent3d{width,height:height*4,depth_or_array_layers:1};
    let target=device.create_texture(&wgpu::TextureDescriptor{label:None,size,mip_level_count:1,sample_count:1,dimension:wgpu::TextureDimension::D2,format:wgpu::TextureFormat::Rgba8Unorm,
        usage:wgpu::TextureUsages::RENDER_ATTACHMENT|wgpu::TextureUsages::COPY_SRC,view_formats:&[]});
    let view=target.create_view(&Default::default());let pitch=(width*4).div_ceil(256)*256;
    let readback=device.create_buffer(&wgpu::BufferDescriptor{label:None,size:u64::from(pitch)*u64::from(height)*4,usage:wgpu::BufferUsages::COPY_DST|wgpu::BufferUsages::MAP_READ,mapped_at_creation:false});
    let mut encoder=device.create_command_encoder(&Default::default());
    {let mut pass=encoder.begin_render_pass(&wgpu::RenderPassDescriptor{label:None,color_attachments:&[Some(wgpu::RenderPassColorAttachment{view:&view,depth_slice:None,resolve_target:None,
        ops:wgpu::Operations{load:wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT),store:wgpu::StoreOp::Store}})],depth_stencil_attachment:None,timestamp_writes:None,occlusion_query_set:None,multiview_mask:None});
    pass.set_pipeline(&pipeline);pass.set_bind_group(0,&group,&[]);pass.draw(0..3,0..1);}
    encoder.copy_texture_to_buffer(target.as_image_copy(),wgpu::TexelCopyBufferInfo{buffer:&readback,layout:wgpu::TexelCopyBufferLayout{offset:0,bytes_per_row:Some(pitch),rows_per_image:None}},size);
    queue.submit(Some(encoder.finish()));let(tx,rx)=std::sync::mpsc::channel();
    readback.slice(..).map_async(wgpu::MapMode::Read,move|r|{let _=tx.send(r);});device.poll(wgpu::PollType::wait_indefinitely()).map_err(|e|e.to_string())?;
    rx.recv_timeout(Duration::from_secs(10)).map_err(|e|e.to_string())?.map_err(|e|e.to_string())?;
    let mapped=readback.slice(..).get_mapped_range().map_err(|e|e.to_string())?;let mut bytes=Vec::new();
    for row in mapped.chunks_exact(pitch as usize){bytes.extend_from_slice(&row[..(width*4)as usize]);}
    assert_eq!(bytes.len(),(width*height*4*4)as usize);std::fs::write(output.join(format!("{name}-stored-samples-rgba8.raw")),bytes).map_err(|e|e.to_string())?;
    drop(mapped);readback.unmap();Ok(())
}
