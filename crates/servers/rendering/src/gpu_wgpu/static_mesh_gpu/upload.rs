//! Private resumable uploads. A binding is published only after every byte is written.
use super::*;
#[derive(Debug)]
pub struct Budget {
    pub bytes: usize,
    pub work: usize,
    pub parts: usize,
    pub blocked_bytes: bool,
    pub blocked_work: bool,
    pub blocked_parts: bool,
}
impl Default for Budget {
    fn default() -> Self {
        Self {
            bytes: 8 * 1024 * 1024,
            work: 16,
            parts: 64,
            blocked_bytes: false,
            blocked_work: false,
            blocked_parts: false,
        }
    }
}
impl Budget {
    pub fn item(&mut self) -> bool {
        if self.work == 0 {
            self.blocked_work = true;
            false
        } else {
            self.work -= 1;
            true
        }
    }
    pub fn assemble(&mut self, count: usize) -> bool {
        if self.parts < count {
            self.blocked_parts = true;
            false
        } else {
            self.parts -= count;
            true
        }
    }
    pub fn chunk(&mut self, remaining: usize, alignment: usize) -> usize {
        let size = remaining.min(self.bytes) / alignment * alignment;
        if size == 0 {
            self.blocked_bytes = true;
            return 0;
        }
        if !self.item() {
            return 0;
        }
        self.bytes -= size;
        size
    }
}
#[derive(Debug, Default)]
pub struct Image {
    binding: Option<TextureBinding>,
    level: usize,
    row: u32,
    written: u64,
}
impl Image {
    pub fn advance(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        layout: &wgpu::BindGroupLayout,
        levels: &[&RgbaImage],
        sampler: &wgpu::SamplerDescriptor<'_>,
        srgb: bool,
        embedded: bool,
        budget: &mut Budget,
        mut observation: Option<(
            &mut crate::static_upload_events::Capture,
            crate::static_upload_events::Resource<'_>,
        )>,
        mut controller: Option<(&mut crate::controller_upload_events::Capture, usize)>,
    ) -> Result<Option<TextureBinding>, String> {
        let base = levels.first().ok_or("MODEL_TEXTURE_MIPS_NOT_PREPARED")?;
        let dimensions = [base.width(), base.height()];
        if dimensions
            .iter()
            .any(|s| *s == 0 || *s > device.limits().max_texture_dimension_2d)
        {
            return Err("GLB texture exceeds device limit".into());
        }
        if self.binding.is_none() {
            if !budget.item() {
                return Ok(None);
            }
            let _cost = crate::render_timeline::sum_scope("static-upload.texture-create");
            let texture = device.create_texture(&wgpu::TextureDescriptor {
                label: Some("static-resource-texture"),
                size: wgpu::Extent3d {
                    width: dimensions[0],
                    height: dimensions[1],
                    depth_or_array_layers: 1,
                },
                mip_level_count: levels.len() as u32,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D2,
                format: if srgb {
                    wgpu::TextureFormat::Rgba8UnormSrgb
                } else {
                    wgpu::TextureFormat::Rgba8Unorm
                },
                usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
                view_formats: &[],
            });
            let view = texture.create_view(&Default::default());
            let sampler = device.create_sampler(sampler);
            let bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("static-resource-texture"),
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
            self.binding = Some(TextureBinding {
                view,
                sampler,
                _texture: texture,
                bind_group,
                dimensions,
            });
        }
        while self.level < levels.len() {
            let image = levels[self.level];
            let row_bytes = image.width() as usize * 4;
            let size = budget.chunk((image.height() - self.row) as usize * row_bytes, row_bytes);
            if size == 0 {
                return Ok(None);
            }
            let rows = (size / row_bytes) as u32;
            let offset = self.row as usize * row_bytes;
            let mut destination = self.binding.as_ref().unwrap()._texture.as_image_copy();
            destination.mip_level = self.level as u32;
            destination.origin.y = self.row;
            let _cost = crate::render_timeline::sum_scope("static-upload.texture-copy");
            queue.write_texture(
                destination,
                &image.as_raw()[offset..offset + size],
                wgpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(row_bytes as u32),
                    rows_per_image: Some(rows),
                },
                wgpu::Extent3d {
                    width: image.width(),
                    height: rows,
                    depth_or_array_layers: 1,
                },
            );
            if let Some((trace, resource)) = &mut observation {
                trace.texture(
                    *resource,
                    embedded,
                    size,
                    [image.width(), rows, self.level as u32],
                    !srgb,
                );
            }
            if let Some((trace, part)) = &mut controller {
                trace.material(
                    *part,
                    size,
                    Some(([image.width(), rows, self.level as u32], !srgb)),
                );
            }
            self.row += rows;
            if self.row == image.height() {
                self.level += 1;
                self.row = 0;
            }
            self.written += size as u64;
        }
        Ok(self.binding.take())
    }
}
#[derive(Debug, Default)]
pub struct Geometry {
    pub result: Vec<MeshGeometry>,
    groups: Vec<std::ops::Range<usize>>,
    group: usize,
    part: usize,
    offset: usize,
    buffer: Option<wgpu::Buffer>,
    buffer_offset: u64,
}
impl Geometry {
    pub fn advance(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        model: &static_glb::StaticModel,
        budget: &mut Budget,
        mut observation: Option<(
            &mut crate::static_upload_events::Capture,
            crate::static_upload_events::Resource<'_>,
        )>,
    ) -> Result<bool, String> {
        if self.groups.is_empty() {
            self.groups = geometry_groups(model, device.limits().max_buffer_size)?;
        }
        while self.group < self.groups.len() {
            let group = self.groups[self.group].clone();
            if self.buffer.is_none() {
                if !budget.item() {
                    return Ok(false);
                }
                let size = model.parts[group.clone()]
                    .iter()
                    .map(geometry_bytes)
                    .sum();
                let _cost = crate::render_timeline::sum_scope("static-upload.vertices-create");
                self.buffer = Some(device.create_buffer(&wgpu::BufferDescriptor {
                    label: Some("static-model-vertices"),
                    size,
                    usage: crate::gpu_wgpu::ray_scene::vertex_usage(device) | wgpu::BufferUsages::VERTEX
                        | wgpu::BufferUsages::INDEX
                        | wgpu::BufferUsages::COPY_DST
                        | wgpu::BufferUsages::COPY_SRC,
                    mapped_at_creation: false,
                }));
                self.part = group.start;
                self.buffer_offset = 0;
            }
            while self.part < group.end {
                let buffer = self.buffer.as_ref().unwrap();
                let start = self.buffer_offset + self.offset as u64;
                let size = budget.chunk(
                    (buffer.size() - start) as usize,
                    wgpu::COPY_BUFFER_ALIGNMENT as usize,
                );
                if size == 0 {
                    return Ok(false);
                }
                let _cost = crate::render_timeline::sum_scope("static-upload.vertices");
                let mut write = queue
                    .write_buffer_with(buffer, start, wgpu::BufferSize::new(size as u64).unwrap())
                    .ok_or("STATIC_MESH_STAGING_ALLOCATION_FAILED")?;
                let mut written = 0;
                while written < size {
                    let part = &model.parts[self.part];
                    let vertices = bytemuck::cast_slice::<_, u8>(&part.vertices);
                    let indices = part.mobile_upload.as_ref().map_or(&[][..], |p| bytemuck::cast_slice(&p.indices));
                    let bytes = if self.offset < vertices.len() { &vertices[self.offset..] }
                        else { &indices[self.offset - vertices.len()..] };
                    let count = (size - written).min(bytes.len());
                    write.slice(written..written + count).copy_from_slice(&bytes[..count]);
                    written += count;
                    self.offset += count;
                    if self.offset == vertices.len() + indices.len() {
                        let end = self.buffer_offset + vertices.len() as u64;
                        self.result.push(MeshGeometry {
                            survey: part.mobile_upload.as_ref().and_then(|p|p.survey.clone()),
                            clusters: part.mobile_upload.as_ref().filter(|p| !p.clusters.is_empty()).map(|p| p.clusters.clone()),
                            buffer: buffer.clone(),
                            bytes: self.buffer_offset..end,
                            raster_indices: part.mobile_upload.as_ref().filter(|p| !p.indices.is_empty())
                                .map(|p| end..end + p.corner_count as u64 * 4),
                            corner_order: part.mobile_upload.as_ref().filter(|p| !p.indices.is_empty()).map(|p| p.indices.clone()),
                        });
                        self.buffer_offset = end + indices.len() as u64;
                        self.offset = 0;
                        self.part += 1;
                    }
                }
                drop(write);
                if let Some((trace, resource)) = &mut observation {
                    trace.vertices(*resource, size);
                }
            }
            self.buffer = None;
            self.group += 1;
        }
        Ok(true)
    }
}
#[derive(Default)]
pub struct Upload {
    geometry: Geometry,
    geometry_ready: bool,
    provided_geometry: bool,
    skip_waterlines: bool,
    parts: Vec<MeshPartBinding>,
    textures: Vec<std::sync::Arc<textures::Binding>>,
    cache: BTreeMap<String, usize>,
    shared: Vec<(std::sync::Arc<()>, u64)>,
    data_bindings: BTreeMap<MaterialDataKey, wgpu::BindGroup>,
    image: Image,
}
impl std::fmt::Debug for Upload {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Upload")
            .field("parts", &self.parts.len())
            .field("textures", &self.textures.len())
            .finish_non_exhaustive()
    }
}
impl Upload {
    pub(crate) fn with_waterlines(prepare: bool) -> Self {
        Self { skip_waterlines: !prepare, ..Self::default() }
    }
    pub fn with_geometry(geometry: &[MeshGeometry]) -> Self {
        let mut s = Self::default();
        s.geometry.result = geometry.to_vec();
        s.geometry_ready = true;
        s.provided_geometry = true;
        s
    }
    pub fn advance(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        layout: &wgpu::BindGroupLayout,
        data_layout: &wgpu::BindGroupLayout,
        white: &TextureBinding,
        model: &static_glb::StaticModel,
        budget: &mut Budget,
        mut observation: Option<(
            &mut crate::static_upload_events::Capture,
            crate::static_upload_events::Resource<'_>,
        )>,
        mut controller: Option<(&mut crate::controller_upload_events::Capture, usize)>,
        mut shared: Option<&mut textures::Pool>,
    ) -> Result<Option<MeshBinding>, String> {
        if !self.geometry_ready {
            self.geometry_ready = self.geometry.advance(
                device,
                queue,
                model,
                budget,
                observation.as_mut().map(|(t, r)| (&mut **t, *r)),
            )?;
            if !self.geometry_ready {
                return Ok(None);
            }
        }
        while self.parts.len() < model.parts.len() {
            let part_index = self.parts.len();
            let part = &model.parts[part_index];
            let mut uploaded = [None; 6];
            for (channel, (settings, srgb)) in [
                (part.texture.as_ref(), !part.distance_band.is_some_and(|b| b.surface)),
                (part.emissive_texture.as_ref(), true),
                (part.normal_texture.as_ref(), false),
                (part.metallic_roughness_texture.as_ref(), false),
                (part.occlusion_texture.as_ref(), false),
                (part.auxiliary_texture.as_ref(), true),
            ]
            .into_iter()
            .enumerate()
            {
                if let Some(settings) = settings {
                    let key = format!("{srgb}:{settings:?}");
                    if let Some(index) = self.cache.get(&key) {
                        uploaded[channel] = Some(*index);
                        continue;
                    }
                    let image = model
                        .images
                        .get(settings.image)
                        .ok_or("GLB texture image missing")?;
                    let sampler = sampler(settings);
                    let count = if sampler.lod_max_clamp > 0. {
                        image.width().max(image.height()).ilog2() + 1
                    } else {
                        1
                    };
                    let mips = model
                        .texture_mips
                        .levels(settings.image, srgb, image, count)?;
                    let levels = std::iter::once(image).chain(mips).collect::<Vec<_>>();
                    let identity = shared
                        .as_ref()
                        .and_then(|_| textures::key(model, settings, srgb));
                    let reused = identity.as_ref().and_then(|key| {
                        shared
                            .as_mut()
                            .and_then(|pool| pool.get(key, self.image.written))
                    });
                    let texture = if let Some(texture) = reused {
                        texture
                    } else {
                        let Some(texture) = self.image.advance(
                            device,
                            queue,
                            layout,
                            &levels,
                            &sampler,
                            srgb,
                            true,
                            budget,
                            observation.as_mut().map(|(t, r)| (&mut **t, *r)),
                            controller.as_mut().map(|(t, p)| (&mut **t, *p)),
                        )?
                        else {
                            return Ok(None);
                        };
                        let texture = std::sync::Arc::new(textures::Binding {
                            texture,
                            allocation: std::sync::Arc::new(()),
                            bytes: levels.iter().map(|i| i.as_raw().len() as u64).sum(),
                        });
                        if let (Some(pool), Some(key)) = (&mut shared, &identity) {
                            pool.insert(key.clone(), &texture);
                        }
                        texture
                    };
                    if identity.is_some() {
                        self.shared
                            .push((texture.allocation.clone(), texture.bytes));
                    }
                    self.image = Image::default();
                    let index = self.textures.len();
                    self.textures.push(texture);
                    self.cache.insert(key, index);
                    uploaded[channel] = Some(index);
                }
            }
            // Reusing an immutable binding performs no GPU creation. Keep CPU
            // part assembly bounded separately from actual upload/creation work.
            if budget.parts == 0 {
                budget.blocked_parts = true;
                return Ok(None);
            }
            let key = material_data_key(part);
            if !self.data_bindings.contains_key(&key) {
                let bytes = crate::material_data_binding::SETTINGS_BYTES;
                if budget.bytes < bytes {
                    budget.blocked_bytes = true;
                    return Ok(None);
                }
                if !budget.item() {
                    return Ok(None);
                }
                budget.bytes -= bytes;
            }
            assert!(budget.assemble(1));
            self.parts.push(assemble_part(
                device,
                data_layout,
                white,
                part,
                &self.geometry.result[part_index],
                model,
                !self.skip_waterlines,
                uploaded,
                &self.textures,
                &mut self.data_bindings,
                observation.as_mut().map(|(t, r)| (&mut **t, *r)),
                controller.as_mut().map(|(t, p)| (&mut **t, *p)),
            )?);
        }
        let gpu_bytes = if self.provided_geometry {
            material_gpu_bytes(model)?
        } else {
            estimated_gpu_bytes(model)?
        };
        let gpu_bytes = gpu_bytes
            .checked_sub(self.shared.iter().map(|(_, n)| n).sum())
            .ok_or("STATIC_RESOURCE_UPLOAD_ACCOUNTING_MISMATCH")?;
        Ok(Some(MeshBinding {
            parts: std::mem::take(&mut self.parts),
            textures: std::mem::take(&mut self.textures),
            gpu_bytes,
            static_allocation: std::sync::Arc::new(()),
            shared_allocations: std::mem::take(&mut self.shared),
        }))
    }
}
