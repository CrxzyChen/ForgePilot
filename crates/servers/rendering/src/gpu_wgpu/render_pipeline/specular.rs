//! Single versioned mirror atlas: global IBL plus bounded local captures.
//! Uploads borrow the ordinary resource quota. No filesystem, simulation or waits.
use crate::content::reflection_probes::PreparedProbes;
use wgpu::util::DeviceExt;
#[cfg(test)]
#[path = "specular_tests.rs"]
mod tests;

const FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rgba16Float;
const CUBE_BYTES: u64 = 262_128;
type Key = (Option<String>, Option<String>);

#[derive(Debug)]
struct Atlas {
    key: Key,
    texture: wgpu::Texture,
    view: wgpu::TextureView,
    cubes: u32,
}
impl Atlas {
    fn new(device: &wgpu::Device, key: Key, cubes: u32, disabled: bool) -> Self {
        let texture = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("scene-specular-atlas"),
            size: wgpu::Extent3d {
                width: if disabled { 1 } else { 64 },
                height: if disabled { 1 } else { 64 },
                depth_or_array_layers: cubes * 6,
            },
            mip_level_count: if disabled { 1 } else { 7 },
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: FORMAT,
            usage: wgpu::TextureUsages::TEXTURE_BINDING
                | wgpu::TextureUsages::STORAGE_BINDING
                | wgpu::TextureUsages::COPY_DST
                | wgpu::TextureUsages::COPY_SRC,
            view_formats: &[],
        });
        let view = texture.create_view(&wgpu::TextureViewDescriptor {
            dimension: Some(wgpu::TextureViewDimension::CubeArray),
            ..Default::default()
        });
        Self {
            key,
            texture,
            view,
            cubes,
        }
    }
    fn bytes(&self) -> u64 {
        self.cubes as u64 * CUBE_BYTES
    }
}

#[derive(Debug)]
struct Pending {
    atlas: Atlas,
    probe: usize,
    mip: u32,
    face: u32,
    row: u32,
}

#[derive(Debug, Default, serde::Serialize)]
struct Work {
    allocations: u64,
    retirements: u64,
    uploads: u64,
    uploaded_bytes: u64,
    quota_deferrals: u64,
    publications: u64,
    parameter_updates: u64,
    peak_resident_bytes: u64,
}

