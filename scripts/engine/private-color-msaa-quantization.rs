//! Private device-owned color targets and bounded diagnostic GPU timestamps.
use std::{borrow::Cow, cell::Cell};
use serde_json::{Value, json};

#[derive(Debug)]
pub struct Targets {
    pub linear: wgpu::Texture,
    pub output: Option<wgpu::Texture>,
    output_view: Option<wgpu::TextureView>,
    group: Option<wgpu::BindGroup>,
    layout: Option<wgpu::BindGroupLayout>,
    pipeline: Option<wgpu::RenderPipeline>,
    pub generations: u32,
    passes: Cell<u64>,
    pub explicit: bool,
}
impl Targets {
    pub fn new(device:&wgpu::Device,config:&wgpu::SurfaceConfiguration,explicit:bool,msaa_view:&wgpu::TextureView)->Self{
        let (layout,pipeline)=if explicit {
        let layout=device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor{label:Some("private-transfer-source"),entries:&[
            wgpu::BindGroupLayoutEntry{binding:0,visibility:wgpu::ShaderStages::FRAGMENT,
                ty:wgpu::BindingType::Texture{sample_type:wgpu::TextureSampleType::Float{filterable:false},view_dimension:wgpu::TextureViewDimension::D2,multisampled:true},count:None}
        ]});
        let pipeline_layout=device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor{label:None,bind_group_layouts:&[Some(&layout)],immediate_size:0});
        let shader=device.create_shader_module(wgpu::ShaderModuleDescriptor{label:Some("private-explicit-transfer"),source:wgpu::ShaderSource::Wgsl(Cow::Borrowed(include_str!("private-color-msaa-quantization.wgsl")))});
        let pipeline=device.create_render_pipeline(&wgpu::RenderPipelineDescriptor{label:Some("private-explicit-transfer"),layout:Some(&pipeline_layout),
            vertex:wgpu::VertexState{module:&shader,entry_point:Some("vs"),buffers:&[],compilation_options:Default::default()},
            fragment:Some(wgpu::FragmentState{module:&shader,entry_point:Some("fs"),targets:&[Some(wgpu::ColorTargetState{format:wgpu::TextureFormat::Bgra8Unorm,blend:None,write_mask:wgpu::ColorWrites::ALL})],compilation_options:Default::default()}),
            primitive:wgpu::PrimitiveState::default(),depth_stencil:None,multisample:Default::default(),multiview_mask:None,cache:None});
        (Some(layout),Some(pipeline))
        } else {(None,None)};
        let (linear,output,output_view,group)=Self::allocate(device,config,layout.as_ref(),msaa_view);
        Self{linear,output,output_view,group,layout,pipeline,generations:1,passes:Cell::new(0),explicit}
    }
    fn allocate(device:&wgpu::Device,config:&wgpu::SurfaceConfiguration,layout:Option<&wgpu::BindGroupLayout>,msaa_view:&wgpu::TextureView)->(wgpu::Texture,Option<wgpu::Texture>,Option<wgpu::TextureView>,Option<wgpu::BindGroup>){
        let size=wgpu::Extent3d{width:config.width,height:config.height,depth_or_array_layers:1};
        let linear=device.create_texture(&wgpu::TextureDescriptor{label:Some("private-owned-linear-color"),size,mip_level_count:1,sample_count:1,
            dimension:wgpu::TextureDimension::D2,format:config.format,usage:wgpu::TextureUsages::RENDER_ATTACHMENT|wgpu::TextureUsages::COPY_SRC|wgpu::TextureUsages::TEXTURE_BINDING,view_formats:&[]});
        let(output,output_view,group)=if let Some(layout)=layout {
        let output=device.create_texture(&wgpu::TextureDescriptor{label:Some("private-owned-byte-color"),size,mip_level_count:1,sample_count:1,
            dimension:wgpu::TextureDimension::D2,format:wgpu::TextureFormat::Bgra8Unorm,usage:wgpu::TextureUsages::RENDER_ATTACHMENT|wgpu::TextureUsages::COPY_SRC,view_formats:&[]});
        let output_view=output.create_view(&Default::default());
        let group=device.create_bind_group(&wgpu::BindGroupDescriptor{label:Some("private-owned-transfer-binding"),layout,
            entries:&[wgpu::BindGroupEntry{binding:0,resource:wgpu::BindingResource::TextureView(msaa_view)}]});
        (Some(output),Some(output_view),Some(group))
        }else{(None,None,None)};
        (linear,output,output_view,group)
    }
    pub fn resize(&mut self,device:&wgpu::Device,config:&wgpu::SurfaceConfiguration,msaa_view:&wgpu::TextureView){
        // The caller recreates MSAA even at equal dimensions; renew its binding on every resize.
        let (linear,output,output_view,group)=Self::allocate(device,config,self.layout.as_ref(),msaa_view);
        self.linear=linear;self.output=output;self.output_view=output_view;self.group=group;self.generations+=1;
    }
    pub fn encode(&self,encoder:&mut wgpu::CommandEncoder,meter:Option<&Meter>){
        if !self.explicit{return;}
        if let Some(m)=meter{m.transfer_begin(encoder);}
        {
            let mut pass=encoder.begin_render_pass(&wgpu::RenderPassDescriptor{label:Some("private-integrated-explicit-transfer"),
                color_attachments:&[Some(wgpu::RenderPassColorAttachment{view:self.output_view.as_ref().expect("explicit output"),depth_slice:None,resolve_target:None,
                    ops:wgpu::Operations{load:wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT),store:wgpu::StoreOp::Store}})],
                depth_stencil_attachment:None,timestamp_writes:None,occlusion_query_set:None,multiview_mask:None});
            pass.set_pipeline(self.pipeline.as_ref().expect("explicit pipeline"));pass.set_bind_group(0,self.group.as_ref().expect("explicit group"),&[]);pass.draw(0..3,0..1);
        }
        if let Some(m)=meter{m.transfer_end(encoder);}
        self.passes.set(self.passes.get()+1);
    }
    pub fn capture_texture(&self)->&wgpu::Texture{self.output.as_ref().unwrap_or(&self.linear)}
    pub fn work(&self)->Value{
        json!({"pipelineCreations":if self.explicit{1}else{0},"targetGenerations":self.generations,"bindGroupCreations":if self.explicit{self.generations}else{0},
            "explicitTransferPasses":self.passes.get(),"width":self.linear.width(),"height":self.linear.height(),
            "sourceFormat":format!("{:?}",self.linear.format()),"outputFormat":if self.explicit{"Bgra8Unorm"}else{"unused"},
            "linearTargetBytes":u64::from(self.linear.width())*u64::from(self.linear.height())*match self.linear.format(){wgpu::TextureFormat::Rgba32Float=>16,wgpu::TextureFormat::Rgba16Float=>8,_=>4},
            "outputTargetBytes":self.output.as_ref().map_or(0,|t|u64::from(t.width())*u64::from(t.height())*4),
            "sourceBinding":"four-sample float attachment;encode-quantize-decode each final sample before resolve","sourceToOutputCpuReadbacks":0,"sourceToOutputCpuUploads":0,
            "scope":"Private device-local target/bind/pipeline allocations only;baseline allocates no output target or transfer pipeline. Not driver residency or process peak."})
    }
}

