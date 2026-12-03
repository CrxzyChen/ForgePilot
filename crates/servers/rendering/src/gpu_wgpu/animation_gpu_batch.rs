//! Frame-owned skinning commands. A bounded batch is submitted before bounds
//! consumption or rendering. Abandoned encoding is dropped, never auto-submitted.
#[derive(Default)]
pub struct Batch {
    encoder: Option<wgpu::CommandEncoder>,
    dirty: bool,
    bytes: u64,
    parts: usize,
    palettes: Vec<PalettePage>,
}
struct PalettePage {
    buffer: wgpu::Buffer,
    data: Vec<u8>,
    capacity: u64,
}
pub struct PaletteSlice {
    pub buffer: wgpu::Buffer,
    pub offset: u64,
    pub size: std::num::NonZeroU64,
}
impl PaletteSlice {
    pub fn binding(&self) -> wgpu::BindingResource<'_> {
        wgpu::BindingResource::Buffer(wgpu::BufferBinding {
            buffer: &self.buffer,
            offset: self.offset,
            size: Some(self.size),
        })
    }
}
impl Batch {
    /// Fresh pages belong to this unsubmitted command batch. Submitted pages
    /// are never mapped or written again, even when a later pose reuses a slot.
    pub fn palette(
        &mut self,
        device: &wgpu::Device,
        bytes: &[u8],
    ) -> Result<(PaletteSlice, u64), String> {
        let _cost = crate::render_timeline::sum_scope("animation.palette-stage");
        let limits = device.limits();
        let size = bytes.len() as u64;
        if size == 0
            || size % 64 != 0
            || size > 16384 * 64
            || size > limits.max_storage_buffer_binding_size as u64
            || size > limits.max_buffer_size
        {
            return Err("NATIVE_ANIMATION_PALETTE_GPU_BUDGET_EXCEEDED".into());
        }
        let alignment = (limits.min_storage_buffer_offset_alignment as u64).max(64);
        let offset = self
            .palettes
            .last()
            .map_or(0, |p| (p.data.len() as u64).div_ceil(alignment) * alignment);
        let mut allocated = 0;
        if self
            .palettes
            .last()
            .is_none_or(|p| offset + size > p.capacity)
        {
            let capacity = (64 * 1024u64).max(size).min(limits.max_buffer_size);
            let _allocate = crate::render_timeline::sum_scope("animation.palette-page-create");
            let buffer = device.create_buffer(&wgpu::BufferDescriptor {
                label: Some("animation-palette-page"),
                size: capacity,
                usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
                mapped_at_creation: false,
            });
            self.palettes.push(PalettePage {
                buffer,
                data: Vec::new(),
                capacity,
            });
            allocated = capacity;
            #[cfg(test)]
            PALETTE_WORK.with(|v| {
                let (a, b) = v.get();
                v.set((a + 1, b));
            });
        }
        let page = self.palettes.last_mut().unwrap();
        let offset = (page.data.len() as u64).div_ceil(alignment) * alignment;
        page.data.resize(offset as usize, 0);
        page.data.extend_from_slice(bytes);
        Ok((
            PaletteSlice {
                buffer: page.buffer.clone(),
                offset,
                size: std::num::NonZeroU64::new(size).unwrap(),
            },
            allocated,
        ))
    }
    pub fn encoded(&mut self) {
        self.dirty = true;
    }
    pub fn encoder(&mut self, device: &wgpu::Device) -> &mut wgpu::CommandEncoder {
        self.encoder.get_or_insert_with(|| {
            device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
                label: Some("frame-animation"),
            })
        })
    }
    pub fn part(&mut self, queue: &wgpu::Queue, allocated_bytes: u64) {
        self.dirty = true;
        self.bytes = self.bytes.saturating_add(allocated_bytes);
        self.parts += 1;
        // Flush after a complete part. A single admitted large part is allowed
        // and submitted alone; existing vertex/storage/payload limits still apply.
        #[cfg(test)]
        let limit = BYTE_LIMIT.with(|v| v.get());
        #[cfg(not(test))]
        let limit = 64 * 1024 * 1024;
        if self.bytes >= limit || self.parts >= 64 {
            self.submit(queue);
        }
    }
    pub fn submit(&mut self, queue: &wgpu::Queue) {
        if let Some(encoder) = self.encoder.take() {
            if self.dirty {
                let finish = crate::render_timeline::sum_cpu_scope("animation.encoder-finish");
                let commands = encoder.finish();
                drop(finish);
                for page in self.palettes.drain(..) {
                    let _upload =
                        crate::render_timeline::sum_scope("animation.palette-page-upload");
                    queue.write_buffer(&page.buffer, 0, &page.data);
                    #[cfg(test)]
                    PALETTE_WORK.with(|v| {
                        let (a, b) = v.get();
                        v.set((a, b + 1));
                    });
                }
                let _submit = crate::render_timeline::sum_cpu_scope("animation.queue-submit");
                queue.submit([commands]);
                #[cfg(test)]
                crate::animation_draw::ANIMATION_SUBMISSIONS.with(|v| v.set(v.get() + 1));
            }
        }
        self.dirty = false;
        self.bytes = 0;
        self.parts = 0;
        self.palettes.clear();
    }
    pub fn finish_draw(&mut self, queue: &wgpu::Queue) {
        #[cfg(test)]
        if IMMEDIATE.with(|v| v.get()) {
            self.submit(queue);
        }
        #[cfg(not(test))]
        let _ = queue;
    }
}
#[cfg(test)]
thread_local! {
    pub static IMMEDIATE: std::cell::Cell<bool> = const {std::cell::Cell::new(false)};
    pub static BYTE_LIMIT: std::cell::Cell<u64> = const {std::cell::Cell::new(64*1024*1024)};
    pub static PALETTE_WORK: std::cell::Cell<(u64,u64)> = const {std::cell::Cell::new((0,0))};
}

