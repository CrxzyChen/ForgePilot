use crate::material::water::Water;
use glam::{Mat4, Vec2, Vec3, Vec3Swizzles};

pub(super) const SLOTS: u32 = 512;

/// Source in water-material coordinates for a section selected by the capture
/// owner. Neighboring coplanar water meshes can have different settings.
#[repr(C)]
#[derive(Clone, Copy, Default, bytemuck::Pod, bytemuck::Zeroable)]
pub(super) struct Surface {
    local_x: [f32; 4],
    local_z: [f32; 4],
    motion: [f32; 4],
    shore: [f32; 4],
    bounds: [f32; 4],
}

impl Surface {
    pub fn new(w: &Water, model: Mat4, y: f32, bounds: [[f32; 3]; 2]) -> Self {
        let inv = model.inverse();
        let origin = inv.transform_point3(Vec3::new(0., y, 0.));
        let along = -Vec2::from_array(w.shore_normal);
        let heading = along + Vec2::new(-along.y, along.x) * 0.48;
        let world = model
            .transform_vector3(Vec3::new(heading.x, 0., heading.y))
            .xz()
            .normalize();
        Self {
            local_x: [inv.x_axis.x, inv.z_axis.x, origin.x, w.wave_scale],
            local_z: [inv.x_axis.z, inv.z_axis.z, origin.z, w.wave_speed],
            motion: [
                w.wave_strength * model.y_axis.y,
                w.foam_strength,
                world.x,
                world.y,
            ],
            shore: [w.shore_normal[0], w.shore_normal[1], w.shore_offset, 0.],
            bounds: [bounds[0][0], bounds[0][2], bounds[1][0], bounds[1][2]],
        }
    }
    pub fn active(&self) -> bool {
        self.motion[1] > 0.
    }
    pub fn covers(&self, section: [f32; 4]) -> bool {
        let row = |v: [f32; 4]| {
            let axis = Vec2::new(v[0], v[1]);
            (
                axis.dot(Vec2::new(section[0], section[1])) + v[2],
                axis.length() * section[2],
            )
        };
        let (x, rx) = row(self.local_x);
        let (z, rz) = row(self.local_z);
        x + rx >= self.bounds[0]
            && z + rz >= self.bounds[1]
            && x - rx <= self.bounds[2]
            && z - rz <= self.bounds[3]
    }
}

pub(super) fn pipeline(
    device: &wgpu::Device,
    scene_layout: &wgpu::BindGroupLayout,
) -> wgpu::RenderPipeline {
    let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
        label: Some("waterline-spray"),
        source: wgpu::ShaderSource::Wgsl(
            format!(
                "const SLOTS:u32 = {SLOTS}u;\n{}\n{}\n{}\n{}",
                include_str!("../../scene-uniform.wgsl"),
                concat!(include_str!("sky-corners.wgsl"), include_str!("sky-radiance.wgsl"), "\n", include_str!("environment.wgsl")),
                concat!(include_str!("../../swell-packet.wgsl"), "\n", include_str!("../../water-waves.wgsl")),
                include_str!("water_spray.wgsl")
            )
            .into(),
        ),
    });
    let layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
        label: Some("waterline-spray-layout"),
        bind_group_layouts: &[Some(scene_layout)],
        immediate_size: 0,
    });
    device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
        label: Some("waterline-spray"),
        layout: Some(&layout),
        vertex: wgpu::VertexState {
            module: &shader,
            entry_point: Some("spray_vertex"),
            buffers: &[],
            compilation_options: Default::default(),
        },
        fragment: Some(wgpu::FragmentState {
            module: &shader,
            entry_point: Some("spray_fragment"),
            compilation_options: Default::default(),
            targets: &[Some(wgpu::ColorTargetState {
                format: super::super::SCENE_FORMAT,
                blend: Some(wgpu::BlendState::ALPHA_BLENDING),
                write_mask: wgpu::ColorWrites::ALL,
            })],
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
    })
}
