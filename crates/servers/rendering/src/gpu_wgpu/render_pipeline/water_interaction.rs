//! Fixed-capacity water appearance data; no image allocation or simulation state.
use crate::visual::water_interaction::{Uniform, snapshot};
use wgpu::util::DeviceExt;
#[derive(Debug)]
pub(super) struct Interactions {
    pub buffer: wgpu::Buffer,
    data: Uniform,
    pub uploads: u64,
}
impl Interactions {
    pub fn new(device: &wgpu::Device) -> Self {
        let data = Uniform::default();
        let buffer = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("water-interaction-uniform"),
            contents: bytemuck::bytes_of(&data),
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        });
        Self {
            buffer,
            data,
            uploads: 0,
        }
    }
    pub fn configure(
        &mut self,
        queue: &wgpu::Queue,
        value: Option<&dyn crate::draw_source::DrawSource>,
    ) -> Result<(), String> {
        let next = snapshot(value)?;
        if next != self.data {
            queue.write_buffer(&self.buffer, 0, bytemuck::bytes_of(&next));
            self.uploads += 1;
            self.data = next;
        }
        Ok(())
    }
    pub fn validate_plane(&self, plane: Option<f32>) -> Result<(), String> {
        for row in &self.data.rows[..self.data.header[0] as usize] {
            // A culled water surface has no target pass; do not fail the session
            // merely because the camera looks away from otherwise valid water.
            if plane.is_some_and(|y| (y - row[8]).abs() > 0.001) {
                return Err("WATER_INTERACTION_SURFACE_MISMATCH".into());
            }
        }
        Ok(())
    }
    pub fn retire(&mut self, queue: &wgpu::Queue, alive: bool) {
        if alive {
            self.configure(queue, None).expect("empty interactions");
        } else {
            self.data = Uniform::default();
        }
    }
    #[cfg(test)]
    pub fn active(&self) -> usize {
        self.data.header[0] as usize
    }
}
pub(super) fn layout_entry() -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding: 14,
        visibility: wgpu::ShaderStages::FRAGMENT,
        ty: wgpu::BindingType::Buffer {
            ty: wgpu::BufferBindingType::Uniform,
            has_dynamic_offset: false,
            min_binding_size: None,
        },
        count: None,
    }
}
