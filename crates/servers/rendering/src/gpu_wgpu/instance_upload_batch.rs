//! One frame's changed instance bytes. No retention, game IDs or quality policy.
use wgpu::util::DeviceExt;

#[derive(Default)]
pub struct Updates {
    pub bytes: Vec<u8>,
    copies: Vec<(wgpu::Buffer, u64, u64)>,
}

impl Updates {
    pub fn push(&mut self, target: &wgpu::Buffer, bytes: &[u8]) {
        let _cost = crate::render_timeline::sum_scope("instances.changed-bytes");
        let offset = self.bytes.len() as u64;
        self.bytes.extend_from_slice(bytes);
        self.copies
            .push((target.clone(), offset, bytes.len() as u64));
    }

    fn write_on_queue(&self, queue: &wgpu::Queue) {
        for (target, offset, length) in &self.copies {
            let start = *offset as usize;
            queue.write_buffer(target, 0, &self.bytes[start..start + *length as usize]);
        }
    }

    /// True means one mapped staging allocation and one batch submission.
    /// A single write keeps the existing queue-write path; an empty batch is inert.
    pub fn flush(self, device: &wgpu::Device, queue: &wgpu::Queue) -> bool {
        if self.copies.is_empty() {
            return false;
        }
        let _cost = crate::render_timeline::resource_scope("instances.upload-batch");
        if self.copies.len() == 1 {
            let _write = crate::render_timeline::scope("instances.single-write");
            queue.write_buffer(&self.copies[0].0, 0, &self.bytes);
            return false;
        }
        // On Android GLES a multi-destination copy encoder can fault inside
        // wgpu's buffer initialization tracker during finish. Ordered queue
        // writes are applied before the next submit, including repeated targets.
        if cfg!(target_os = "android") && device.adapter_info().backend == wgpu::Backend::Gl {
            self.write_on_queue(queue);
            return false;
        }
        let upload = crate::render_timeline::scope("instances.staging-create");
        let staging = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("changed-render-instances"),
            contents: &self.bytes,
            usage: wgpu::BufferUsages::COPY_SRC,
        });
        drop(upload);
        let encode = crate::render_timeline::scope("instances.copy-encode");
        let mut encoder = device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
            label: Some("changed-render-instances"),
        });
        for (target, offset, bytes) in &self.copies {
            encoder.copy_buffer_to_buffer(&staging, *offset, target, 0, *bytes);
        }
        drop(encode);
        let finish = crate::render_timeline::scope("instances.encoder-finish");
        let commands = encoder.finish();
        drop(finish);
        let _submit = crate::render_timeline::resource_scope("instances.queue-submit");
        queue.submit([commands]);
        true
    }
}