#[cfg(test)]
#[path = "animation_gpu_batch_test.rs"]
mod palette_tests;

#[cfg(test)]
mod tests {
    use super::*;
    use wgpu::util::DeviceExt;
    #[test]
    #[ignore = "actual GPU; abandoned frame commands must not execute"]
    fn failed_frame_discards_unsubmitted_work() {
        let r = pollster::block_on(crate::Renderer::offscreen(64, 64)).unwrap();
        let d = &r.graphics.device;
        let q = &r.graphics.queue;
        let source = d.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: None,
            contents: &42u32.to_le_bytes(),
            usage: wgpu::BufferUsages::COPY_SRC,
        });
        let destination = d.create_buffer(&wgpu::BufferDescriptor {
            label: None,
            size: 4,
            usage: wgpu::BufferUsages::COPY_SRC | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let mut batch = Batch::default();
        crate::animation_draw::ANIMATION_SUBMISSIONS.with(|v| v.set(0));
        batch
            .encoder(d)
            .copy_buffer_to_buffer(&source, 0, &destination, 0, 4);
        batch.part(q, 4);
        drop(batch); // Models a later validation error before preparation commits.
        assert_eq!(
            crate::animation_draw::ANIMATION_SUBMISSIONS.with(|v| v.get()),
            0
        );
        let readback = d.create_buffer(&wgpu::BufferDescriptor {
            label: None,
            size: 4,
            usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let mut encoder = d.create_command_encoder(&Default::default());
        encoder.copy_buffer_to_buffer(&destination, 0, &readback, 0, 4);
        q.submit([encoder.finish()]);
        let (tx, rx) = std::sync::mpsc::channel();
        readback.slice(..).map_async(wgpu::MapMode::Read, move |v| {
            let _ = tx.send(v);
        });
        d.poll(wgpu::PollType::Wait {
            submission_index: None,
            timeout: Some(std::time::Duration::from_secs(10)),
        })
        .unwrap();
        rx.recv_timeout(std::time::Duration::from_secs(1))
            .unwrap()
            .unwrap();
        assert_eq!(&*readback.slice(..).get_mapped_range().unwrap(), &[0; 4]);
        readback.unmap();
    }
}