#[derive(Debug)]
pub struct Meter {query:wgpu::QuerySet,frame:Cell<u32>,limit:u32,explicit:bool}
impl Meter {
    pub fn new(device:&wgpu::Device,limit:u32,explicit:bool)->Self{
        assert!(limit>0&&limit*4<=wgpu::QUERY_SET_MAX_QUERIES);
        Self{query:device.create_query_set(&wgpu::QuerySetDescriptor{label:Some("private-bounded-render-and-transfer-timestamps"),ty:wgpu::QueryType::Timestamp,count:limit*if explicit{4}else{2}}),frame:Cell::new(0),limit,explicit}
    }
    pub fn frames(&self)->u32{self.frame.get()}
    fn stride(&self)->u32{if self.explicit{4}else{2}}
    fn slot(&self)->u32{assert!(self.frame.get()<self.limit);self.frame.get()*self.stride()}
    pub fn begin(&self,encoder:&mut wgpu::CommandEncoder){encoder.write_timestamp(&self.query,self.slot());}
    pub fn transfer_begin(&self,encoder:&mut wgpu::CommandEncoder){assert!(self.explicit);encoder.write_timestamp(&self.query,self.slot()+2);}
    pub fn transfer_end(&self,encoder:&mut wgpu::CommandEncoder){assert!(self.explicit);encoder.write_timestamp(&self.query,self.slot()+3);}
    pub fn end(&self,encoder:&mut wgpu::CommandEncoder){encoder.write_timestamp(&self.query,self.slot()+1);self.frame.set(self.frame.get()+1);}
    pub fn finish(&self,device:&wgpu::Device,queue:&wgpu::Queue)->Result<Value,String>{
        if self.frame.get()!=self.limit{return Err("PRIVATE_GPU_SAMPLE_COUNT".into());}
        let bytes=u64::from(self.limit*self.stride())*8;
        let resolved=device.create_buffer(&wgpu::BufferDescriptor{label:None,size:bytes,usage:wgpu::BufferUsages::QUERY_RESOLVE|wgpu::BufferUsages::COPY_SRC,mapped_at_creation:false});
        let readback=device.create_buffer(&wgpu::BufferDescriptor{label:None,size:bytes,usage:wgpu::BufferUsages::COPY_DST|wgpu::BufferUsages::MAP_READ,mapped_at_creation:false});
        let mut encoder=device.create_command_encoder(&Default::default());encoder.resolve_query_set(&self.query,0..self.limit*self.stride(),&resolved,0);encoder.copy_buffer_to_buffer(&resolved,0,&readback,0,bytes);queue.submit(Some(encoder.finish()));
        let(tx,rx)=std::sync::mpsc::channel();readback.slice(..).map_async(wgpu::MapMode::Read,move|r|{let _=tx.send(r);});
        device.poll(wgpu::PollType::wait_indefinitely()).map_err(|e|e.to_string())?;rx.recv_timeout(std::time::Duration::from_secs(10)).map_err(|e|e.to_string())?.map_err(|e|e.to_string())?;
        let mapped=readback.slice(..).get_mapped_range().map_err(|e|e.to_string())?;let period=f64::from(queue.get_timestamp_period());
        if !period.is_finite()||period<=0.0{return Err("PRIVATE_GPU_PERIOD".into());}
        let mut samples=Vec::new();
        for(row,chunk)in mapped.chunks_exact(self.stride() as usize*8).enumerate(){
            let t:Vec<u64>=chunk.chunks_exact(8).map(|v|u64::from_le_bytes(v.try_into().unwrap())).collect();
            let render=t[1].checked_sub(t[0]).ok_or("PRIVATE_GPU_TIMESTAMP_ORDER")?;
            let transfer=if self.explicit{Some(t[3].checked_sub(t[2]).ok_or("PRIVATE_GPU_TIMESTAMP_ORDER")?)}else{None};
            if t[0]==0||render==0||self.explicit&&(t[2]<t[0]||t[3]>t[1]||transfer==Some(0)){return Err("PRIVATE_GPU_TIMESTAMP_COVERAGE".into());}
            samples.push(json!({"frame":row+1,"renderBegin":t[0],"renderEnd":t[1],"renderEncoderMs":render as f64*period/1_000_000.0,
                "transferBegin":if self.explicit{Some(t[2])}else{None},"transferEnd":if self.explicit{Some(t[3])}else{None},"transferMs":transfer.map(|v|v as f64*period/1_000_000.0)}));
        }
        drop(mapped);readback.unmap();
        Ok(json!({"status":"MEASURED_PRIVATE_OFFSCREEN_COMMAND_ENCODER_ONLY","timestampPeriodNs":period,"samples":samples,"singleReadbackAfterAllFrames":true,
            "scope":"Shadow/main/terminal transfer in this render encoder. Excludes earlier animation compute/CPU preparation,queue wait,presentation,compositor and whole Studio GPU qualification."}))
    }
}
