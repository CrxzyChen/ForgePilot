//! Read-only opaque depth and camera reconstruction. No extra image allocation.
use glam::Mat4;
use wgpu::util::DeviceExt;
#[cfg(test)]
#[path = "particle_medium_tests.rs"]
mod tests;
#[derive(Debug)]
pub(super) struct Depth {
    pub layout: wgpu::BindGroupLayout,
    uniform: wgpu::Buffer,
    inverse: Option<[[f32; 4]; 4]>,
    texture: Option<wgpu::Texture>,
    binding: Option<wgpu::BindGroup>,
}
impl Depth {
    pub fn new(device: &wgpu::Device) -> Self {
        let layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("particle-opaque-depth"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Depth,
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: true,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 1,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Uniform,
                        has_dynamic_offset: false,
                        min_binding_size: wgpu::BufferSize::new(64),
                    },
                    count: None,
                },
            ],
        });
        let uniform = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("particle-inverse-camera"),
            contents: bytemuck::bytes_of(&Mat4::IDENTITY.to_cols_array_2d()),
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        });
        Self {
            layout,
            uniform,
            inverse: None,
            texture: None,
            binding: None,
        }
    }
    pub fn prepare(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        texture: &wgpu::Texture,
        vp: [[f32; 4]; 4],
    ) -> Result<(), String> {
        let m = Mat4::from_cols_array_2d(&vp);
        let inverse = m.inverse();
        if !m.is_finite() || !inverse.is_finite() {
            return Err("PARTICLE_CAMERA_INVALID".into());
        }
        let value = inverse.to_cols_array_2d();
        if self.inverse != Some(value) {
            queue.write_buffer(&self.uniform, 0, bytemuck::bytes_of(&value));
            self.inverse = Some(value);
        }
        if self.texture.as_ref() != Some(texture) {
            let view = texture.create_view(&Default::default());
            self.binding = Some(device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("particle-opaque-depth"),
                layout: &self.layout,
                entries: &[
                    wgpu::BindGroupEntry {
                        binding: 0,
                        resource: wgpu::BindingResource::TextureView(&view),
                    },
                    wgpu::BindGroupEntry {
                        binding: 1,
                        resource: self.uniform.as_entire_binding(),
                    },
                ],
            }));
            self.texture = Some(texture.clone());
        }
        Ok(())
    }
}

impl super::owners::Owner for Depth {
    fn layouts<'a>(&'a self, out: &mut super::owners::Layouts<'a>) -> Result<(), String> {
        out.export("particle.depth", &self.layout)
    }
    fn prepare<'a>(
        &'a mut self,
        input: &super::owners::Input<'_, 'a>,
        draft: &mut super::frame::Draft<'a>,
    ) -> Result<(), String> {
        self.prepare(
            input.device,
            input.queue,
            input.depth,
            input.scene.view_projection,
        )?;
        use super::{
            frame::{Attachment, Color, Draws, Node},
            plan::Access,
        };
        let reads = vec!["opaque.color", "scene.depth"];
        draft.nodes.push(Node::Color(Color {
            label: "transparent-medium-pass",
            access: Access {
                reads,
                writes: vec!["transparent.color"],
            },
            color: Attachment::Named("hdr.msaa"),
            depth: Attachment::Named("scene.depth"),
            resolve: Some(Attachment::Named("hdr.resolved")),
            load: true,
            read_only_depth: true,
            clear: None,
            samples: crate::SAMPLE_COUNT,
            scene: super::frame::Scene::Request("main", Some(super::bindings::Usage::Transparent)),
            depth_binding: self.binding.as_ref(),
            matrix: input.scene.view_projection,
            draws: Draws::Transparent(Vec::new()),
            fullscreen: None,
            sample_boundary: None,
        }));
        Ok(())
    }
    fn retire(&mut self, _queue: &wgpu::Queue, _device_alive: bool) {
        self.binding = None;
        self.texture = None;
        self.inverse = None;
    }
}
