//! Fixed-size sky draw state owned by the environment, never by the window.
use super::{
    frame::{Attachment, Color, Draws, Node, Scene},
    plan::Access,
};
use wgpu::util::DeviceExt;

/// Map NDC to a direction without reconstructing far-plane world positions.
/// Translation cancels analytically. The linear camera basis preserves affine
/// scale, handedness and shear, including for an orthographic projection.
pub(super) fn ray_basis(vp: [[f32; 4]; 4]) -> Result<[[f32; 4]; 4], String> {
    let rows = glam::Mat4::from_cols_array_2d(&vp).transpose();
    let perspective = rows.w_axis.truncate().length_squared() > 0.;
    let depth = if perspective { rows.w_axis } else { rows.z_axis };
    let inverse = glam::Mat3::from_cols(rows.x_axis.truncate(), rows.y_axis.truncate(), depth.truncate()).transpose().inverse();
    if !inverse.is_finite() { return Err("NATIVE_DAY_SKY_CAMERA_INVALID".into()); }
    let mut basis = glam::Mat4::from_mat3(inverse);
    if !perspective { basis.x_axis = glam::Vec4::ZERO; basis.y_axis = glam::Vec4::ZERO; }
    Ok(basis.to_cols_array_2d())
}

#[test]
fn mobile_orbit_keeps_camera_bearings_at_the_horizon() {
    use glam::{Mat4, Quat, Vec3, Vec4};
    let projection=glam::camera::rh::proj::directx::perspective(61f32.to_radians(),854./480.,0.006,1000.);
    for step in 0..3600 {
        let rotation=Quat::from_rotation_y((step as f32*0.1).to_radians())*Quat::from_rotation_x(-0.19);
        let world=Mat4::from_scale_rotation_translation(Vec3::splat(16.),rotation,Vec3::new(-128.,18.,-32.));
        let basis=Mat4::from_cols_array_2d(&ray_basis((projection*world.inverse()).to_cols_array_2d()).unwrap());
        let local=rotation.inverse()*(basis*Vec4::new(0.8,0.15,1.,0.)).truncate();
        let point=projection*local.extend(0.);
        assert!((point.x/point.w-0.8).abs()*427.<0.005 && (point.y/point.w-0.15).abs()*240.<0.005);
    }
}
#[derive(Debug)]
pub(super) struct SkyPass {
    uniform: wgpu::Buffer,
    binding: wgpu::BindGroup,
    pipeline: wgpu::RenderPipeline,
    last: [[f32; 4]; 12],
    pub updates: u64,
}
impl SkyPass {
    pub fn new(device: &wgpu::Device) -> Self {
        let layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("day-sky-layout"),
            entries: &[wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: wgpu::ShaderStages::VERTEX_FRAGMENT,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: None,
                },
                count: None,
            }],
        });
        let last = [[0.; 4]; 12];
        let uniform = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("day-sky-parameters"),
            contents: bytemuck::cast_slice(&last),
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        });
        let binding = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("day-sky-binding"),
            layout: &layout,
            entries: &[wgpu::BindGroupEntry {
                binding: 0,
                resource: uniform.as_entire_binding(),
            }],
        });
        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("day-sky"),
            source: wgpu::ShaderSource::Wgsl(
                format!(
                    "{}\n{}\n{}",
                    include_str!("sky-corners.wgsl"), include_str!("sky-radiance.wgsl"),
                    include_str!("day_sky.wgsl")
                )
                .into(),
            ),
        });
        let pipeline_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("day-sky-pipeline-layout"),
            bind_group_layouts: &[Some(&layout)],
            immediate_size: 0,
        });
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("day-sky"),
            layout: Some(&pipeline_layout),
            vertex: wgpu::VertexState {
                module: &shader,
                entry_point: Some("sky_vertex"),
                buffers: &[],
                compilation_options: Default::default(),
            },
            fragment: Some(wgpu::FragmentState {
                module: &shader,
                entry_point: Some("sky_fragment"),
                targets: &[Some(wgpu::ColorTargetState {
                    format: super::SCENE_FORMAT,
                    blend: None,
                    write_mask: wgpu::ColorWrites::ALL,
                })],
                compilation_options: Default::default(),
            }),
            primitive: Default::default(),
            depth_stencil: Some(wgpu::DepthStencilState {
                format: wgpu::TextureFormat::Depth32Float,
                depth_write_enabled: Some(false),
                depth_compare: Some(wgpu::CompareFunction::LessEqual),
                stencil: Default::default(),
                bias: Default::default(),
            }),
            multisample: wgpu::MultisampleState {
                count: crate::SAMPLE_COUNT,
                ..Default::default()
            },
            multiview_mask: None,
            cache: None,
        });
        Self {
            uniform,
            binding,
            pipeline,
            last,
            updates: 0,
        }
    }
    pub fn prepare(
        &mut self,
        queue: &wgpu::Queue,
        sky: &crate::native_day_night::Sky,
        scene: crate::gpu_wgpu::drawing::Scene3DUniform,
    ) -> Result<(), String> {
        let mut next = [[0.; 4]; 12];
        next[..4].copy_from_slice(&ray_basis(scene.view_projection)?);
        next[4..].copy_from_slice(&sky.uniform());
        if next != self.last {
            queue.write_buffer(&self.uniform, 0, bytemuck::cast_slice(&next));
            self.last = next;
            self.updates += 1;
        }
        Ok(())
    }
    pub fn node(&self) -> Node<'_> {
        Node::Color(Color {
            label: "day-sky-pass",
            access: Access {
                reads: vec!["geometry.color", "scene.depth"],
                writes: vec!["opaque.color"],
            },
            color: Attachment::Named("hdr.msaa"),
            depth: Attachment::Named("scene.depth"),
            resolve: None,
            load: true,
            read_only_depth: true,
            clear: None,
            samples: crate::SAMPLE_COUNT,
            scene: Scene::Request("main", None),
            depth_binding: None,
            matrix: [[0.; 4]; 4],
            draws: Draws::None,
            fullscreen: Some((&self.pipeline, &self.binding)),
            sample_boundary: None,
        })
    }
}
/// A logical version transition; inactive skies allocate and encode nothing.
pub(super) struct Unchanged;
impl super::frame::Producer for Unchanged {
    fn encode(&self, _: &mut super::frame::Commands<'_>) -> Result<(), String> {
        Ok(())
    }
}
