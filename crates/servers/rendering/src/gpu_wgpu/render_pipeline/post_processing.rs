//! Per-view, lazy post-processing. No scene/World ownership or temporal history.
use super::super::{frame, owners, plan::Access, SCENE_FORMAT};
use crate::features::Selection;
use wgpu::util::DeviceExt;

pub(super) fn texture_bytes(width:u32,height:u32,reflections:bool,bloom:bool)->Result<u64,String> {
    let bytes=u64::from(width).checked_mul(u64::from(height)).and_then(|p|p.checked_mul(16*(u64::from(reflections)+u64::from(bloom)))).ok_or("RENDER_POST_TEXTURE_BUDGET")?;
    if width==0 || height==0 || bytes>268435456 {return Err("RENDER_POST_TEXTURE_BUDGET".into());} Ok(bytes)
}
#[derive(Debug)]
struct Program {layout:wgpu::BindGroupLayout,pipelines:Vec<wgpu::ComputePipeline>}
impl Program {
    fn new(device:&wgpu::Device,reflection:bool)->Self {
        let tex=|binding,ty|wgpu::BindGroupLayoutEntry{binding,visibility:wgpu::ShaderStages::COMPUTE,ty,count:None};
        let sampled=wgpu::BindingType::Texture{sample_type:wgpu::TextureSampleType::Float{filterable:false},view_dimension:wgpu::TextureViewDimension::D2,multisampled:false};
        let layout=device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor{label:Some("post-compute-layout"),entries:&[
            tex(0,sampled),tex(1,if reflection{wgpu::BindingType::Texture{sample_type:wgpu::TextureSampleType::Depth,view_dimension:wgpu::TextureViewDimension::D2,multisampled:true}}else{sampled}),
            tex(2,wgpu::BindingType::StorageTexture{access:wgpu::StorageTextureAccess::WriteOnly,format:SCENE_FORMAT,view_dimension:wgpu::TextureViewDimension::D2}),
            tex(3,wgpu::BindingType::Buffer{ty:wgpu::BufferBindingType::Uniform,has_dynamic_offset:false,min_binding_size:None}),
        ]});
        let module=device.create_shader_module(wgpu::ShaderModuleDescriptor{label:Some("bounded-post"),source:wgpu::ShaderSource::Wgsl(if reflection{include_str!("post_processing.wgsl")}else{include_str!("bloom.wgsl")}.into())});
        let pipeline_layout=device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor{label:Some("post-compute"),bind_group_layouts:&[Some(&layout)],immediate_size:0});
        let entries:&[&str]=if reflection{&["reflect_scene"]}else{&["horizontal","vertical"]};
        let pipelines=entries.iter().map(|entry|device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor{label:Some(entry),layout:Some(&pipeline_layout),module:&module,entry_point:Some(entry),compilation_options:Default::default(),cache:None})).collect();
        Self{layout,pipelines}
    }
    fn binding(&self,device:&wgpu::Device,source:&wgpu::TextureView,aux:&wgpu::TextureView,target:&wgpu::TextureView,uniform:&wgpu::Buffer)->wgpu::BindGroup {
        device.create_bind_group(&wgpu::BindGroupDescriptor{label:Some("post-compute-input"),layout:&self.layout,entries:&[
            wgpu::BindGroupEntry{binding:0,resource:wgpu::BindingResource::TextureView(source)},
            wgpu::BindGroupEntry{binding:1,resource:wgpu::BindingResource::TextureView(aux)},
            wgpu::BindGroupEntry{binding:2,resource:wgpu::BindingResource::TextureView(target)},
            wgpu::BindGroupEntry{binding:3,resource:uniform.as_entire_binding()},
        ]})
    }
}
#[derive(Debug)]
struct Pair {textures:[wgpu::Texture;2],views:[wgpu::TextureView;2],bindings:Vec<wgpu::BindGroup>,display:wgpu::BindGroup}
#[derive(Debug)]
pub(super) struct Post {
    reflection:Option<Program>,bloom:Option<Program>,
    copy_layout:wgpu::BindGroupLayout,copy_pipeline:wgpu::RenderPipeline,
    uniform:wgpu::Buffer,last:[[f32;4];11],
    reflected:Option<Pair>,bloomed:Option<Pair>,
    identity:Option<(wgpu::Texture,wgpu::Texture)>,allocations:u64,bytes:u64,
}
impl Post {
    pub(super) fn new(device:&wgpu::Device,selected:&Selection)->Self {
        let uniform=device.create_buffer_init(&wgpu::util::BufferInitDescriptor{label:Some("post-parameters"),contents:bytemuck::cast_slice(&[[0f32;4];11]),usage:wgpu::BufferUsages::UNIFORM|wgpu::BufferUsages::COPY_DST});
        let copy_layout=device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor{label:Some("post-copy-layout"),entries:&[wgpu::BindGroupLayoutEntry{binding:0,visibility:wgpu::ShaderStages::FRAGMENT,ty:wgpu::BindingType::Texture{sample_type:wgpu::TextureSampleType::Float{filterable:false},view_dimension:wgpu::TextureViewDimension::D2,multisampled:false},count:None}]});
        let layout=device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor{label:Some("post-copy"),bind_group_layouts:&[Some(&copy_layout)],immediate_size:0});
        let shader=device.create_shader_module(wgpu::ShaderModuleDescriptor{label:Some("post-copy"),source:wgpu::ShaderSource::Wgsl(include_str!("post_copy.wgsl").into())});
        let copy_pipeline=device.create_render_pipeline(&wgpu::RenderPipelineDescriptor{label:Some("post-copy"),layout:Some(&layout),vertex:wgpu::VertexState{module:&shader,entry_point:Some("vs_main"),buffers:&[],compilation_options:Default::default()},fragment:Some(wgpu::FragmentState{module:&shader,entry_point:Some("fs_main"),targets:&[Some(wgpu::ColorTargetState{format:SCENE_FORMAT,blend:None,write_mask:wgpu::ColorWrites::ALL})],compilation_options:Default::default()}),primitive:Default::default(),depth_stencil:Some(wgpu::DepthStencilState{format:wgpu::TextureFormat::Depth32Float,depth_write_enabled:Some(false),depth_compare:Some(wgpu::CompareFunction::Always),stencil:Default::default(),bias:Default::default()}),multisample:wgpu::MultisampleState{count:crate::SAMPLE_COUNT,..Default::default()},multiview_mask:None,cache:None});
        Self{reflection:selected.reflections.then(||Program::new(device,true)),bloom:selected.bloom.then(||Program::new(device,false)),copy_layout,copy_pipeline,uniform,last:[[0.;4];11],reflected:None,bloomed:None,identity:None,allocations:0,bytes:0}
    }
    pub(super) fn prepare(&mut self,input:&owners::Input<'_,'_>,selected:&Selection,source:&wgpu::Texture,source_view:&wgpu::TextureView,display_layout:&wgpu::BindGroupLayout,display_uniform:&wgpu::Buffer)->Result<(),String> {
        let settings=selected.requested.post_processing.as_ref().ok_or("RENDER_POST_PARAMETERS")?;
        self.bytes=texture_bytes(input.config.width,input.config.height,selected.reflections,selected.bloom)?;
        if self.identity.as_ref().is_none_or(|(s,d)|s!=source||d!=input.depth) {
            let pair=|label,program:&Program,reflection:bool| {
                let textures=std::array::from_fn(|_|input.device.create_texture(&wgpu::TextureDescriptor{label:Some(label),size:source.size(),mip_level_count:1,sample_count:1,dimension:wgpu::TextureDimension::D2,format:SCENE_FORMAT,usage:wgpu::TextureUsages::RENDER_ATTACHMENT|wgpu::TextureUsages::TEXTURE_BINDING|wgpu::TextureUsages::STORAGE_BINDING|wgpu::TextureUsages::COPY_SRC,view_formats:&[]}));
                let views=std::array::from_fn(|i|textures[i].create_view(&Default::default()));
                let bindings=if reflection {vec![program.binding(input.device,&views[0],&input.depth.create_view(&Default::default()),&views[1],&self.uniform)]}else{vec![program.binding(input.device,source_view,source_view,&views[0],&self.uniform),program.binding(input.device,&views[0],source_view,&views[1],&self.uniform)]};
                let mut entries=vec![wgpu::BindGroupEntry{binding:0,resource:wgpu::BindingResource::TextureView(&views[1])}];
                if !reflection{entries.push(wgpu::BindGroupEntry{binding:1,resource:display_uniform.as_entire_binding()});}
                let display=input.device.create_bind_group(&wgpu::BindGroupDescriptor{label:Some("post-output"),layout:if reflection{&self.copy_layout}else{display_layout},entries:&entries});
                Pair{textures,views,bindings,display}
            };
            // Validation/OOM are terminal; no quality or resolution fallback.
            let (reflected,bloomed)=crate::gpu_wgpu::feature_guard::checked(input.device,||Ok((self.reflection.as_ref().map(|p|pair("post-reflection",p,true)),self.bloom.as_ref().map(|p|pair("post-bloom",p,false)))))?;
            self.reflected=reflected; self.bloomed=bloomed;
            self.identity=Some((source.clone(),input.depth.clone()));self.allocations+=1;
        }
        let mut rows=[[0.;4];11]; rows[..4].copy_from_slice(&input.scene.view_projection);
        let inverse=glam::Mat4::from_cols_array_2d(&input.scene.view_projection).inverse();
        if selected.reflections && !inverse.is_finite(){return Err("RENDER_POST_CAMERA_INVALID".into());}
        rows[4..8].copy_from_slice(&inverse.to_cols_array_2d()); rows[8]=input.scene.camera_position;
        let r=&settings.reflections;rows[9]=[r.steps as f32,r.distance_milli as f32/1000.,r.thickness_milli as f32/1000.,r.strength_permille as f32/1000.];
        let b=&settings.bloom;rows[10]=[b.radius as f32,b.threshold_milli as f32/1000.,b.strength_permille as f32/1000.,0.];
        if rows!=self.last{input.queue.write_buffer(&self.uniform,0,bytemuck::cast_slice(&rows));self.last=rows;}
        Ok(())
    }
    pub(super) fn output(&self)->Option<(&wgpu::Texture,&wgpu::TextureView,&wgpu::BindGroup)> {self.bloomed.as_ref().map(|p|(&p.textures[1],&p.views[1],&p.display))}
    pub(super) fn contribute<'a>(&'a self,draft:&mut frame::Draft<'a>)->Result<(),String> {
        if let (Some(program),Some(targets))=(&self.reflection,&self.reflected) {
            draft.targets.export("post.opaque",&targets.views[0])?;
            draft.nodes.push(frame::Node::Producer{access:Access{reads:vec!["post.opaque","scene.depth"],writes:vec!["post.reflected"]},commands:Box::new(Compute{program,targets})});
            draft.nodes.push(frame::Node::Color(frame::Color{label:"screen-reflection-composite",access:Access{reads:vec!["post.reflected","scene.depth"],writes:vec!["geometry.color"]},color:frame::Attachment::Named("hdr.msaa"),depth:frame::Attachment::Named("scene.depth"),resolve:None,load:true,read_only_depth:true,clear:None,samples:crate::SAMPLE_COUNT,scene:frame::Scene::Request("main",None),depth_binding:None,matrix:[[0.;4];4],draws:frame::Draws::None,fullscreen:Some((&self.copy_pipeline,&targets.display)),sample_boundary:None}));
        }
        if let (Some(program),Some(targets))=(&self.bloom,&self.bloomed) {
            draft.nodes.push(frame::Node::Producer{access:Access{reads:vec!["scene.color"],writes:vec!["post.color"]},commands:Box::new(Compute{program,targets})});
        }
        Ok(())
    }
    pub(super) fn inventory<'a>(&'a self,out:&mut owners::Inventory<'a>)->Result<(),String> {
        if let Some(t)=&self.reflected {out.texture("post-opaque",&t.textures[0],false)?;out.texture("post-reflected",&t.textures[1],false)?;}
        if let Some(t)=&self.bloomed {out.texture("post-bloom-horizontal",&t.textures[0],false)?;out.texture("post-bloom-composite",&t.textures[1],false)?;}
        out.buffer("post-parameters",&self.uniform,false)?;
        out.counter("postProcessing",&serde_json::json!({"textureBytes":self.bytes,"parameterBytes":176,"allocations":self.allocations,"historyFrames":0,"reflectionSteps":self.last[9][0],"bloomRadius":self.last[10][0]}))
    }
}
struct Compute<'a>{program:&'a Program,targets:&'a Pair}
impl frame::Producer for Compute<'_> {
    fn encode(&self,c:&mut frame::Commands<'_>)->Result<(),String> {
        for (pipeline,binding) in self.program.pipelines.iter().zip(&self.targets.bindings) {
            let mut pass=c.encoder.begin_compute_pass(&wgpu::ComputePassDescriptor{label:Some("bounded-post"),timestamp_writes:None});
            pass.set_pipeline(pipeline);pass.set_bind_group(0,binding,&[]);
            pass.dispatch_workgroups(self.targets.textures[0].width().div_ceil(8),self.targets.textures[0].height().div_ceil(8),1);
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::texture_bytes;
    #[test]
    fn added_texture_budget_is_exact_and_never_silently_scaled() {
        assert_eq!(texture_bytes(4096,2048,true,true).unwrap(),268435456);
        assert_eq!(texture_bytes(192,192,true,false).unwrap(),192*192*16);
        assert_eq!(texture_bytes(192,192,false,true).unwrap(),192*192*16);
        assert_eq!(texture_bytes(192,192,false,false).unwrap(),0);
        assert_eq!(texture_bytes(4096,2049,true,true).unwrap_err(),"RENDER_POST_TEXTURE_BUDGET");
        assert!(texture_bytes(u32::MAX,u32::MAX,true,true).is_err());
        assert!(texture_bytes(0,1,true,false).is_err());
    }
}
