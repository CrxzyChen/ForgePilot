//! Device-local glyph pages. Text owns the immutable alpha payload, not these slots.
use crate::{gpu_wgpu::drawing::TextureBinding, ui_raster_v2::GPU_LIMIT};
use ai_game_core::text::Glyph;
use std::{
    collections::{BTreeMap, BTreeSet},
    sync::{
        Arc,
        atomic::{AtomicBool, AtomicU64, Ordering},
    },
};
const PAGE_SIDE: u32 = 1024;
const PAGE_LIMIT: usize = 64;
const ENTRY_LIMIT: usize = 65536;
const PAGE_SLOTS: u32 = 4096;
const BOUNDS_BYTES: u64 = PAGE_SLOTS as u64 * 16;
#[derive(Debug, Clone, Copy)]
struct Rect {
    x: u32,
    y: u32,
    w: u32,
    h: u32,
}
#[derive(Debug, Clone, Default)]
struct Packing {
    shelves: Vec<(u32, u32, u32)>,
    bottom: u32,
}
impl Packing {
    fn allocate(&mut self, w: u32, h: u32, size: [u32; 2]) -> Option<Rect> {
        for (y, height, right) in &mut self.shelves {
            if h <= *height && right.checked_add(w)? <= size[0] {
                let rect = Rect {
                    x: *right,
                    y: *y,
                    w,
                    h,
                };
                *right += w;
                return Some(rect);
            }
        }
        if w > size[0] || self.bottom.checked_add(h)? > size[1] {
            return None;
        }
        let rect = Rect {
            x: 0,
            y: self.bottom,
            w,
            h,
        };
        self.shelves.push((self.bottom, h, w));
        self.bottom += h;
        Some(rect)
    }
}
#[derive(Debug, Default)]
struct Ledger {
    bytes: AtomicU64,
    retiring: AtomicU64,
    leases: AtomicU64,
    staging: AtomicU64,
    released: AtomicU64,
}
#[derive(Debug)]
struct Allocation {
    binding: TextureBinding,
    bounds: wgpu::Buffer,
    bytes: u64,
    leases: AtomicU64,
    retired: AtomicBool,
    ledger: Arc<Ledger>,
}
impl Allocation {
    fn retire(&self) {
        if !self.retired.swap(true, Ordering::AcqRel) {
            self.ledger.retiring.fetch_add(self.bytes, Ordering::AcqRel);
        }
    }
}
impl Drop for Allocation {
    fn drop(&mut self) {
        self.ledger.bytes.fetch_sub(self.bytes, Ordering::AcqRel);
        if self.retired.load(Ordering::Acquire) {
            self.ledger.retiring.fetch_sub(self.bytes, Ordering::AcqRel);
        }
        self.ledger.released.fetch_add(1, Ordering::AcqRel);
    }
}
struct Lease(Arc<Allocation>);
impl Lease {
    fn new(a: &Arc<Allocation>) -> Self {
        a.leases.fetch_add(1, Ordering::AcqRel);
        a.ledger.leases.fetch_add(1, Ordering::AcqRel);
        Self(a.clone())
    }
}
impl Drop for Lease {
    fn drop(&mut self) {
        self.0.leases.fetch_sub(1, Ordering::AcqRel);
        self.0.ledger.leases.fetch_sub(1, Ordering::AcqRel);
    }
}
struct Staging {
    _buffer: wgpu::Buffer,
    bytes: u64,
    ledger: Arc<Ledger>,
}
impl Drop for Staging {
    fn drop(&mut self) {
        self.ledger.staging.fetch_sub(self.bytes, Ordering::AcqRel);
    }
}
#[derive(Debug)]
struct Page {
    allocation: Arc<Allocation>,
    packing: Packing,
    size: [u32; 2],
    entries: u32,
}
#[derive(Debug, Clone, Copy)]
struct Slot {
    generation: u64,
    page: u64,
    index: u32,
    rect: Rect,
    pad: [u32; 2],
    dimensions: [u32; 2],
}
#[derive(Debug)]
struct Pending {
    glyph: Arc<Glyph>,
    slot: Slot,
}
#[derive(Debug, Default, Clone, Copy, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Work {
    pub pages_created: u64,
    pub evictions: u64,
    pub glyph_uploads: u64,
    pub upload_batches: u64,
    pub glyph_bytes: u64,
    pub copied_bytes: u64,
    pub staging_bytes: u64,
    pub bounds_bytes: u64,
    pub cache_hits: u64,
}
#[derive(Debug, Default)]
pub(crate) struct Atlas {
    generation: Option<u64>,
    next_page: u64,
    pages: BTreeMap<u64, Page>,
    slots: BTreeMap<String, Slot>,
    selected: BTreeSet<u64>,
    pending: Vec<Pending>,
    ledger: Arc<Ledger>,
    pub work: Work,
}
pub(crate) struct Plan {
    page: Option<u64>,
    size: [u32; 2],
    packing: Packing,
    rect: Rect,
    pad: [u32; 2],
    dimensions: [u32; 2],
}
impl Plan {
    pub fn new_bytes(&self) -> u64 {
        if self.page.is_none() {
            self.size[0] as u64 * self.size[1] as u64 * 4 + BOUNDS_BYTES
        } else {
            0
        }
    }
}
impl Atlas {
    pub fn generation(&mut self, generation: u64) -> Result<(), String> {
        if self.generation.is_some_and(|v| v != generation) {
            return Err("NATIVE_UI_ATLAS_DEVICE_GENERATION".into());
        }
        self.generation = Some(generation);
        Ok(())
    }
    pub fn contains(&self, key: &str) -> bool {
        self.slots.contains_key(key)
    }
    /// Logical scene ownership; submitted/retiring work remains in payload_bytes
    /// for admission budgets and is reported separately by observation().
    pub fn owned_page_bytes(&self) -> u64 {
        self.pages.values().map(|page| page.allocation.bytes).sum()
    }
    pub fn payload_bytes(&self) -> u64 {
        self.ledger.bytes.load(Ordering::Acquire) + self.ledger.staging.load(Ordering::Acquire)
    }
    pub fn observation(&self) -> serde_json::Value {
        serde_json::json!({"generation":self.generation,"pages":self.pages.len(),"entries":self.slots.len(),"residentPageBytes":self.ledger.bytes.load(Ordering::Acquire),"retiringPageBytes":self.ledger.retiring.load(Ordering::Acquire),"inFlightPageLeases":self.ledger.leases.load(Ordering::Acquire),"inFlightStagingBytes":self.ledger.staging.load(Ordering::Acquire),"pagesReleased":self.ledger.released.load(Ordering::Acquire),"pendingGlyphs":self.pending.len(),"work":self.work,"scope":"tracked allocations and queue-completion leases; not physical VRAM or performance qualification"})
    }
    pub fn select(&mut self, keys: &BTreeSet<String>) {
        self.selected = keys
            .iter()
            .filter_map(|key| self.slots.get(key).map(|s| s.page))
            .collect();
    }
    pub fn prune(&mut self, textures: &BTreeMap<String, TextureBinding>) {
        self.slots.retain(|key, _| textures.contains_key(key));
        let occupied: BTreeSet<_> = self
            .slots
            .values()
            .map(|s| s.page)
            .chain(self.pending.iter().map(|p| p.slot.page))
            .collect();
        self.pages.retain(|id, page| {
            if occupied.contains(id) {
                true
            } else {
                page.allocation.retire();
                false
            }
        });
        self.selected.retain(|id| self.pages.contains_key(id));
    }
    /// Only complete, unselected pages are candidates. Slots are never overwritten in place.
    pub fn evict(&mut self) -> Option<Vec<String>> {
        let id = *self
            .pages
            .iter()
            .find(|(id, p)| {
                !self.selected.contains(id)
                    && p.allocation.leases.load(Ordering::Acquire) == 0
                    && !self.pending.iter().any(|p| p.slot.page == **id)
            })?
            .0;
        let keys = self
            .slots
            .iter()
            .filter(|(_, s)| s.page == id)
            .map(|(key, _)| key.clone())
            .collect::<Vec<_>>();
        for key in &keys {
            self.slots.remove(key);
        }
        self.pages.remove(&id).unwrap().allocation.retire();
        self.work.evictions += 1;
        Some(keys)
    }
    pub fn plan(&self, dimensions: [u32; 2], max: u32) -> Result<Plan, String> {
        let [w, h] = dimensions;
        crate::ui_raster_v2::payload(dimensions, max, 0)?;
        if self.slots.len() >= ENTRY_LIMIT {
            return Err("NATIVE_UI_TEXTURE_CAPACITY".into());
        }
        let pad = [
            u32::from(w.checked_add(2).is_some_and(|n| n <= max)),
            u32::from(h.checked_add(2).is_some_and(|n| n <= max)),
        ];
        // At the device edge reserve the entire axis; any remaining texel is an extruded edge.
        let extent = [
            if pad[0] == 0 { max } else { w + 2 },
            if pad[1] == 0 { max } else { h + 2 },
        ];
        for (id, page) in &self.pages {
            if page.entries >= PAGE_SLOTS {
                continue;
            }
            let mut packing = page.packing.clone();
            if let Some(rect) = packing.allocate(extent[0], extent[1], page.size) {
                return Ok(Plan {
                    page: Some(*id),
                    size: page.size,
                    packing,
                    rect,
                    pad,
                    dimensions,
                });
            }
        }
        if self.pages.len() >= PAGE_LIMIT {
            return Err("NATIVE_UI_TEXTURE_CAPACITY".into());
        }
        let size = extent.map(|n| n.max(PAGE_SIDE.min(max)).next_power_of_two().min(max));
        let mut packing = Packing::default();
        let rect = packing
            .allocate(extent[0], extent[1], size)
            .ok_or("NATIVE_UI_TEXTURE_DIMENSIONS")?;
        Ok(Plan {
            page: None,
            size,
            packing,
            rect,
            pad,
            dimensions,
        })
    }
    pub fn install(
        &mut self,
        plan: Plan,
        glyph: Arc<Glyph>,
        device: &wgpu::Device,
        layout: &wgpu::BindGroupLayout,
    ) -> Result<TextureBinding, String> {
        let generation = self.generation.ok_or("NATIVE_UI_ATLAS_DEVICE_GENERATION")?;
        let id = if let Some(id) = plan.page {
            id
        } else {
            self.next_page = self
                .next_page
                .checked_add(1)
                .ok_or("NATIVE_UI_ATLAS_GENERATION_EXHAUSTED")?;
            let id = self.next_page;
            let texture = device.create_texture(&wgpu::TextureDescriptor {
                label: Some("ui-glyph-atlas-page"),
                size: wgpu::Extent3d {
                    width: plan.size[0],
                    height: plan.size[1],
                    depth_or_array_layers: 1,
                },
                mip_level_count: 1,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D2,
                format: wgpu::TextureFormat::Rgba8UnormSrgb,
                usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
                view_formats: &[],
            });
            let view = texture.create_view(&Default::default());
            let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
                label: Some("ui-glyph-atlas-linear-clamp"),
                mag_filter: wgpu::FilterMode::Linear,
                min_filter: wgpu::FilterMode::Linear,
                mipmap_filter: wgpu::MipmapFilterMode::Linear,
                address_mode_u: wgpu::AddressMode::ClampToEdge,
                address_mode_v: wgpu::AddressMode::ClampToEdge,
                ..Default::default()
            });
            let bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("ui-glyph-atlas-page"),
                layout,
                entries: &[
                    wgpu::BindGroupEntry {
                        binding: 0,
                        resource: wgpu::BindingResource::TextureView(&view),
                    },
                    wgpu::BindGroupEntry {
                        binding: 1,
                        resource: wgpu::BindingResource::Sampler(&sampler),
                    },
                ],
            });
            let bytes = plan.new_bytes();
            self.ledger.bytes.fetch_add(bytes, Ordering::AcqRel);
            let binding = TextureBinding {
                view,
                sampler,
                _texture: texture,
                bind_group,
                dimensions: plan.size,
            };
            let bounds = device.create_buffer(&wgpu::BufferDescriptor {
                label: Some("ui-glyph-atlas-bounds"),
                size: BOUNDS_BYTES,
                usage: wgpu::BufferUsages::VERTEX | wgpu::BufferUsages::COPY_DST,
                mapped_at_creation: false,
            });
            self.pages.insert(
                id,
                Page {
                    allocation: Arc::new(Allocation {
                        binding,
                        bounds,
                        bytes,
                        leases: AtomicU64::new(0),
                        retired: AtomicBool::new(false),
                        ledger: self.ledger.clone(),
                    }),
                    packing: Packing::default(),
                    size: plan.size,
                    entries: 0,
                },
            );
            self.work.pages_created += 1;
            id
        };
        let page = self
            .pages
            .get_mut(&id)
            .ok_or("NATIVE_UI_ATLAS_PAGE_MISSING")?;
        page.packing = plan.packing;
        let slot = Slot {
            generation,
            page: id,
            index: page.entries,
            rect: plan.rect,
            pad: plan.pad,
            dimensions: plan.dimensions,
        };
        page.entries += 1;
        let mut alias = page.allocation.binding.clone();
        alias.dimensions = plan.dimensions;
        self.slots.insert(glyph.texture_key.clone(), slot);
        self.selected.insert(id);
        self.pending.push(Pending { glyph, slot });
        Ok(alias)
    }
    pub fn uv(
        &self,
        key: &str,
        origin: [f32; 2],
        size: [f32; 2],
    ) -> Result<Option<([f32; 2], [f32; 2])>, String> {
        let Some(slot) = self.slots.get(key) else {
            return Ok(None);
        };
        if Some(slot.generation) != self.generation {
            return Err("NATIVE_UI_ATLAS_DEVICE_GENERATION".into());
        }
        let page = self
            .pages
            .get(&slot.page)
            .ok_or("NATIVE_UI_ATLAS_PAGE_MISSING")?;
        // Interpolate glyph-local UVs before adding the page offset. Translating
        // in the vertex stage loses precision on small minified glyphs.
        let _ = page;
        Ok(Some((origin, size)))
    }
    pub fn bounds(&self, key: &str) -> Result<Option<wgpu::BufferSlice<'_>>, String> {
        let Some(slot) = self.slots.get(key) else {
            return Ok(None);
        };
        let page = self
            .pages
            .get(&slot.page)
            .ok_or("NATIVE_UI_ATLAS_PAGE_MISSING")?;
        Ok(Some(page.allocation.bounds.slice(
            slot.index as u64 * 16..(slot.index as u64 + 1) * 16,
        )))
    }
    pub fn staging_bytes(&self) -> Result<u64, String> {
        self.pending
            .iter()
            .try_fold(0u64, |total, p| {
                total.checked_add(
                    u64::from((p.slot.rect.w * 4).div_ceil(256) * 256) * u64::from(p.slot.rect.h)
                        + 16,
                )
            })
            .ok_or_else(|| "NATIVE_UI_TEXTURE_CAPACITY".into())
    }
    pub fn flush(&mut self, device: &wgpu::Device, queue: &wgpu::Queue) -> Result<(), String> {
        if self.pending.is_empty() {
            return Ok(());
        }
        for p in &self.pending {
            if !self.pages.contains_key(&p.slot.page) {
                return Err("NATIVE_UI_ATLAS_PAGE_MISSING".into());
            }
            if Some(p.slot.generation) != self.generation {
                return Err("NATIVE_UI_ATLAS_DEVICE_GENERATION".into());
            }
        }
        let bytes = self.staging_bytes()?;
        if bytes > GPU_LIMIT {
            return Err("NATIVE_UI_TEXTURE_CAPACITY".into());
        }
        let buffer = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("ui-glyph-atlas-batch"),
            size: bytes,
            usage: wgpu::BufferUsages::COPY_SRC,
            mapped_at_creation: true,
        });
        let mut encoder = device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
            label: Some("ui-glyph-atlas-batch"),
        });
        let mut page_ids = BTreeSet::new();
        let mut offset = 0u64;
        {
            let mut mapped = buffer
                .slice(..)
                .get_mapped_range_mut()
                .map_err(|_| "NATIVE_UI_ATLAS_STAGING_MAP")?;
            for pending in &self.pending {
                let slot = pending.slot;
                let glyph = &pending.glyph;
                let row_bytes = (slot.rect.w * 4).div_ceil(256) * 256;
                for y in 0..slot.rect.h {
                    for x in 0..slot.rect.w {
                        let sx = x.saturating_sub(slot.pad[0]).min(glyph.width - 1);
                        let sy = y.saturating_sub(slot.pad[1]).min(glyph.height - 1);
                        let a = glyph.alpha[(sy * glyph.width + sx) as usize];
                        let index = offset as usize + (y * row_bytes + x * 4) as usize;
                        mapped
                            .slice(index..index + 4)
                            .copy_from_slice(&[255, 255, 255, a]);
                    }
                }
                let page = self
                    .pages
                    .get(&slot.page)
                    .ok_or("NATIVE_UI_ATLAS_PAGE_MISSING")?;
                encoder.copy_buffer_to_texture(
                    wgpu::TexelCopyBufferInfo {
                        buffer: &buffer,
                        layout: wgpu::TexelCopyBufferLayout {
                            offset,
                            bytes_per_row: Some(row_bytes),
                            rows_per_image: Some(slot.rect.h),
                        },
                    },
                    wgpu::TexelCopyTextureInfo {
                        texture: &page.allocation.binding._texture,
                        mip_level: 0,
                        origin: wgpu::Origin3d {
                            x: slot.rect.x,
                            y: slot.rect.y,
                            z: 0,
                        },
                        aspect: wgpu::TextureAspect::All,
                    },
                    wgpu::Extent3d {
                        width: slot.rect.w,
                        height: slot.rect.h,
                        depth_or_array_layers: 1,
                    },
                );
                offset += u64::from(row_bytes) * u64::from(slot.rect.h);
                let start = [slot.rect.x + slot.pad[0], slot.rect.y + slot.pad[1]];
                let bounds: [f32; 4] = std::array::from_fn(|i| {
                    let axis = i % 2;
                    let pixel = if i < 2 {
                        start[axis] as f32 + 0.5
                    } else {
                        (start[axis] + slot.dimensions[axis]) as f32 - 0.5
                    };
                    pixel / page.size[axis] as f32
                });
                mapped
                    .slice(offset as usize..offset as usize + 16)
                    .copy_from_slice(bytemuck::bytes_of(&bounds));
                encoder.copy_buffer_to_buffer(
                    &buffer,
                    offset,
                    &page.allocation.bounds,
                    slot.index as u64 * 16,
                    16,
                );
                offset += 16;
                self.work.bounds_bytes += 16;
                page_ids.insert(slot.page);
                self.work.glyph_uploads += 1;
                self.work.glyph_bytes += glyph.alpha.len() as u64 * 4;
                self.work.copied_bytes += slot.rect.w as u64 * slot.rect.h as u64 * 4;
            }
        }
        buffer.unmap();
        queue.submit([encoder.finish()]);
        self.ledger.staging.fetch_add(bytes, Ordering::AcqRel);
        self.work.staging_bytes += bytes;
        self.work.upload_batches += 1;
        let staging = Staging {
            _buffer: buffer,
            bytes,
            ledger: self.ledger.clone(),
        };
        let leases = self.leases(&page_ids);
        queue.on_submitted_work_done(move || {
            drop(staging);
            drop(leases)
        });
        self.pending.clear();
        Ok(())
    }
    fn leases(&self, ids: &BTreeSet<u64>) -> Vec<Lease> {
        ids.iter()
            .filter_map(|id| self.pages.get(id))
            .map(|p| Lease::new(&p.allocation))
            .collect()
    }
    pub fn submitted(&self, queue: &wgpu::Queue) {
        if self.selected.is_empty() {
            return;
        }
        let leases = self.leases(&self.selected);
        queue.on_submitted_work_done(move || drop(leases));
    }
    pub fn clear(&mut self) {
        self.pending.clear();
        self.slots.clear();
        self.selected.clear();
        for (_, page) in std::mem::take(&mut self.pages) {
            page.allocation.retire();
        }
    }
}
impl Drop for Atlas {
    fn drop(&mut self) {
        self.clear();
    }
}

