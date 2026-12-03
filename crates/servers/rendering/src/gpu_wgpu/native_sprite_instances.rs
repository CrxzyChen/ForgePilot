//! Private renderer-generation output. No world/guest ownership or public slots.
use crate::gpu_wgpu::drawing::GpuSprite;
use crate::gpu_wgpu::drawing::TextureBinding;
use crate::gpu_wgpu::drawing::sprite_uv_pixels;
use crate::gpu_wgpu::drawing::sprite_uv_region;
use crate::instance_upload_batch::Updates;
use crate::visual::draw::RenderItem;
use std::collections::BTreeMap;
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Work {
    pub buffer_allocations: u64,
    pub buffer_releases: u64,
    pub output_uploads: u64,
    pub output_bytes: u64,
    pub upload_batches: u64,
}
#[derive(Debug)]
pub struct Row {
    slot: usize,
    pub instance: wgpu::Buffer,
    pub affine: wgpu::Buffer,
    gpu: GpuSprite,
    basis: [f32; 4],
}
#[derive(Debug, Default)]
pub struct Instances {
    // Dense sprite-only allocation pool. A verified frame assigns draw slots;
    // unrelated meshes/particles do not determine GPU allocation lifetime.
    rows: Vec<Row>,
    prepared: bool,
    pub work: Work,
    pub observation: Option<crate::sprite_upload_events::Capture>,
}
impl Instances {
    pub fn payload_bytes(&self) -> u64 {
        // Both buffers have fixed, four-byte-aligned layouts; no per-frame scan.
        self.rows.len() as u64 * Self::row_bytes()
    }
    fn row_bytes() -> u64 {
        (std::mem::size_of::<GpuSprite>() + std::mem::size_of::<[f32; 4]>()) as u64
    }
    pub fn clear(&mut self) {
        self.work.buffer_releases += self.rows.len() as u64 * 2;
        self.rows.clear();
        self.prepared = false;
    }
    /// Retain only device-local output storage while the restored UI is pending.
    /// Old slots cannot be consumed until a complete candidate set is validated.
    pub fn detach_for_restore(&mut self) {
        self.prepared = false;
    }
    pub fn retain_draws(&mut self, items: &[RenderItem]) {
        let before = self.rows.len();
        let mut count = 0;
        for (slot, item) in items.iter().enumerate() {
            if matches!(item, RenderItem::Sprite(_)) {
                if let Some(row) = self.rows.get_mut(count) {
                    row.slot = slot;
                }
                count += 1;
            }
        }
        self.rows.truncate(count);
        self.work.buffer_releases += (before - self.rows.len()) as u64 * 2;
    }
    pub fn live_slots(&self) -> usize {
        self.rows.len()
    }
    pub fn get(&self, slot: usize) -> Result<&Row, String> {
        if !self.prepared {
            return Err("NATIVE_SPRITE_INSTANCE_MISSING".into());
        }
        self.rows
            .binary_search_by_key(&slot, |r| r.slot)
            .ok()
            .map(|index| &self.rows[index])
            .ok_or("NATIVE_SPRITE_INSTANCE_MISSING".into())
    }
    pub fn prepare(
        &mut self,
        items: &[RenderItem],
        textures: &BTreeMap<String, TextureBinding>,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        max_bytes: u64,
    ) -> Result<(), String> {
        self.prepare_with_atlas(items,textures,None,device,queue,max_bytes)
    }
    pub(crate) fn prepare_with_atlas(
        &mut self,
        items: &[RenderItem],
        textures: &BTreeMap<String, TextureBinding>,
        atlas: Option<&crate::glyph_atlas::Atlas>,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        max_bytes: u64,
    ) -> Result<(), String> {
        if items.len() > 65536 {
            return Err("NATIVE_SPRITE_INSTANCE_BUDGET".into());
        }
        // Validate all candidates before mutating cache; no partial successful frame.
        let validation = crate::render_timeline::resource_scope("sprites.validate");
        let mut candidates = Vec::new();
        for (slot, item) in items.iter().enumerate() {
            let RenderItem::Sprite(sprite) = item else {
                continue;
            };
            let mut gpu = sprite.gpu;
            let binding = textures
                .get(&sprite.cache_key)
                .ok_or("NATIVE_SPRITE_TEXTURE_MISSING")?;
            if let Some(region) = sprite.atlas_region {
                let uv = if sprite.atlas_pixels {
                    sprite_uv_pixels(region, binding.dimensions)?
                } else {
                    sprite_uv_region(region, binding.dimensions)
                };
                gpu.uv_origin = [uv[0], uv[1]];
                gpu.uv_size = [uv[2], uv[3]];
            }
            let basis = sprite.affine_basis.unwrap_or([1., 0., 0., 1.]);
            if let Some(atlas)=atlas {
                if let Some((origin,size))=atlas.uv(&sprite.cache_key,gpu.uv_origin,gpu.uv_size)? {
                    gpu.uv_origin=origin;gpu.uv_size=size;
                } else if sprite.ui_raster.as_ref().is_some_and(|s|s.alpha().is_some()) {
                    return Err("NATIVE_UI_ATLAS_SLOT_MISSING".into());
                }
            }
            if bytemuck::cast_slice::<GpuSprite, f32>(&[gpu])
                .iter()
                .chain(basis.iter())
                .any(|n| !n.is_finite())
            {
                return Err("NATIVE_SPRITE_INSTANCE_INVALID".into());
            }
            candidates.push((slot, gpu, basis));
        }
        if candidates.len() as u64 * Self::row_bytes() > max_bytes {
            return Err("STATIC_RESOURCE_GPU_BUDGET_EXCEEDED".into());
        }
        drop(validation);
        let retirement = crate::render_timeline::resource_scope("sprites.retire");
        let before = self.rows.len();
        self.rows.truncate(candidates.len());
        self.work.buffer_releases += (before - self.rows.len()) as u64 * 2;
        drop(retirement);
        // Cold/growing frames share one staging upload. Pure warm changes keep
        // queue writes, avoiding an extra encoder and submission for small edits.
        let has_new_buffers = candidates.len() > self.rows.len();
        let mut updates = Updates::default();
        for (ordinal, (slot, gpu, basis)) in candidates.into_iter().enumerate() {
            if let Some(row) = self.rows.get_mut(ordinal) {
                row.slot = slot;
                if bytemuck::bytes_of(&row.gpu) != bytemuck::bytes_of(&gpu) {
                    let _write = crate::render_timeline::sum_cpu_scope("sprites.changed-instance");
                    if has_new_buffers {
                        updates.push(&row.instance, bytemuck::bytes_of(&gpu));
                    } else {
                        queue.write_buffer(&row.instance, 0, bytemuck::bytes_of(&gpu));
                    }
                    if let Some(trace) = &mut self.observation
                        && trace.active()
                    {
                        let RenderItem::Sprite(sprite) = &items[slot] else {
                            unreachable!()
                        };
                        trace.record(
                            sprite.upload_identity.as_ref(),
                            "buffer-write",
                            "sprite-instance",
                            &crate::sprite_upload_events::changed(Some(&row.gpu), &gpu),
                            64,
                        );
                    }
                    row.gpu = gpu;
                    self.work.output_uploads += 1;
                    self.work.output_bytes += 64;
                }
                if bytemuck::bytes_of(&row.basis) != bytemuck::bytes_of(&basis) {
                    let _write = crate::render_timeline::sum_cpu_scope("sprites.changed-affine");
                    if has_new_buffers {
                        updates.push(&row.affine, bytemuck::bytes_of(&basis));
                    } else {
                        queue.write_buffer(&row.affine, 0, bytemuck::bytes_of(&basis));
                    }
                    if let Some(trace) = &mut self.observation
                        && trace.active()
                    {
                        let RenderItem::Sprite(sprite) = &items[slot] else {
                            unreachable!()
                        };
                        trace.record(
                            sprite.upload_identity.as_ref(),
                            "buffer-write",
                            "sprite-affine",
                            &["basis"],
                            16,
                        );
                    }
                    row.basis = basis;
                    self.work.output_uploads += 1;
                    self.work.output_bytes += 16;
                }
            } else {
                let _create = crate::render_timeline::sum_cpu_scope("sprites.buffer-create");
                let instance = device.create_buffer(&wgpu::BufferDescriptor {
                    label: Some("generic-player-sprite-instance"),
                    size: std::mem::size_of::<GpuSprite>() as u64,
                    usage: wgpu::BufferUsages::VERTEX | wgpu::BufferUsages::COPY_DST,
                    mapped_at_creation: false,
                });
                updates.push(&instance, bytemuck::bytes_of(&gpu));
                if let Some(trace) = &mut self.observation
                    && trace.active()
                {
                    let RenderItem::Sprite(sprite) = &items[slot] else {
                        unreachable!()
                    };
                    trace.record(
                        sprite.upload_identity.as_ref(),
                        "buffer-initialize",
                        "sprite-instance",
                        &crate::sprite_upload_events::changed(None, &gpu),
                        64,
                    );
                }
                let affine = device.create_buffer(&wgpu::BufferDescriptor {
                    label: Some("generic-player-sprite-affine"),
                    size: std::mem::size_of::<[f32; 4]>() as u64,
                    usage: wgpu::BufferUsages::VERTEX | wgpu::BufferUsages::COPY_DST,
                    mapped_at_creation: false,
                });
                updates.push(&affine, bytemuck::bytes_of(&basis));
                if let Some(trace) = &mut self.observation
                    && trace.active()
                {
                    let RenderItem::Sprite(sprite) = &items[slot] else {
                        unreachable!()
                    };
                    trace.record(
                        sprite.upload_identity.as_ref(),
                        "buffer-initialize",
                        "sprite-affine",
                        &["basis"],
                        16,
                    );
                }
                self.rows.push(Row {
                    slot,
                    instance,
                    affine,
                    gpu,
                    basis,
                });
                self.work.buffer_allocations += 2;
                self.work.output_uploads += 2;
                self.work.output_bytes += 80;
            }
        }
        // The fully validated candidate set bounds this frame-local payload.
        debug_assert!(updates.bytes.len() as u64 <= max_bytes);
        debug_assert!(updates.bytes.len() <= 65536 * 80);
        self.work.upload_batches += u64::from(updates.flush(device, queue));
        self.prepared = true;
        Ok(())
    }
}