#[derive(Debug)]
pub(super) struct Specular {
    active: Option<Atlas>,
    pending: Option<Pending>,
    disabled: Atlas,
    uniform: wgpu::Buffer,
    parameters: [[f32; 4]; 13],
    generation: u64,
    work: Work,
}
impl Specular {
    pub fn new(device: &wgpu::Device) -> Self {
        Self {
            active: None,
            pending: None,
            disabled: Atlas::new(device, (None, None), 1, true),
            uniform: device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                label: Some("scene-local-reflection-parameters"),
                contents: bytemuck::cast_slice(&[[0_f32; 4]; 13]),
                usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            }),
            parameters: [[0.; 4]; 13],
            generation: 0,
            work: Work::default(),
        }
    }
    fn key(global: Option<&str>, local: Option<&PreparedProbes>) -> Key {
        (global.map(str::to_owned), local.map(|p| p.key.clone()))
    }
    pub fn generation(&self) -> u64 {
        self.generation
    }
    pub fn texture(&self) -> Option<&wgpu::Texture> {
        self.active.as_ref().map(|a| &a.texture)
    }
    pub fn view(&self) -> &wgpu::TextureView {
        &self.active.as_ref().unwrap_or(&self.disabled).view
    }
    pub fn uniform(&self) -> &wgpu::Buffer {
        &self.uniform
    }
    pub fn payload_bytes(&self) -> u64 {
        self.active.as_ref().map_or(0, Atlas::bytes)
            + self.pending.as_ref().map_or(0, |p| p.atlas.bytes())
    }
    pub fn additional_bytes(
        &self,
        global: Option<&str>,
        local: Option<&PreparedProbes>,
    ) -> Result<u64, String> {
        let key = Self::key(global, local);
        if key == (None, None)
            || self.active.as_ref().is_some_and(|a| a.key == key)
            || self.pending.as_ref().is_some_and(|p| p.atlas.key == key)
        {
            return Ok(0);
        }
        let count = local.map_or(0, |p| p.data.probes.len());
        if count > 4 {
            return Err("REFLECTION_PROBES_GPU_BUDGET".into());
        }
        Ok((1 + count as u64) * CUBE_BYTES)
    }
    fn parameters(&mut self, queue: &wgpu::Queue, local: Option<&PreparedProbes>) {
        let mut next = [[0.; 4]; 13];
        if let Some(p) = local {
            next[0][0] = p.data.probes.len() as f32;
            for (i, probe) in p.data.probes.iter().enumerate() {
                next[i * 3 + 1] = [
                    probe.box_min[0],
                    probe.box_min[1],
                    probe.box_min[2],
                    probe.blend_distance,
                ];
                next[i * 3 + 2] = [
                    probe.box_max[0],
                    probe.box_max[1],
                    probe.box_max[2],
                    probe.intensity * p.intensity,
                ];
                next[i * 3 + 3] = [
                    probe.capture_position[0],
                    probe.capture_position[1],
                    probe.capture_position[2],
                    0.,
                ];
            }
        }
        if next != self.parameters {
            queue.write_buffer(&self.uniform, 0, bytemuck::cast_slice(&next));
            self.parameters = next;
            self.work.parameter_updates += 1;
        }
    }
    /// Complete publication includes every local mip. The caller reserves old
    /// plus candidate bytes before this function and never draws a pending key.
    pub fn advance(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        global: Option<&str>,
        local: Option<&PreparedProbes>,
        budget: &mut crate::static_mesh_gpu::upload::Budget,
    ) -> Result<bool, String> {
        let key = Self::key(global, local);
        if key == (None, None) {
            self.retire(queue, true);
            return Ok(true);
        }
        if self.active.as_ref().is_some_and(|a| a.key == key) {
            if self.pending.take().is_some() {
                self.work.retirements += 1;
            }
            self.parameters(queue, local);
            return Ok(true);
        }
        if self.pending.as_ref().is_some_and(|p| p.atlas.key != key) {
            self.pending = None;
            self.work.retirements += 1;
        }
        if self.pending.is_none() {
            if let Some(p) = local {
                p.data.validate()?;
            }
            let count = local.map_or(0, |p| p.data.probes.len());
            if count > 4 {
                return Err("REFLECTION_PROBES_GPU_BUDGET".into());
            }
            if !budget.item() {
                self.work.quota_deferrals += 1;
                return Ok(false);
            }
            self.pending = Some(Pending {
                atlas: Atlas::new(device, key, 1 + count as u32, false),
                probe: 0,
                mip: 0,
                face: 0,
                row: 0,
            });
            self.work.allocations += 1;
            self.work.peak_resident_bytes = self.work.peak_resident_bytes.max(self.payload_bytes());
        }
        let pending = self.pending.as_mut().unwrap();
        if let Some(local) = local {
            while pending.probe < local.data.probes.len() {
                let probe = &local.data.probes[pending.probe];
                let side = 64_u32 >> pending.mip;
                let row_bytes = side as usize * 8;
                let prior_pixels: usize = (0..pending.mip)
                    .map(|m| {
                        let s = 64usize >> m;
                        s * s * 6
                    })
                    .sum();
                // A complete mip uses one six-layer copy when it fits the same
                // quota; narrow quotas resume at face/row boundaries below.
                let level_bytes = row_bytes * side as usize * 6;
                if pending.face == 0 && pending.row == 0 && budget.bytes >= level_bytes {
                    if budget.chunk(level_bytes, level_bytes) == 0 {
                        self.work.quota_deferrals += 1;
                        return Ok(false);
                    }
                    let at = prior_pixels * 4;
                    queue.write_texture(
                        wgpu::TexelCopyTextureInfo {
                            texture: &pending.atlas.texture,
                            mip_level: pending.mip,
                            origin: wgpu::Origin3d {
                                x: 0,
                                y: 0,
                                z: (pending.probe as u32 + 1) * 6,
                            },
                            aspect: wgpu::TextureAspect::All,
                        },
                        bytemuck::cast_slice(&probe.rgba16[at..at + level_bytes / 2]),
                        wgpu::TexelCopyBufferLayout {
                            offset: 0,
                            bytes_per_row: Some(row_bytes as u32),
                            rows_per_image: Some(side),
                        },
                        wgpu::Extent3d {
                            width: side,
                            height: side,
                            depth_or_array_layers: 6,
                        },
                    );
                    self.work.uploads += 1;
                    self.work.uploaded_bytes += level_bytes as u64;
                    pending.mip += 1;
                    if pending.mip == 7 {
                        pending.mip = 0;
                        pending.probe += 1;
                    }
                    continue;
                }
                let size = budget.chunk((side - pending.row) as usize * row_bytes, row_bytes);
                if size == 0 {
                    self.work.quota_deferrals += 1;
                    return Ok(false);
                }
                let rows = (size / row_bytes) as u32;
                let at = (prior_pixels
                    + pending.face as usize * side as usize * side as usize
                    + pending.row as usize * side as usize)
                    * 4;
                let bytes = bytemuck::cast_slice(&probe.rgba16[at..at + size / 2]);
                queue.write_texture(
                    wgpu::TexelCopyTextureInfo {
                        texture: &pending.atlas.texture,
                        mip_level: pending.mip,
                        origin: wgpu::Origin3d {
                            x: 0,
                            y: pending.row,
                            z: (pending.probe as u32 + 1) * 6 + pending.face,
                        },
                        aspect: wgpu::TextureAspect::All,
                    },
                    bytes,
                    wgpu::TexelCopyBufferLayout {
                        offset: 0,
                        bytes_per_row: Some(row_bytes as u32),
                        rows_per_image: Some(rows),
                    },
                    wgpu::Extent3d {
                        width: side,
                        height: rows,
                        depth_or_array_layers: 1,
                    },
                );
                self.work.uploads += 1;
                self.work.uploaded_bytes += size as u64;
                pending.row += rows;
                if pending.row == side {
                    pending.row = 0;
                    pending.face += 1;
                    if pending.face == 6 {
                        pending.face = 0;
                        pending.mip += 1;
                        if pending.mip == 7 {
                            pending.mip = 0;
                            pending.probe += 1;
                        }
                    }
                }
            }
        }
        if self.active.take().is_some() {
            self.work.retirements += 1;
        }
        self.active = Some(self.pending.take().unwrap().atlas);
        self.generation += 1;
        self.work.publications += 1;
        self.parameters(queue, local);
        Ok(true)
    }
    pub fn retire(&mut self, queue: &wgpu::Queue, alive: bool) {
        let changed = self.active.take().is_some() | self.pending.take().is_some();
        if changed {
            self.work.retirements += 1;
            self.generation += 1;
        }
        if self.parameters != [[0.; 4]; 13] {
            self.parameters = [[0.; 4]; 13];
            if alive {
                queue.write_buffer(&self.uniform, 0, bytemuck::cast_slice(&self.parameters));
            }
        }
    }
    pub fn inventory<'a>(&'a self, out: &mut super::owners::Inventory<'a>) -> Result<(), String> {
        out.texture("specular-disabled", &self.disabled.texture, false)?;
        if let Some(a) = &self.active {
            out.resource_texture("environment-specular", &a.texture)?;
        }
        if let Some(p) = &self.pending {
            out.resource_texture("specular-pending", &p.atlas.texture)?;
        }
        out.buffer("local-reflection-parameters", &self.uniform, false)?;
        out.counter("localReflectionWork", &self.work)
    }
}

pub(super) fn layout_entry() -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding: 22,
        visibility: wgpu::ShaderStages::FRAGMENT,
        ty: wgpu::BindingType::Buffer {
            ty: wgpu::BufferBindingType::Uniform,
            has_dynamic_offset: false,
            min_binding_size: wgpu::BufferSize::new(208),
        },
        count: None,
    }
}