pub(crate) fn ui_bytes(resources: &crate::render_resources::RenderResources) -> u64 {
    resources
        .content
        .ui_texture_sources
        .keys()
        .filter(|key| !resources.gpu.glyph_atlas.contains(key))
        .filter_map(|key| resources.gpu.texture_cache.get(key))
        .map(|b| b.dimensions[0] as u64 * b.dimensions[1] as u64 * 4)
        .sum::<u64>()
        + resources.gpu.glyph_atlas.payload_bytes()
}
fn evict(resources: &mut crate::render_resources::RenderResources) -> bool {
    let Some(keys) = resources.gpu.glyph_atlas.evict() else {
        return false;
    };
    for key in keys {
        resources.gpu.texture_cache.remove(&key);
        resources.content.ui_texture_sources.remove(&key);
    }
    true
}
pub(crate) fn load(
    renderer: &mut crate::gpu_wgpu::render_pipeline::preparation::Access<'_>,
    source: &crate::ui_raster_v2::Source,
    glyph: &Arc<Glyph>,
) -> Result<(), String> {
    let key = source.key();
    renderer
        .state
        .resources
        .gpu
        .glyph_atlas
        .generation(renderer.gpu.generation)?;
    if renderer.state.resources.gpu.texture_cache.contains_key(key) {
        if !renderer.state.resources.gpu.glyph_atlas.contains(key) {
            return Err("NATIVE_UI_TEXTURE_IDENTITY".into());
        }
        renderer
            .state
            .resources
            .content
            .ui_texture_sources
            .insert(key.into(), source.weak());
        renderer.state.resources.gpu.ui_texture_work.cache_hits += 1;
        renderer.state.resources.gpu.glyph_atlas.work.cache_hits += 1;
        return Ok(());
    }
    let dimensions = source.dimensions();
    let max = renderer.gpu.device.limits().max_texture_dimension_2d;
    let logical = crate::ui_raster_v2::payload(dimensions, max, 0)?;
    if glyph.alpha.len() as u64 * 4 != logical {
        return Err("NATIVE_UI_TEXTURE_PAYLOAD".into());
    }
    let plan = loop {
        let plan = match renderer
            .state
            .resources
            .gpu
            .glyph_atlas
            .plan(dimensions, max)
        {
            Ok(plan) => plan,
            Err(error) => {
                if error == "NATIVE_UI_TEXTURE_CAPACITY" && evict(&mut renderer.state.resources) {
                    continue;
                }
                return Err(error);
            }
        };
        let bytes = plan.new_bytes();
        if ui_bytes(&renderer.state.resources)
            .checked_add(bytes)
            .is_none_or(|v| v > GPU_LIMIT)
        {
            if evict(&mut renderer.state.resources) {
                continue;
            }
            return Err("NATIVE_UI_TEXTURE_CAPACITY".into());
        }
        if let Err(error) = renderer.reserve_static_gpu_payload(bytes) {
            if evict(&mut renderer.state.resources) {
                continue;
            }
            return Err(error);
        }
        break plan;
    };
    let binding = renderer.state.resources.gpu.glyph_atlas.install(
        plan,
        glyph.clone(),
        renderer.gpu.device,
        renderer.gpu.sprite_bind_group_layout,
    )?;
    renderer
        .state
        .resources
        .gpu
        .texture_cache
        .insert(key.into(), binding);
    renderer
        .state
        .resources
        .content
        .ui_texture_sources
        .insert(key.into(), source.weak());
    renderer.state.resources.gpu.ui_texture_work.uploads += 1;
    renderer.state.resources.gpu.ui_texture_work.uploaded_bytes += logical;
    if let Some(trace) = &mut renderer.state.frame_upload_observation {
        trace.texture(
            None,
            key.strip_prefix("ui2:glyph:")
                .and_then(|s| s.split(':').next())
                .unwrap_or(""),
            logical as usize,
            dimensions,
        );
    }
    Ok(())
}
pub(crate) fn flush(
    renderer: &mut crate::gpu_wgpu::render_pipeline::preparation::Access<'_>,
) -> Result<(), String> {
    let bytes = renderer.state.resources.gpu.glyph_atlas.staging_bytes()?;
    if bytes == 0 {
        return Ok(());
    }
    if ui_bytes(&renderer.state.resources)
        .checked_add(bytes)
        .is_none_or(|v| v > GPU_LIMIT)
    {
        return Err("NATIVE_UI_TEXTURE_CAPACITY".into());
    }
    renderer.reserve_static_gpu_payload(bytes)?;
    renderer
        .state
        .resources
        .gpu
        .glyph_atlas
        .flush(renderer.gpu.device, renderer.gpu.queue)
}

#[cfg(test)]
#[path = "glyph_atlas_tests.rs"]
mod tests;
