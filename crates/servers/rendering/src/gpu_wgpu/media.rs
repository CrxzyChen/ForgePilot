//! Rendering-owned display texture. CPU frame ownership never becomes World state.
use ai_game_core::media::{Frame,Origin};
#[derive(Debug)]
struct Texture {texture:wgpu::Texture,bind:wgpu::BindGroup,width:u32,height:u32,origin:Origin}
#[derive(Debug)]
struct Pipeline {pipeline:wgpu::RenderPipeline,layout:wgpu::BindGroupLayout,sampler:wgpu::Sampler}
#[derive(Debug,Default)]
pub(crate) struct Media {pipeline:Option<Pipeline>,texture:Option<Texture>,generation:u64,sequence:u64,uploads:u64,draws:u64,retired:u64}
impl Media {
    pub(crate) fn clear(&mut self,generation:u64)->Result<(),String>{
        if generation<self.generation{return Err("MEDIA_GPU_STALE_GENERATION".into());}
        self.generation=generation;self.sequence=0;if self.texture.take().is_some(){self.retired+=1;}Ok(())
    }
    pub(crate) fn private(&self)->bool{self.texture.as_ref().is_some_and(|t|t.origin==Origin::Camera)}
    pub(crate) fn report(&self)->serde_json::Value{serde_json::json!({"generation":self.generation,"sequence":self.sequence,"uploads":self.uploads,"draws":self.draws,"retired":self.retired,"live":self.texture.is_some()})}
    pub(crate) fn upload(&mut self,device:&wgpu::Device,queue:&wgpu::Queue,format:wgpu::TextureFormat,frame:Frame)->Result<(),String>{
        frame.validate()?;
        if frame.generation<self.generation||(frame.generation==self.generation&&frame.sequence<=self.sequence){return Err("MEDIA_GPU_STALE_FRAME".into());}
        if frame.generation!=self.generation {self.clear(frame.generation)?;}
        if self.pipeline.is_none(){self.pipeline=Some(Pipeline::new(device,format));}
        let p=self.pipeline.as_ref().unwrap();
        if self.texture.as_ref().is_none_or(|t|t.width!=frame.width||t.height!=frame.height){
            if self.texture.take().is_some(){self.retired+=1;}
            let texture=device.create_texture(&wgpu::TextureDescriptor{label:Some("media-frame"),size:wgpu::Extent3d{width:frame.width,height:frame.height,depth_or_array_layers:1},mip_level_count:1,sample_count:1,dimension:wgpu::TextureDimension::D2,format:wgpu::TextureFormat::Rgba8UnormSrgb,usage:wgpu::TextureUsages::COPY_DST|wgpu::TextureUsages::TEXTURE_BINDING,view_formats:&[]});
            let view=texture.create_view(&Default::default());
            let bind=device.create_bind_group(&wgpu::BindGroupDescriptor{label:Some("media-frame"),layout:&p.layout,entries:&[wgpu::BindGroupEntry{binding:0,resource:wgpu::BindingResource::TextureView(&view)},wgpu::BindGroupEntry{binding:1,resource:wgpu::BindingResource::Sampler(&p.sampler)}]});
            self.texture=Some(Texture{texture,bind,width:frame.width,height:frame.height,origin:frame.origin});
        }
        let texture=self.texture.as_mut().unwrap();texture.origin=frame.origin;
        queue.write_texture(wgpu::TexelCopyTextureInfo{texture:&texture.texture,mip_level:0,origin:wgpu::Origin3d::ZERO,aspect:wgpu::TextureAspect::All},&frame.rgba,wgpu::TexelCopyBufferLayout{offset:0,bytes_per_row:Some(frame.width*4),rows_per_image:Some(frame.height)},wgpu::Extent3d{width:frame.width,height:frame.height,depth_or_array_layers:1});
        self.sequence=frame.sequence;self.uploads+=1;Ok(())
    }
    pub(crate) fn draw(&mut self,encoder:&mut wgpu::CommandEncoder,target:&wgpu::TextureView,extent:[u32;2]){
        let(Some(p),Some(t))=(&self.pipeline,&self.texture)else{return;};
        let scale=(320f32/t.width as f32).min(extent[0]as f32/t.width as f32).min(extent[1]as f32/t.height as f32);let w=t.width as f32*scale;let h=t.height as f32*scale;
        let mut pass=encoder.begin_render_pass(&wgpu::RenderPassDescriptor{label:Some("media-view"),color_attachments:&[Some(wgpu::RenderPassColorAttachment{view:target,resolve_target:None,depth_slice:None,ops:wgpu::Operations{load:wgpu::LoadOp::Load,store:wgpu::StoreOp::Store}})],depth_stencil_attachment:None,timestamp_writes:None,occlusion_query_set:None,multiview_mask:None});
        pass.set_viewport(extent[0]as f32-w,0.,w,h,0.,1.);pass.set_pipeline(&p.pipeline);pass.set_bind_group(0,&t.bind,&[]);pass.draw(0..3,0..1);self.draws+=1;
    }
}
impl Pipeline {
    fn new(device:&wgpu::Device,format:wgpu::TextureFormat)->Self{
        let layout=device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor{label:Some("media-view"),entries:&[wgpu::BindGroupLayoutEntry{binding:0,visibility:wgpu::ShaderStages::FRAGMENT,ty:wgpu::BindingType::Texture{sample_type:wgpu::TextureSampleType::Float{filterable:true},view_dimension:wgpu::TextureViewDimension::D2,multisampled:false},count:None},wgpu::BindGroupLayoutEntry{binding:1,visibility:wgpu::ShaderStages::FRAGMENT,ty:wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),count:None}]});
        let pipeline_layout=device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor{label:Some("media-view"),bind_group_layouts:&[Some(&layout)],immediate_size:0});
        let shader=device.create_shader_module(wgpu::ShaderModuleDescriptor{label:Some("media-view"),source:wgpu::ShaderSource::Wgsl(include_str!("media.wgsl").into())});
        let pipeline=device.create_render_pipeline(&wgpu::RenderPipelineDescriptor{label:Some("media-view"),layout:Some(&pipeline_layout),vertex:wgpu::VertexState{module:&shader,entry_point:Some("vs"),compilation_options:Default::default(),buffers:&[]},fragment:Some(wgpu::FragmentState{module:&shader,entry_point:Some("fs"),compilation_options:Default::default(),targets:&[Some(wgpu::ColorTargetState{format,blend:None,write_mask:wgpu::ColorWrites::ALL})]}),primitive:Default::default(),depth_stencil:None,multisample:Default::default(),multiview_mask:None,cache:None});
        let sampler=device.create_sampler(&wgpu::SamplerDescriptor{label:Some("media-view"),mag_filter:wgpu::FilterMode::Linear,min_filter:wgpu::FilterMode::Linear,..Default::default()});Self{pipeline,layout,sampler}
    }
}
