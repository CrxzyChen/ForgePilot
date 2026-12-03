//! Explicit offline linear-HDR readback. Never called by ordinary rendering.
use super::renderer::Renderer;
use std::time::Duration;

impl Renderer {
    pub fn capture_hdr_linear(&self) -> Result<Vec<u16>, String> {
        if self.graphics.surface.is_some() || self.graphics.window.is_some() {
            return Err("HDR_CAPTURE_OFFSCREEN_REQUIRED".into());
        }
        if self.graphics.health.lost() {
            return Err("RENDER_DEVICE_LOST".into());
        }
        let texture = self
            .scene_pipeline.required()?
            .hdr_resolved()
            .ok_or("HDR_CAPTURE_FRAME_REQUIRED")?;
        let width = texture.width();
        let height = texture.height();
        if width == 0
            || height == 0
            || width > 512
            || height > 512
            || texture.format() != wgpu::TextureFormat::Rgba16Float
        {
            return Err("HDR_CAPTURE_BUDGET_OR_FORMAT".into());
        }
        let pitch = (width * 8).div_ceil(256) * 256;
        let bytes = u64::from(pitch) * u64::from(height);
        if bytes > self.scene.replacement_budget(0)? {
            return Err("HDR_CAPTURE_GPU_BUDGET".into());
        }
        let buffer = self.graphics.device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("offline-hdr-readback"),
            size: bytes,
            usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
            mapped_at_creation: false,
        });
        let mut encoder = self
            .graphics
            .device
            .create_command_encoder(&Default::default());
        encoder.copy_texture_to_buffer(
            texture.as_image_copy(),
            wgpu::TexelCopyBufferInfo {
                buffer: &buffer,
                layout: wgpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(pitch),
                    rows_per_image: Some(height),
                },
            },
            wgpu::Extent3d {
                width,
                height,
                depth_or_array_layers: 1,
            },
        );
        let submission = self.graphics.queue.submit([encoder.finish()]);
        let (tx, rx) = std::sync::mpsc::channel();
        buffer
            .slice(..)
            .map_async(wgpu::MapMode::Read, move |result| {
                let _ = tx.send(result);
            });
        self.graphics
            .device
            .poll(wgpu::PollType::Wait {
                submission_index: Some(submission),
                timeout: Some(Duration::from_secs(10)),
            })
            .map_err(|error| format!("HDR_CAPTURE_WAIT: {error}"))?;
        rx.recv_timeout(Duration::from_secs(1))
            .map_err(|error| format!("HDR_CAPTURE_CALLBACK: {error}"))?
            .map_err(|error| format!("HDR_CAPTURE_MAP: {error}"))?;
        let pixels = {
            let bytes = buffer
                .slice(..)
                .get_mapped_range()
                .map_err(|error| format!("HDR_CAPTURE_RANGE: {error}"))?;
            let mut pixels = Vec::with_capacity(width as usize * height as usize * 4);
            for row in 0..height as usize {
                let begin = row * pitch as usize;
                pixels.extend(
                    bytes[begin..begin + width as usize * 8]
                        .chunks_exact(2)
                        .map(|v| u16::from_le_bytes([v[0], v[1]])),
                );
            }
            pixels
        };
        buffer.unmap();
        Ok(pixels)
    }
}
