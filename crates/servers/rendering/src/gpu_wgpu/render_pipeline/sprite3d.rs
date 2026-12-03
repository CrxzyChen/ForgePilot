//! Atlas surface with optional scene lighting. Uses ordinary mesh resources, instance ownership and
//! transparent ordering; emitter/clock decisions never enter this module.
use crate::gpu_wgpu::drawing::{GpuMesh3D, Vertex3D};
use std::{borrow::Cow, mem::size_of};
#[derive(Debug)]
pub(super) struct Pipelines {
    variants: [wgpu::RenderPipeline; 2],
}
impl Pipelines {
    pub fn new(
        device: &wgpu::Device,
        format: wgpu::TextureFormat,
        scene: &wgpu::BindGroupLayout,
        texture: &wgpu::BindGroupLayout,
        depth: &wgpu::BindGroupLayout,
    ) -> Self {
        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("sprite3d-surface"),
            source: wgpu::ShaderSource::Wgsl(Cow::Owned(format!(
                "{}\n{}\n{}",
                include_str!("sprite3d.wgsl"),
                concat!(include_str!("sky-corners.wgsl"), include_str!("sky-radiance.wgsl"), "\n", include_str!("environment.wgsl")),
                super::shadow::DESKTOP_RECEIVER
            ))),
        });
        let layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("sprite3d-surface"),
            bind_group_layouts: &[Some(scene), Some(texture), Some(depth)],
            immediate_size: 0,
        });
        let variants = std::array::from_fn(|index| {
            device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label:Some("sprite3d-surface"),layout:Some(&layout),
            vertex:wgpu::VertexState {module:&shader,entry_point:Some("vs_main"),compilation_options:Default::default(),buffers:&[
                Some(wgpu::VertexBufferLayout {array_stride:size_of::<Vertex3D>() as u64,step_mode:wgpu::VertexStepMode::Vertex,attributes:&[
                    wgpu::VertexAttribute {format:wgpu::VertexFormat::Float32x3,offset:0,shader_location:0},
                    wgpu::VertexAttribute {format:wgpu::VertexFormat::Float32x2,offset:24,shader_location:1},
                ]}),
                Some(wgpu::VertexBufferLayout {array_stride:size_of::<GpuMesh3D>() as u64,step_mode:wgpu::VertexStepMode::Instance,attributes:&wgpu::vertex_attr_array![2=>Float32x4,3=>Float32x4,4=>Float32x4,5=>Float32x4,6=>Float32x4]}),
                Some(wgpu::VertexBufferLayout {array_stride:64,step_mode:wgpu::VertexStepMode::Instance,attributes:&wgpu::vertex_attr_array![7=>Float32x4,8=>Float32x4,9=>Float32x4,10=>Float32x4]}),
            ]},
            fragment:Some(wgpu::FragmentState {module:&shader,entry_point:Some("fs_main"),compilation_options:Default::default(),targets:&[Some(wgpu::ColorTargetState {format,write_mask:wgpu::ColorWrites::ALL,blend:Some(if index%2==1 {
                wgpu::BlendState {color:wgpu::BlendComponent {src_factor:wgpu::BlendFactor::SrcAlpha,dst_factor:wgpu::BlendFactor::One,operation:wgpu::BlendOperation::Add},alpha:wgpu::BlendComponent::OVER}
            } else {wgpu::BlendState::ALPHA_BLENDING})})]}),
            primitive:wgpu::PrimitiveState {cull_mode:None,..Default::default()},
            depth_stencil:Some(wgpu::DepthStencilState {format:wgpu::TextureFormat::Depth32Float,depth_write_enabled:Some(false),depth_compare:Some(wgpu::CompareFunction::Less),stencil:Default::default(),bias:Default::default()}),
            multisample:wgpu::MultisampleState {count:crate::SAMPLE_COUNT,..Default::default()},
            multiview_mask:None,cache:None,
        })
        });
        Self { variants }
    }
    pub fn get(&self, additive: bool) -> &wgpu::RenderPipeline {
        &self.variants[usize::from(additive)]
    }
}
