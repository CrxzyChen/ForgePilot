//! One frame submission path with explicit full-scene or canvas composition.
use super::{DrawResources, OrderedDraw, MainTarget, PreparedFrame, EncodeWork};
pub(crate) enum Frame<'a> {
    Full(PreparedFrame<'a>),
    Surface { ordered: &'a [OrderedDraw<'a>], draw: &'a DrawResources<'a>,
        depth: &'a wgpu::TextureView, clear: wgpu::Color, encoded: bool,
        forward: Option<(&'a super::mobile_forward::Pipeline,bool)>, work:EncodeWork },
}
impl<'a> Frame<'a> {
    pub fn surface(ordered: &'a [OrderedDraw<'a>], draw: &'a DrawResources<'a>,
        depth: &'a wgpu::TextureView, clear: wgpu::Color,
        forward:Option<(&'a super::mobile_forward::Pipeline,bool)>) -> Self {
        Self::Surface {ordered,draw,depth,clear,encoded:false,forward,work:EncodeWork::default()}
    }
    pub fn encode_available(&mut self, device: &wgpu::Device, queue: &wgpu::Queue,
        encoder: &mut wgpu::CommandEncoder, target: Option<&MainTarget<'_>>,
        profile: Option<&crate::window_gpu_profile::WindowGpuProfile>,
        sample: Option<&crate::renderer_gpu_diagnostics::Sample>,
        trace: Option<&mut crate::frame_upload_events::Capture>,
        visibility: &mut crate::visibility::Work,
        controllers: &mut crate::native_controller_presentation::PassWork) -> Result<(), String> {
        match self {
            Self::Full(frame) => frame.encode_available(device,queue,encoder,target,profile,sample,trace,visibility,controllers),
            Self::Surface {ordered,draw,depth,clear,encoded,forward,work} => {
                let Some(target)=target else {return Ok(());};
                if *encoded {return Err("RENDER_PIPELINE_FRAME_ALREADY_ENCODED".into());}
                let mut pass=encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                    label:Some(if forward.is_some() {"mobile forward and HUD"} else {"mobile-canvas"}),
                    color_attachments:&[Some(wgpu::RenderPassColorAttachment {
                        view:target.color,resolve_target:Some(target.resolve),depth_slice:None,
                        // Only the resolved target is presented or captured. End the
                        // mobile pass without spilling its four samples to memory.
                        ops:wgpu::Operations {load:wgpu::LoadOp::Clear(*clear),store:wgpu::StoreOp::Discard},
                    })],
                    depth_stencil_attachment:Some(wgpu::RenderPassDepthStencilAttachment {
                        view:depth,depth_ops:Some(wgpu::Operations {load:wgpu::LoadOp::Clear(1.0),store:wgpu::StoreOp::Discard}),stencil_ops:None,
                    }),timestamp_writes:None,occlusion_query_set:None,multiview_mask:None,
                });
                let mut bindings=super::pass_bindings::Bindings::default();
                let mut precipitation = forward.as_ref().map(|(p,_)|*p);
                for (index,row) in ordered.iter().enumerate() {
                    if !matches!(row.0, crate::visual::draw::RenderItem::Mesh3D(_)) && let Some(p)=precipitation.take() {
                        p.sky(&mut pass); p.rain(&mut pass); bindings.clear();
                    }
                    if super::main_draw::canvas_item(&mut pass,draw,ordered,index)? {
                        bindings.clear();
                    } else if let Some((pipeline,mirrored))=forward {
                        pipeline.encode(&mut pass,draw,row,*mirrored,&mut bindings)?;
                        work.main_submissions+=1;
                    } else {return Err("RENDER_MOBILE2D_DRAW_UNSUPPORTED".into());}
                }
                if let Some(p)=precipitation { p.sky(&mut pass); p.rain(&mut pass); }
                *encoded=true;Ok(())
            }
        }
    }
    pub fn finish(self) -> Result<EncodeWork,String> {
        match self {
            Self::Full(frame)=>frame.finish(),
            Self::Surface {encoded:true,work,..}=>Ok(work),
            _=>Err("RENDER_PIPELINE_FRAME_INCOMPLETE".into()),
        }
    }
}
