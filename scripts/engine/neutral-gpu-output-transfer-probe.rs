//! Private final transfer stage fed by exact recorded current-renderer linear frames.
use std::{borrow::Cow, path::Path, time::Duration};
const SHADER: &str = r#"
@group(0) @binding(0) var t:texture_2d<f32>;
@vertex fn vs(@builtin(vertex_index) i:u32)->@builtin(position) vec4<f32>{
  var xy=vec2<f32>(-1.0,-1.0);
  if(i==1u){xy=vec2<f32>(3.0,-1.0);} if(i==2u){xy=vec2<f32>(-1.0,3.0);}
  return vec4<f32>(xy,0.0,1.0);
}
@fragment fn fs(@builtin(position) p:vec4<f32>)->@location(0) vec4<f32>{
  let v=clamp(textureLoad(t,vec2<i32>(p.xy),0),vec4<f32>(0.0),vec4<f32>(1.0));
  let rgb=select(1.055*pow(v.rgb,vec3<f32>(1.0/2.4))-vec3<f32>(0.055),12.92*v.rgb,v.rgb<=vec3<f32>(0.0031308));
  return floor(vec4<f32>(rgb,v.a)*255.0+0.5)/255.0;
}
"#;
fn main(){
    let args:Vec<_>=std::env::args_os().collect();assert_eq!(args.len(),3);
    match pollster::block_on(run(Path::new(&args[1]),Path::new(&args[2]))){
        Ok(v)=>println!("{v}"),Err(e)=>{println!("{}",serde_json::json!({"status":"FAIL","error":e}));std::process::exit(1);}
    }
}
async fn run(input:&Path,output:&Path)->Result<serde_json::Value,String>{
    let data:serde_json::Value=serde_json::from_slice(&std::fs::read(input).map_err(|e|e.to_string())?).map_err(|e|e.to_string())?;
    let frames=data["frames"].as_array().ok_or("FRAMES_MISSING")?;if frames.len()!=5{return Err("EXPECTED_FIVE_FRAMES".into());}
    let mut descriptor=wgpu::InstanceDescriptor::new_without_display_handle();descriptor.backends=wgpu::Backends::VULKAN;
    let instance=wgpu::Instance::new(descriptor);let adapter=instance.request_adapter(&wgpu::RequestAdapterOptions::default()).await.map_err(|e|e.to_string())?;
    let info=adapter.get_info();if !matches!(info.device_type,wgpu::DeviceType::DiscreteGpu|wgpu::DeviceType::IntegratedGpu)||info.backend!=wgpu::Backend::Vulkan{return Err("ACTUAL_HARDWARE_VULKAN_REQUIRED".into());}
    let(device,queue)=adapter.request_device(&wgpu::DeviceDescriptor::default()).await.map_err(|e|e.to_string())?;
    let layout=device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor{label:None,entries:&[
        wgpu::BindGroupLayoutEntry{binding:0,visibility:wgpu::ShaderStages::FRAGMENT,ty:wgpu::BindingType::Texture{sample_type:wgpu::TextureSampleType::Float{filterable:false},view_dimension:wgpu::TextureViewDimension::D2,multisampled:false},count:None}
    ]});
    let pipeline_layout=device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor{label:None,bind_group_layouts:&[Some(&layout)],immediate_size:0});
    let shader=device.create_shader_module(wgpu::ShaderModuleDescriptor{label:Some("explicit-linear-to-srgb-byte-output"),source:wgpu::ShaderSource::Wgsl(Cow::Borrowed(SHADER))});
    let pipeline=device.create_render_pipeline(&wgpu::RenderPipelineDescriptor{label:Some("explicit-byte-output"),layout:Some(&pipeline_layout),
        vertex:wgpu::VertexState{module:&shader,entry_point:Some("vs"),buffers:&[],compilation_options:Default::default()},
        fragment:Some(wgpu::FragmentState{module:&shader,entry_point:Some("fs"),targets:&[Some(wgpu::ColorTargetState{format:wgpu::TextureFormat::Bgra8Unorm,blend:None,write_mask:wgpu::ColorWrites::ALL})],compilation_options:Default::default()}),
        primitive:wgpu::PrimitiveState::default(),depth_stencil:None,multisample:Default::default(),multiview_mask:None,cache:None});
    let extent=wgpu::Extent3d{width:640,height:480,depth_or_array_layers:1};let mut reports=Vec::new();
    for frame in frames{
        let name=frame["name"].as_str().ok_or("FRAME_NAME")?;
        if !["rest","morph-motion","expression-blink","expression-smile","expression-jaw-open"].contains(&name){return Err("FRAME_NAME_INVALID".into());}
        let bytes=std::fs::read(frame["raw"].as_str().ok_or("FRAME_PATH")?).map_err(|e|e.to_string())?;
        if bytes.len()!=4915200{return Err("SOURCE_FLOAT_FRAME_INCOMPLETE".into());}
        let source=device.create_texture(&wgpu::TextureDescriptor{label:Some(name),size:extent,mip_level_count:1,sample_count:1,dimension:wgpu::TextureDimension::D2,
            format:wgpu::TextureFormat::Rgba32Float,usage:wgpu::TextureUsages::TEXTURE_BINDING|wgpu::TextureUsages::COPY_DST,view_formats:&[]});
        queue.write_texture(source.as_image_copy(),&bytes,wgpu::TexelCopyBufferLayout{offset:0,bytes_per_row:Some(10240),rows_per_image:Some(480)},extent);
        let source_view=source.create_view(&Default::default());let group=device.create_bind_group(&wgpu::BindGroupDescriptor{label:Some(name),layout:&layout,
            entries:&[wgpu::BindGroupEntry{binding:0,resource:wgpu::BindingResource::TextureView(&source_view)}]});
        let target=device.create_texture(&wgpu::TextureDescriptor{label:Some(name),size:extent,mip_level_count:1,sample_count:1,dimension:wgpu::TextureDimension::D2,
            format:wgpu::TextureFormat::Bgra8Unorm,usage:wgpu::TextureUsages::RENDER_ATTACHMENT|wgpu::TextureUsages::COPY_SRC,view_formats:&[]});
        let view=target.create_view(&Default::default());let readback=device.create_buffer(&wgpu::BufferDescriptor{label:Some(name),size:1228800,usage:wgpu::BufferUsages::MAP_READ|wgpu::BufferUsages::COPY_DST,mapped_at_creation:false});
        let mut encoder=device.create_command_encoder(&Default::default());{
            let mut pass=encoder.begin_render_pass(&wgpu::RenderPassDescriptor{label:Some(name),color_attachments:&[Some(wgpu::RenderPassColorAttachment{view:&view,depth_slice:None,resolve_target:None,
                ops:wgpu::Operations{load:wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT),store:wgpu::StoreOp::Store}})],depth_stencil_attachment:None,timestamp_writes:None,occlusion_query_set:None,multiview_mask:None});
            pass.set_pipeline(&pipeline);pass.set_bind_group(0,&group,&[]);pass.draw(0..3,0..1);
        }
        encoder.copy_texture_to_buffer(target.as_image_copy(),wgpu::TexelCopyBufferInfo{buffer:&readback,layout:wgpu::TexelCopyBufferLayout{offset:0,bytes_per_row:Some(2560),rows_per_image:Some(480)}},extent);
        queue.submit(Some(encoder.finish()));let(tx,rx)=std::sync::mpsc::channel();readback.slice(..).map_async(wgpu::MapMode::Read,move|r|{let _=tx.send(r);});
        device.poll(wgpu::PollType::wait_indefinitely()).map_err(|e|e.to_string())?;rx.recv_timeout(Duration::from_secs(10)).map_err(|e|e.to_string())?.map_err(|e|e.to_string())?;
        let mapped=readback.slice(..).get_mapped_range().map_err(|e|e.to_string())?;let rgba:Vec<u8>=mapped.chunks_exact(4).flat_map(|p|[p[2],p[1],p[0],p[3]]).collect();
        if rgba.len()!=1228800{return Err("OUTPUT_BYTE_FRAME_INCOMPLETE".into());}
        std::fs::write(output.join(format!("{name}.rgba8.raw")),&rgba).map_err(|e|e.to_string())?;
        reports.push(serde_json::json!({"name":name,"sourceFormat":"Rgba32Float","format":"Bgra8Unorm","width":640,"height":480,"sampleCount":1,"blend":false,"rawBytes":rgba.len(),"rowPitch":2560,"rawChannelOrder":"RGBA"}));
        drop(mapped);readback.unmap();
    }
    Ok(serde_json::json!({"identity":"r16-neutral-gpu-output-transfer/1","status":"PASS_EXPLICIT_GPU_OUTPUT_TRANSFER_CAPTURE_ONLY","adapter":format!("{info:?}"),"shader":SHADER,"formats":reports,
        "scope":"Exact recorded private current-sceneFloat32 frames uploaded to integer textureLoad;explicit sRGB transfer/byte quantization toBgra8Unorm. Standalone terminal stage;not an integrated ordinary renderer,presented frame,source texture cost or performance qualification."}))
}
