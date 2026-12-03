use super::renderer::Renderer;
use crate::draw_types::GpuPrimitive;
use ai_game_platform_drivers::graphics::Acquired;

impl Renderer {
    /// Present only the admission indicator. This surface pass never changes
    /// the scene demand, LOD handoffs, storage receipt or gameplay frame count.
    pub(crate) fn draw_entry_loading(&mut self) -> Result<(), String> {
        let Some(gate) = &self.scene.entry else { return Ok(()) };
        if !gate.pending() || self.graphics.surface.is_none() { return Ok(()) }
        let (ready, total) = self.scene.entry_progress;
        let fraction = if total == 0 { 0. } else { ready as f32 / total as f32 };
        let Acquired::Frame(frame) = self.graphics.acquire()? else { return Ok(()) };
        let resolved = frame.texture.create_view(&Default::default());
        let rect = |x, y, width, height, layer, color| GpuPrimitive {
            position: [x, y], size: [width, height], basis: [1., 0., 0., 1.], layer, color,
        };
        let ink = [0.45, 0.68, 0.54, 1.];
        let light = [0.84, 0.77, 0.48, 1.];
        let mut ridge = rect(606., 355., 45., 4., 2., ink);
        ridge.basis = [0.72, 0.69, -0.69, 0.72];
        let mut slope = rect(637., 386., 46., 4., 2., ink);
        slope.basis = [0.72, -0.69, 0.69, 0.72];
        let rows = [ridge, slope, rect(510., 314., 260., 5., 1., [0.11, 0.17, 0.15, 1.]),
                    rect(510., 314., 260. * fraction, 5., 2., light)];
        let buffer = self.entry_instances.get_or_insert_with(|| self.graphics.device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("scene entry indicator"), size: size_of_val(&rows) as u64,
            usage: wgpu::BufferUsages::VERTEX | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false,
        }));
        self.graphics.queue.write_buffer(buffer, 0, bytemuck::cast_slice(&rows));
        let mut encoder = self.graphics.device.create_command_encoder(&Default::default());
        {
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("scene entry indicator"),
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view: &self.multisample_target.view, resolve_target: Some(&resolved), depth_slice: None,
                    ops: wgpu::Operations { load: wgpu::LoadOp::Clear(wgpu::Color { r: 0.021, g: 0.051, b: 0.048, a: 1. }), store: wgpu::StoreOp::Discard },
                })],
                depth_stencil_attachment: Some(wgpu::RenderPassDepthStencilAttachment {
                    view: &self.depth_view, depth_ops: Some(wgpu::Operations { load: wgpu::LoadOp::Clear(1.), store: wgpu::StoreOp::Discard }),
                    stencil_ops: None,
                }),
                timestamp_writes: None, occlusion_query_set: None, multiview_mask: None,
            });
            pass.set_pipeline(&self.pipeline);
            pass.set_bind_group(0, &self.ui_bind_group, &[]);
            pass.set_vertex_buffer(0, self.vertex_buffer.slice(..));
            pass.set_vertex_buffer(1, buffer.slice(..));
            pass.draw(0..6, 0..rows.len() as u32);
        }
        self.graphics.queue.submit([encoder.finish()]);
        self.graphics.present(frame);
        Ok(())
    }
}
